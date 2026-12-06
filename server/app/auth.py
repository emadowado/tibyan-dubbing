"""Staff authentication and roles (prompt §12.1–2, §15).

- Passwords: argon2id (argon2-cffi). No hard-coded or demo accounts; the first admin comes from `python -m app.admin_cli`.
- Sessions: random 32-byte token in an HttpOnly, Secure, SameSite=Lax cookie scoped to /api/admin. The server keeps only
  HMAC(SESSION_SECRET, token) in `staff_session`, so logout, role change and disabling revoke it server-side.
- CSRF: every state-changing admin request must carry `X-CSRF-Token` = HMAC(SESSION_SECRET, "csrf:" + token). The value
  is handed to the page in the login / me JSON (never in a cookie), so a cross-site form cannot produce it.
- Login throttle: 5 failures per email or 20 per client within 5 minutes lock further attempts; 429 + truthful Retry-After.
"""
import hashlib
import hmac
import math
import os
import secrets
import threading
import time
from collections import deque
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, HTTPException, Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuditLog, StaffSession, StaffUser

ROLES = ("editor", "translation_reviewer", "maajem_supervisor", "presidency_viewer", "admin")
COOKIE = "tibyan_admin"
COOKIE_PATH = "/api/admin"
SESSION_HOURS = 12
_ph = PasswordHasher()  # argon2id defaults

# Role matrix (prompt §5.5 A-10). Capability → roles allowed. "view" rows are separate read capabilities.
CAN: dict[str, set[str]] = {
    "overview": set(ROLES),
    "content_view": {"editor", "translation_reviewer", "admin"},
    "content_edit": {"editor", "admin"},
    "publish": {"admin"},
    "languages": {"translation_reviewer", "admin"},
    "maajem_view": {"maajem_supervisor", "presidency_viewer", "admin"},
    "maajem_edit": {"maajem_supervisor", "admin"},
    "health_view": set(ROLES),
    "health_edit": {"admin"},
    "staff": {"admin"},
    "analytics_view": set(ROLES),  # matrix: editor / reviewer / supervisor view, presidency viewer + admin full
    "analytics_edit": {"presidency_viewer", "admin"},  # analyst notes
}


def is_production() -> bool:
    return os.environ.get("TIBYAN_ENV", "").strip().lower() == "production"


def demo_mode() -> bool:
    """«وضع تجريبي» banner: any non-production environment, or TIBYAN_DEMO_MODE=true (prompt §15)."""
    return os.environ.get("TIBYAN_DEMO_MODE", "").strip().lower() == "true" or not is_production()


def _secret() -> bytes:
    s = os.environ.get("SESSION_SECRET", "")
    if not s and is_production():
        raise RuntimeError("SESSION_SECRET is required when TIBYAN_ENV=production")
    return s.encode()  # empty outside production: tokens are still random 256-bit, only the server-side pepper is absent


def check_config() -> None:
    _secret()


def _mac(msg: str) -> str:
    return hmac.new(_secret(), msg.encode(), hashlib.sha256).hexdigest()


def token_hash(token: str) -> str:
    return _mac("session:" + token)


def csrf_for(token: str) -> str:
    return _mac("csrf:" + token)


def hash_password(pw: str) -> str:
    return _ph.hash(pw)


_DUMMY = _ph.hash(secrets.token_urlsafe(16))


def verify_password(user: StaffUser | None, pw: str) -> bool:
    """Constant work whether or not the account exists (no account enumeration by timing)."""
    try:
        return _ph.verify(user.password_hash if user else _DUMMY, pw) and user is not None
    except (VerificationError, InvalidHashError):
        return False


PASSWORD_MIN = 12


def password_problem(pw: str) -> str | None:
    if len(pw) < PASSWORD_MIN:
        return f"Password must be at least {PASSWORD_MIN} characters"
    if len(pw) > 256:
        return "Password too long"
    return None


# ---------- login throttle ----------

