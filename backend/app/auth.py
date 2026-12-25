import os
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage

from email_validator import EmailNotValidError, validate_email
from flask import Blueprint, abort, g, jsonify, request
from flask import current_app as app
from itsdangerous import BadSignature, URLSafeTimedSerializer
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from . import body, digest, field, limiter, root
from .models import Session, User, UserSettings, db

bp = Blueprint("auth", __name__)
open_routes = {
    "auth." + r for r in ("register", "login", "forgot", "resend", "verify", "reset")
}


def required(key, message):
    value = body().get(key)
    if not isinstance(value, str) or not value.strip() or "\x00" in value:
        abort(400, message)
    return value if key == "password" else value.strip()


def email():
    invalid = "Please enter a valid email address."
    value = required("email", invalid)
    try:
        address = validate_email(value, check_deliverability=False).normalized.lower()
    except EmailNotValidError:
        abort(400, invalid)
    if len(address) > 254:
        abort(400, invalid)
    return address


def given_name():
    name = required("name", "Please enter your name.")
    if len(name) > 80:
        abort(400, "Your name must be at most 80 characters.")
    return name


def new_password():
    password = required("password", "Please enter your password.")
    if not 10 <= len(password) <= 128:
        abort(400, "Password must be 10 to 128 characters.")
    return generate_password_hash(password, method="scrypt")


def delivery():
    if not app.config["PROD"] and not os.getenv("SMTP_HOST"):
        return "Local mode: open .local/mail.txt in the IntelliBot project and paste the link into your browser. It expires in 30 minutes."
    return "Check your email for a link. It expires in 30 minutes."


def notify(user, action):
    token = URLSafeTimedSerializer(app.secret_key, salt=action).dumps(
        [user.id, user.version]
    )
    link = f"{app.config['ORIGIN']}/#{action}/{token}"
    if app.testing:
        app.config["LINK"] = link
    elif os.getenv("SMTP_HOST"):
        msg = EmailMessage()
        msg["Subject"] = "IntelliBot • " + (
            "Verify your email" if action == "verify" else "Reset your password"
        )
        msg["From"] = os.environ["SMTP_FROM"]
        msg["To"] = user.email
        msg.set_content("Open this link within 30 minutes:\n" + link)
        with smtplib.SMTP(
            os.environ["SMTP_HOST"], int(os.getenv("SMTP_PORT", "587")), timeout=10
        ) as client:
            client.starttls(context=ssl.create_default_context())
            if os.getenv("SMTP_USER"):
                client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
            client.send_message(msg)
    else:
        folder = root / ".local"
        folder.mkdir(exist_ok=True)
        (folder / "mail.txt").write_text(link)


def consume(action):
    try:
        uid, version = URLSafeTimedSerializer(app.secret_key, salt=action).loads(
            field("token", 1024), max_age=1800
        )
    except BadSignature:
        abort(400, "Expired or invalid link.")
    u = User.query.filter_by(id=uid, version=version).with_for_update().first()
    if not u:
        abort(400, "Expired or invalid link.")
    u.version += 1
    u.verified = True
    return u


duplicate = "An account with this email already exists."


@bp.post("/auth/register")
@limiter.limit("6/minute")
def register():
    name = given_name()
    address = email()
    password = new_password()
    if User.query.filter_by(email=address).first():
        abort(409, duplicate)
    u = User(name=name, email=address, password=password)
    db.session.add(u)
    try:
        db.session.flush()
        db.session.add(UserSettings(owner=u.id))
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        if User.query.filter_by(email=address).first():
            abort(409, duplicate)
        raise
    try:
        notify(u, "verify")
    except OSError:
        abort(
            503,
            "Account saved. Verification delivery failed. Try resending verification.",
        )
    return {
        "message": "Account created successfully!",
        "instructions": "Verify your email before signing in. " + delivery(),
        "email": address,
    }, 201


@bp.post("/auth/resend-verification")
@limiter.limit("5/minute")
def resend():
    u = User.query.filter_by(email=email()).first()
    if u and not u.verified:
        notify(u, "verify")
    return {
        "message": "Verification requested.",
        "instructions": "For pending accounts only. " + delivery(),
    }


@bp.post("/auth/verify")
@limiter.limit("10/minute")
def verify():
    u = consume("verify")
    if not check_password_hash(u.password, field("password", 128, 10)):
        abort(403, "Incorrect password. Use password recovery if needed.")
    db.session.commit()
    return {"message": "Email verified. Sign in to continue.", "email": u.email}


def issue(u):
    token = secrets.token_urlsafe(40)
    db.session.add(
        Session(owner=u.id, digest=digest(token), expires=int(time.time()) + 604800)
    )
    db.session.commit()
    r = jsonify(u.public())
    r.set_cookie(
        "sid",
        token,
        max_age=604800,
        httponly=True,
        secure=app.config["PROD"],
        samesite="Lax",
        path="/api",
    )
    return r


@bp.post("/auth/login")
@limiter.limit("10/minute")
def login():
    u = User.query.filter_by(email=email()).first()
    password = required("password", "Please enter your password.")
    if len(password) > 128 or not u or not check_password_hash(u.password, password):
        abort(401, "Invalid email or password.")
    if not u.verified:
        abort(
            403,
            "Verify your email first. Use Resend verification if you need a new link.",
        )
    return issue(u)


@bp.post("/auth/refresh")
def refresh():
    db.session.delete(g.session)
    return issue(g.user)


@bp.post("/auth/logout")
def logout():
    db.session.delete(g.session)
    db.session.commit()
    r = jsonify(ok=True)
    r.delete_cookie("sid", path="/api")
    return r


@bp.post("/auth/forgot-password")
@limiter.limit("5/minute")
def forgot():
    u = User.query.filter_by(email=email()).first()
    if u:
        notify(u, "reset")
    return {
        "message": "Password reset requested.",
        "instructions": "If the account exists, a reset link was issued. " + delivery(),
    }


@bp.post("/auth/reset-password")
@limiter.limit("10/minute")
def reset():
    u = consume("reset")
    u.password = new_password()
    Session.query.filter_by(owner=u.id).delete()
    db.session.commit()
    return {"message": "Password updated. Sign in again."}


@bp.route("/users/me", methods=["GET", "PATCH"])
def profile():
    if request.method == "PATCH":
        g.user.name = given_name()
        db.session.commit()
    return g.user.public()


@bp.route("/users/settings", methods=["GET", "PATCH"])
def settings():
    s = UserSettings.query.filter_by(owner=g.user.id).one()
    if request.method == "PATCH":
        theme = field("theme")
        if theme not in ("dark", "light"):
            abort(400)
        s.theme = theme
        db.session.commit()
    return dict(theme=s.theme)


@bp.get("/auth/session")
def status():
    return g.user.public()
