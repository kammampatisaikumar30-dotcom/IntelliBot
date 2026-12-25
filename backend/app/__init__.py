import hashlib
import os
import time
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, abort, g, jsonify, request
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from flask_migrate import Migrate
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

from .models import Session, User, db

root = Path(__file__).resolve().parents[2]
load_dotenv(root / ".env")
limiter = Limiter(get_remote_address, default_limits=["120/minute"])


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def create_app(config=None):
    app = Flask(__name__)
    prod = os.getenv("APP_ENV") == "production"
    url = os.getenv("DATABASE_URL", "").replace(
        "postgresql://", "postgresql+psycopg://", 1
    )
    app.config.update(
        SQLALCHEMY_DATABASE_URI=url,
        SECRET_KEY=os.getenv("SECRET_KEY"),
        MAX_CONTENT_LENGTH=11 * 1024**2,
        PROD=prod,
        ORIGIN=os.getenv("APP_URL", "http://localhost:5173").rstrip("/"),
        RATELIMIT_STORAGE_URI=os.getenv("REDIS_URL", "memory://"),
        SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True},
    )
    app.config.update(config or {})
    if len(app.secret_key or "") < 32:
        raise RuntimeError("Set SECRET_KEY (32+ characters)")
    if (
        prod
        and not app.testing
        and (
            not app.config["ORIGIN"].startswith("https://")
            or not all(
                os.getenv(k)
                for k in ["SMTP_HOST", "SMTP_FROM", "REDIS_URL", "DATABASE_URL"]
            )
        )
    ):
        raise RuntimeError("Configure HTTPS APP_URL, database, SMTP and Redis")
    if prod and not app.testing:
        if not url.startswith("postgresql+psycopg://") or not os.environ[
            "REDIS_URL"
        ].startswith(("redis://", "rediss://")):
            raise RuntimeError("Production requires PostgreSQL and Redis")
        hops = int(os.getenv("TRUSTED_PROXY_HOPS", "0"))
        if hops:
            app.wsgi_app = ProxyFix(app.wsgi_app, x_for=hops)
    db.init_app(app)
    Migrate(app, db)
    limiter.init_app(app)
    from . import auth, chat, documents

    for bp in [auth.bp, chat.bp, documents.bp]:
        app.register_blueprint(bp, url_prefix="/api")

    @app.before_request
    def guard():
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            if (
                request.headers.get("X-IntelliBot") != "1"
                or request.origin
                and request.origin != app.config["ORIGIN"]
            ):
                abort(403)
        if request.blueprint and request.endpoint not in auth.open_routes:
            g.session = (
                Session.query.filter_by(digest=digest(request.cookies.get("sid", "")))
                .filter(Session.expires > time.time())
                .first()
            )
            if not g.session:
                if request.endpoint == "auth.status":
                    return jsonify(None)
                abort(401)
            g.user = db.session.get(User, g.session.owner)

    @app.after_request
    def secure(r):
        r.headers.update(
            {
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
                "Referrer-Policy": "no-referrer",
                "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
            }
        )
        return r

    @app.errorhandler(Exception)
    def error(e):
        db.session.rollback()
        if isinstance(e, HTTPException):
            return jsonify(error=e.description), e.code
        app.logger.error("Request failed (%s)", type(e).__name__)
        return jsonify(error="Internal server error"), 500

    @app.get("/api/health")
    def health():
        db.session.execute(db.text("SELECT 1"))
        return {"status": "ok"}

    @app.get("/api/docs")
    def docs():
        return {
            "routes": {
                r.rule: sorted(r.methods - {"OPTIONS", "HEAD"})
                for r in app.url_map.iter_rules()
                if r.rule.startswith("/api")
            },
            "guide": (root / "docs/API.md").read_text(encoding="utf-8-sig"),
        }

    return app


def body():
    data = request.get_json()
    if not isinstance(data, dict):
        abort(400)
    return data


def field(key, maxlen=255, minlen=1):
    v = body().get(key)
    if not isinstance(v, str):
        abort(400, "Invalid " + key)
    if key != "password":
        v = v.strip()
    if not minlen <= len(v) <= maxlen or "\x00" in v:
        abort(400, "Invalid " + key)
    return v


def page(query, limit=40):
    n = request.args.get("page", 1, type=int)
    if n < 1 or n > 100000:
        abort(400)
    return query.offset((n - 1) * limit).limit(limit).all()
