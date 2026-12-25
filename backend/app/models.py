from datetime import UTC, datetime

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def now():
    return datetime.now(UTC)


class Base(db.Model):
    __abstract__ = True
    id = db.Column(db.Integer, primary_key=True)
    created = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated = db.Column(
        db.DateTime(timezone=True), default=now, onupdate=now, nullable=False
    )


def fk(name, unique=False):
    return db.Column(
        db.Integer,
        db.ForeignKey(name + ".id", ondelete="CASCADE"),
        index=True,
        nullable=False,
        unique=unique,
    )


def string(n=255, **kw):
    return db.Column(db.String(n), nullable=False, **kw)


class User(Base):
    email = string(254, unique=True)
    name = string(80)
    password = string()
    verified = db.Column(db.Boolean, default=False, nullable=False)
    version = db.Column(db.Integer, default=0, nullable=False)

    def public(self):
        return dict(email=self.email, name=self.name)


class UserSettings(Base):
    owner = fk("user", True)
    theme = string(10, default="light")


class Session(Base):
    owner = fk("user")
    digest = string(64, unique=True)
    expires = db.Column(db.BigInteger, nullable=False)


class Conversation(Base):
    owner = fk("user")
    title = string(120)
    pinned = db.Column(db.Boolean, default=False)
    archived = db.Column(db.Boolean, default=False)

    def public(self):
        return dict(
            id=self.id,
            title=self.title,
            pinned=self.pinned,
            archived=self.archived,
            updated=self.updated.isoformat(),
        )


class Message(Base):
    conversation = fk("conversation")
    role = string(12)
    content = db.Column(db.Text, nullable=False)

    def public(self):
        return dict(
            id=self.id,
            role=self.role,
            content=self.content,
            created=self.created.isoformat(),
        )


class Document(Base):
    conversation = fk("conversation")
    name = string()
    size = db.Column(db.Integer, nullable=False)

    def public(self):
        return dict(
            id=self.id, name=self.name, size=self.size, conversation=self.conversation
        )


class DocumentChunk(Base):
    document = fk("document")
    page = db.Column(db.Integer)
    content = db.Column(db.Text, nullable=False)


class Embedding(Base):
    chunk = fk("document_chunk", True)
    vector = db.Column(db.JSON, nullable=False)