class LoginThrottle:
    """Failures per key in a sliding window.
    shortcut: in-process memory, like the معاجم limiter; move to the database or Redis when running more than one instance."""

    def __init__(self, window: int = 300):
        self.window, self.fails, self.lock = window, {}, threading.Lock()

    def retry_after(self, key: str, limit: int) -> int:
        now = time.time()
        with self.lock:
            q = self.fails.get(key)
            while q and q[0] <= now - self.window:
                q.popleft()
            if q and len(q) >= limit:
                return max(1, math.ceil(q[-limit] + self.window - now))
            return 0

    def fail(self, key: str) -> None:
        with self.lock:
            self.fails.setdefault(key, deque()).append(time.time())
            if len(self.fails) > 10_000:
                cutoff = time.time() - self.window
                for k in [k for k, v in self.fails.items() if not v or v[-1] <= cutoff]:
                    del self.fails[k]

    def clear(self, key: str) -> None:
        with self.lock:
            self.fails.pop(key, None)


throttle = LoginThrottle()
EMAIL_LIMIT, CLIENT_LIMIT = 5, 20


# ---------- sessions ----------

def now() -> datetime:
    return datetime.now(timezone.utc)


def start_session(db: Session, user: StaffUser) -> str:
    token = secrets.token_urlsafe(32)
    db.execute(delete(StaffSession).where(StaffSession.expires_at < now()))
    db.add(StaffSession(user_id=user.id, token_hash=token_hash(token), expires_at=now() + timedelta(hours=SESSION_HOURS)))
    user.last_active_at = now()
    return token


def set_cookie(response, token: str) -> None:
    response.set_cookie(COOKIE, token, max_age=SESSION_HOURS * 3600, path=COOKIE_PATH, httponly=True, secure=True, samesite="lax")


def clear_cookie(response) -> None:
    response.delete_cookie(COOKIE, path=COOKIE_PATH, httponly=True, secure=True, samesite="lax")


def end_sessions(db: Session, user_id: int) -> None:
    db.execute(delete(StaffSession).where(StaffSession.user_id == user_id))


class Staff:
    """The signed-in staff member for this request."""

    def __init__(self, user: StaffUser, token: str):
        self.user, self.token = user, token

    @property
    def id(self) -> int:
        return self.user.id

    @property
    def role(self) -> str:
        return self.user.role

    def can(self, cap: str) -> bool:
        return self.user.role in CAN[cap]


def forbidden() -> HTTPException:
    return HTTPException(403, {"code": "forbidden", "message": "غير مصرّح"})


def current_staff(request: Request, db: Session = Depends(get_db)) -> Staff:
    token = request.cookies.get(COOKIE)
    sess = db.scalar(select(StaffSession).where(StaffSession.token_hash == token_hash(token))) if token else None
    if not sess or sess.expires_at < now():
        raise HTTPException(401, {"code": "unauthenticated"})
    user = db.get(StaffUser, sess.user_id)
    if not user or user.status != "active" or user.role not in ROLES:
        raise HTTPException(401, {"code": "unauthenticated"})
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        sent = request.headers.get("x-csrf-token", "")
        if not hmac.compare_digest(sent, csrf_for(token)):
            raise HTTPException(403, {"code": "csrf", "message": "انتهت صلاحية الجلسة. أعد تحميل الصفحة."})
    if not user.last_active_at or now() - user.last_active_at > timedelta(minutes=5):
        user.last_active_at = now()
        db.commit()
    return Staff(user, token)


def need(cap: str):
    """Dependency: signed in (401) and allowed by the role matrix (403 «غير مصرّح»)."""
    def dep(staff: Staff = Depends(current_staff)) -> Staff:
        if not staff.can(cap):
            raise forbidden()
        return staff
    return dep


def audit(db: Session, staff: Staff | None, action: str, entity: str, entity_id=None, diff: dict | None = None) -> None:
    """One audit row per write; the caller commits it with the change."""
    db.add(AuditLog(actor_id=staff.id if staff else None, action=action, entity=entity,
                    entity_id=None if entity_id is None else str(entity_id), diff=diff))
