import io
import os
import uuid
from unittest.mock import MagicMock

import pytest
from docx import Document

from app import create_app, db, provider
from app.documents import embed, extract
from app.models import Embedding, User


@pytest.fixture
def app(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    a = create_app(
        dict(
            TESTING=True,
            SQLALCHEMY_DATABASE_URI=os.environ["DATABASE_URL"]
            if os.getenv("PG_TEST") == "1"
            else "sqlite://",
            SECRET_KEY="t" * 40,
            RATELIMIT_ENABLED=False,
        )
    )
    if os.getenv("PG_TEST") != "1":
        with a.app_context():
            db.create_all()
        yield a
        return
    with a.app_context():
        engine = db.engine
        conn = engine.connect()
        outer = conn.begin()
        schema = "test_" + uuid.uuid4().hex
        conn.exec_driver_sql("CREATE SCHEMA " + schema)
        conn.exec_driver_sql("SET LOCAL search_path TO " + schema)
        db.metadata.create_all(conn)
        conn.begin_nested()
        db.engines[None] = conn
    try:
        yield a
    finally:
        outer.rollback()
        conn.close()
        engine.dispose()


def client(app):
    c = app.test_client()
    c.environ_base["HTTP_X_INTELLIBOT"] = "1"
    return c


def login(app, name="alice"):
    c = client(app)
    data = {"name": name, "email": name + "@example.com", "password": "sample-pass-123"}
    assert c.post("/api/auth/register", json=data).status_code == 201
    assert c.post("/api/auth/login", json=data).status_code == 403
    token = app.config["LINK"].split("/")[-1]
    assert (
        c.post(
            "/api/auth/verify", json={"token": token, "password": data["password"]}
        ).status_code
        == 200
    )
    assert (
        c.post(
            "/api/auth/verify", json={"token": token, "password": data["password"]}
        ).status_code
        >= 400
    )
    assert c.post("/api/auth/login", json=data).status_code == 200
    return c


def new(c):
    r = c.post("/api/conversations", json={})
    assert r.status_code == 201
    return r.json["id"]


def test_auth(app):
    assert app.test_client().post("/api/auth/register", json={}).status_code == 403
    assert client(app).get("/api/users/me").status_code == 401
    c = login(app)
    with app.app_context():
        assert User.query.one().password != "sample-pass-123"
    assert (
        c.patch("/api/users/settings", json={"theme": "dark"}).json["theme"] == "dark"
    )
    old = c.get_cookie("sid", path="/api")
    assert c.post("/api/auth/refresh").status_code == 200
    assert c.get_cookie("sid", path="/api") != old
    assert (
        c.post(
            "/api/auth/forgot-password", json={"email": "alice@example.com"}
        ).status_code
        == 200
    )
    assert (
        c.post(
            "/api/auth/reset-password",
            json={
                "token": app.config["LINK"].split("/")[-1],
                "password": "newpassword1",
            },
        ).status_code
        == 200
    )
    assert c.get("/api/users/me").status_code == 401
    assert (
        c.post(
            "/api/auth/login",
            json={"email": "alice@example.com", "password": "newpassword1"},
        ).status_code
        == 200
    )
    assert c.post("/api/auth/logout").status_code == 200
    assert c.get("/api/users/me").status_code == 401


def test_chat(app, monkeypatch):
    c = login(app)
    cid = new(c)
    url = "/api/conversations/" + str(cid)
    data = {"conversation": cid, "message": "Hello"}
    assert c.post("/api/chat", json=data).status_code == 502
    assert b"API key" in c.post("/api/chat/stream", json=data).data
    assert not c.get(url).json["messages"]
    calls = []

    def fake(messages):
        calls.append(messages)
        yield "First"
        yield " second"

    monkeypatch.setattr(provider, "stream", fake)
    r = c.post("/api/chat/stream", json=data)
    assert len(r.data.splitlines()) == 3
    assert c.get(url).json["messages"][1]["content"] == "First second"
    assert (
        c.post("/api/chat", json={**data, "regenerate": True}).json["answer"]
        == "First second"
    )
    assert len(c.get(url).json["messages"]) == 2
    assert c.post("/api/chat", json={**data, "message": "more"}).status_code == 200
    assert calls[-1][-2]["content"] == "First second"
    assert c.get("/api/conversations?q=second").json[0]["id"] == cid
    assert c.patch(
        url, json={"title": "Renamed", "pinned": True, "archived": True}
    ).json["pinned"]
    assert not c.get("/api/conversations").json
    assert c.delete(url).status_code == 200
    assert c.get(url).status_code == 404


def test_documents(app, monkeypatch):
    c = login(app)
    other = login(app, "bob")
    cid = new(c)
    path = "/api/conversations/" + str(cid)
    for method in ("GET", "DELETE", "PATCH"):
        assert other.open(path, method=method, json={}).status_code == 404
    assert (
        other.post("/api/chat", json={"conversation": cid, "message": "Hi"}).status_code
        == 404
    )

    def upload(who, filename, text):
        return who.post(
            "/api/documents/upload",
            data={"conversation": str(cid), "file": (io.BytesIO(text), filename)},
        )

    assert upload(other, "a.txt", b"private").status_code == 404
    assert upload(c, "a.pdf", b"bad").status_code == 422
    assert upload(c, "a.exe", b"bad").status_code == 422
    assert upload(c, "a.txt", b"a" * 10500000).status_code == 413
    doc = upload(c, "a.txt", b"weather " * 1200 + b" mars is red")
    assert doc.status_code == 201
    with app.app_context():
        assert Embedding.query.count() > 6
    url = "/api/documents/" + str(doc.json["id"])
    assert not other.get("/api/documents").json
    assert (
        other.get(url).status_code
        == other.delete(url).status_code
        == other.post(url + "/ask", json={}).status_code
        == 404
    )
    calls = []
    monkeypatch.setattr(
        provider,
        "stream",
        lambda messages: calls.append(messages) or iter(["red [a.txt]"]),
    )
    assert (
        c.post(url + "/ask", json={"message": "mars"}).json["answer"] == "red [a.txt]"
    )
    assert "mars is red" in calls[0][-1]["content"].split('", "')[0]
    assert c.delete(url).status_code == 200
    assert not c.get("/api/documents").json


def test_extract():
    word = Document()
    word.add_paragraph("test text")
    buf = io.BytesIO()
    word.save(buf)
    assert list(extract("f.docx", buf.getvalue())) == [(None, "test text")]
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    pdf = PdfWriter()
    p = pdf.add_blank_page(300, 300)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    p["/Resources"][NameObject("/Font")] = DictionaryObject({NameObject("/F1"): font})
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 12 Tf 10 10 Td (Example) Tj ET")
    p[NameObject("/Contents")] = stream
    buf = io.BytesIO()
    pdf.write(buf)
    assert list(extract("a.pdf", buf.getvalue())) == [(1, "Example")]
    assert embed("Topic") == embed("topic")


@pytest.mark.parametrize("service", ["gemini", "openai"])
def test_provider(service, monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", service)
    monkeypatch.setenv(service.upper() + "_API_KEY", "test")
    response = MagicMock()
    response.__enter__.return_value = response
    response.status_code = 200
    response.iter_lines.return_value = [
        b'data: {"candidates":[{"content":{"parts":[{"text":"ok"}]},"finishReason":"STOP"}],"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}'
    ]
    monkeypatch.setattr(provider.requests, "post", lambda *a, **kw: response)
    messages = [
        {"role": "system", "content": "test"},
        {"role": "user", "content": "hi"},
    ]
    assert list(provider.stream(messages)) == ["ok"]
    response.status_code = 429
    with pytest.raises(provider.ProviderError):
        list(provider.stream(messages))


@pytest.mark.parametrize("address", ["user@gmail.com", "someone+test@example.org"])
def test_registration(app, address):
    from werkzeug.security import check_password_hash

    c = client(app)
    secret = uuid.uuid4().hex
    data = {
        "email": "  " + address.upper() + " ",
        "password": secret,
        "name": "  Test User ",
    }
    assert c.get("/api/auth/session").json is None
    assert (
        c.post(
            "/api/auth/register",
            json=data,
            headers={"Origin": "https://foreign.example"},
        ).status_code
        == 403
    )
    result = c.post(
        "/api/auth/register", json=data, headers={"Origin": app.config["ORIGIN"]}
    )
    assert result.status_code == 201
    assert result.json["message"] == "Account created successfully!"
    data["email"] = address
    duplicate = c.post("/api/auth/register", json=data)
    assert duplicate.status_code == 409
    assert duplicate.json["error"] == "An account with this email already exists."
    with app.app_context():
        user = User.query.one()
        assert user.name == "Test User" and user.email == address
        assert user.password.startswith("scrypt:") and check_password_hash(
            user.password, secret
        )
    assert (
        c.post("/api/auth/resend-verification", json={"email": address}).status_code
        == 200
    )
    token = app.config["LINK"].split("/")[-1]
    assert (
        c.post(
            "/api/auth/verify", json={"token": token, "password": secret}
        ).status_code
        == 200
    )
    invalid = c.post("/api/auth/login", json={**data, "password": "wrong"})
    assert (
        invalid.status_code == 401
        and invalid.json["error"] == "Invalid email or password."
    )
    assert c.get("/api/users/me").status_code == 401
    data["email"] = " " + address.upper() + " "
    assert c.post("/api/auth/login", json=data).status_code == 200
    assert c.get("/api/auth/session").json == {"email": address, "name": "Test User"}
    cookie = c.get_cookie("sid", path="/api")
    assert cookie.http_only and cookie.same_site == "Lax"
    assert c.post("/api/auth/logout").status_code == 200
    c.set_cookie("sid", cookie.value, path="/api")
    assert c.get("/api/conversations").status_code == 401


def test_registration_errors(app):
    c = client(app)
    for key, value, message in [
        ("name", "   ", "Please enter your name."),
        ("email", "invalid", "Please enter a valid email address."),
        ("email", "a@bad", "Please enter a valid email address."),
        ("email", None, "Please enter a valid email address."),
        ("password", "", "Please enter your password."),
        ("password", "short", "Password must be 10 to 128 characters."),
    ]:
        data = {"name": "Test", "email": "user@gmail.com", "password": uuid.uuid4().hex}
        data[key] = value
        r = c.post("/api/auth/register", json=data)
        assert r.status_code == 400 and r.json["error"] == message
    with app.app_context():
        assert User.query.count() == 0
