import io
import math
import re
import zipfile
from collections import Counter
from pathlib import Path

from docx import Document as Word
from flask import Blueprint, abort, g, request
from pypdf import PdfReader

from . import limiter, page
from .models import Conversation, Document, DocumentChunk, Embedding, db

bp = Blueprint("documents", __name__)


def owned(cid):
    if not isinstance(cid, int) or isinstance(cid, bool) or not 0 < cid < 2147483648:
        abort(400, "Invalid conversation ID")
    return Conversation.query.filter_by(owner=g.user.id, id=cid).first_or_404()


def documents():
    return Document.query.join(Conversation).filter(Conversation.owner == g.user.id)


def extract(name, data):
    ext = Path(name).suffix.lower()
    if ext == ".txt":
        text = data.decode("utf-8-sig")
        if "\x00" in text:
            raise ValueError
        yield None, text
    elif ext == ".docx":
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if (
                len(z.filelist) > 2000
                or sum(i.file_size for i in z.filelist) > 30000000
            ):
                raise ValueError
        word = Word(io.BytesIO(data))
        yield (
            None,
            "\n".join(
                [p.text for p in word.paragraphs]
                + [c.text for t in word.tables for row in t.rows for c in row.cells]
            ),
        )
    elif ext == ".pdf" and data.startswith(b"%PDF"):
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted or len(reader.pages) > 150:
            raise ValueError
        for n, p in enumerate(reader.pages, 1):
            yield n, p.extract_text()
    else:
        raise ValueError


def embed(s):
    counts = Counter(
        w
        for w in re.findall(r"\w+", s.casefold())
        if w
        not in [
            "the",
            "a",
            "an",
            "is",
            "of",
            "in",
            "on",
            "and",
            "to",
            "what",
            "how",
            "for",
            "does",
            "it",
        ]
    )
    norm = math.sqrt(sum(x * x for x in counts.values()))
    return {k: v / norm for k, v in counts.items()}


def retrieve(cid, prompt, did=None):
    q = embed(prompt)
    rows = (
        db.session.query(DocumentChunk, Embedding.vector, Document.name)
        .join(Embedding, Embedding.chunk == DocumentChunk.id)
        .join(Document, Document.id == DocumentChunk.document)
        .filter(
            Document.conversation == cid,
            Conversation.id == Document.conversation,
            Conversation.owner == g.user.id,
        )
    )
    if did:
        rows = rows.filter(Document.id == did)

    def score(row):
        return sum(row[1].get(k, 0) * v for k, v in q.items())

    return [
        f"[{name}" + (f", p. {c.page}" if c.page else "") + f"] {c.content}"
        for c, _, name in sorted(
            rows.order_by(DocumentChunk.id), key=score, reverse=True
        )[:6]
    ]


@bp.post("/documents/upload")
@limiter.limit("12/minute")
def upload():
    chat = owned(request.form.get("conversation", type=int))
    f = request.files.get("file")
    if not f or len(f.filename) > 200:
        abort(400, "Choose a file.")
    if Document.query.filter_by(conversation=chat.id).count() >= 5:
        abort(400, "Five documents per conversation.")
    data = f.read()
    if len(data) > 10 * 1024**2:
        abort(413)
    chunks = []
    try:
        for n, text in extract(f.filename, data):
            text = text.replace("\x00", "").strip()
            if len(text) > 400000:
                raise ValueError
            for i in range(0, len(text), 1000):
                chunks.append((n, text[i : i + 1200]))
                if len(chunks) > 400:
                    raise ValueError
        if not chunks:
            raise ValueError
    except Exception:
        abort(
            422, "Use a readable PDF, DOCX or UTF-8 TXT within the extraction limits."
        )
    doc = Document(name=f.filename, size=len(data), conversation=chat.id)
    db.session.add(doc)
    db.session.flush()
    records = [DocumentChunk(document=doc.id, page=n, content=t) for n, t in chunks]
    db.session.add_all(records)
    db.session.flush()
    db.session.add_all(
        [Embedding(chunk=r.id, vector=embed(r.content)) for r in records]
    )
    db.session.commit()
    return doc.public(), 201


@bp.get("/documents")
def listing():
    query = documents()
    if "conversation" in request.args:
        query = query.filter(
            Document.conversation
            == owned(request.args.get("conversation", type=int)).id
        )
    return [d.public() for d in page(query.order_by(Document.id.desc()))]


@bp.route("/documents/<int:did>", methods=["GET", "DELETE"])
def single(did):
    doc = documents().filter(Document.id == did).first_or_404()
    if request.method == "DELETE":
        db.session.delete(doc)
        db.session.commit()
        return {"ok": True}
    return doc.public()


@bp.post("/documents/<int:did>/ask")
@limiter.limit("20/minute")
def ask(did):
    from .chat import answer

    doc = documents().filter(Document.id == did).first_or_404()
    return answer(doc.conversation, did)
