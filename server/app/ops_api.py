"""Operations screens migrated from the old «منظومة مَقَام» (admin prompt §6.5–§6.8, §7.2, §7.4):
feature switches (+ the visitor-readable public config), translation channels, «صندوق النوازل» (human replies with a
required source and a second approver), «التوصيات المرفوعة للرئاسة» (human-written list), report approval, and the
optional TOTP second step for staff sign-in (Appendix C-5).
"""
import base64
import hashlib
import hmac
import os
import secrets
import struct
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from . import auth
from .admin_api import iso, me_out, question_of, rate_limited
from .maajem.api import client_key
from .switches import SWITCHES, _cache, switch_states
from .analytics_api import Q, build
from .auth import Staff, audit, need
from .db import get_db
from .maajem.policy import has_arabic
from .models import (
    FeatureSwitch, Language, LanguageTrack, Lecture, MaajemQuestionLog, NawazilReply, Recommendation, ReportVersion, ServiceHealthCheck,
    StaffTotp, StaffUser, Topic,
)

router = APIRouter(prefix="/api/admin")


def now() -> datetime:
    return datetime.now(timezone.utc)


# ------------------------------------------------------------------ feature switches (old «لوحة الخدمات والتشغيل»)

@router.get("/feature-switches")
def feature_switches(staff: Staff = Depends(need("health_view")), db: Session = Depends(get_db)):
    st = switch_states(db)
    names = {u.id: u.name for u in db.scalars(select(StaffUser).where(StaffUser.id.in_([r.updated_by for r in st.values() if r and r.updated_by])))}
    return [{"key": k, "old_id": o, "name": ar, "name_en": en, "enabled": st[k].enabled if st[k] else d, "default": d, "linked": linked,
             "updated_by": names.get(st[k].updated_by) if st[k] else None, "updated_at": iso(st[k].updated_at) if st[k] else None}
            for k, (o, ar, en, d, linked) in SWITCHES.items()]


class SwitchIn(BaseModel):
    enabled: bool


@router.patch("/feature-switches/{key}")
def patch_switch(key: str, body: SwitchIn, staff: Staff = Depends(need("health_edit")), db: Session = Depends(get_db)):
    if key not in SWITCHES:
        raise HTTPException(404, {"code": "not_found"})
    row = db.get(FeatureSwitch, key)
    before = row.enabled if row else SWITCHES[key][3]
    row = row or FeatureSwitch(key=key)
    row.enabled, row.updated_by, row.updated_at = body.enabled, staff.id, now()
    db.add(row)
    audit(db, staff, "feature_switch.set", "feature_switch", key, {"from": before, "to": body.enabled})
    db.commit()
    _cache["value"] = None
    return {"ok": True}


# ------------------------------------------------------------------ translation channels (old «حالة قنوات الترجمة الحية»)

@router.get("/translation-channels")
def translation_channels(staff: Staff = Depends(need("health_view")), db: Session = Depends(get_db)):
    """Technical status per language from real rows (never an "official" claim): يعمل = enabled with published captions/
    translation/dubbing; متدهور = enabled, tracks in the pipeline but nothing published yet; متوقف = language switched off;
    «لا مسار بعد» = no track in this language at all."""
    tracks = list(db.scalars(select(LanguageTrack)))
    notes: dict[str, dict] = {}
    for r in db.scalars(select(ServiceHealthCheck).where(ServiceHealthCheck.service.like("channel:%")).order_by(ServiceHealthCheck.checked_at)):
        notes[r.service.split(":", 1)[1]] = {"note": r.note, "at": iso(r.checked_at)}
    checked = iso(now())
    out = []
    for lang in db.scalars(select(Language).order_by(Language.order, Language.code)):
        mine = [t for t in tracks if t.language_code == lang.code]
        st = lambda t: (t.arabic_transcript_status,) if lang.code == "ar" else (t.captions_status, t.translation_status, t.dubbing_status)  # noqa: E731
        published = [t for t in mine if "published" in st(t)]
        waiting = [t for t in mine if {"machine_draft", "in_review", "approved"} & set(st(t))]
        status = "down" if not lang.enabled else "up" if published else "degraded" if waiting else "idle"
        out.append({"code": lang.code, "name": lang.native_name, "name_en": lang.english_name, "dir": lang.direction, "status": status,
                    "published": len(published), "waiting": len(waiting), "latency_ms": None, "last_check": checked,
                    "incident": notes.get(lang.code), "example": any(t.is_example for t in mine)})
    return out


class IncidentIn(BaseModel):
    note: str = Field(min_length=1, max_length=2000)


@router.post("/translation-channels/{code}/incident", status_code=201)
def channel_incident(code: str, body: IncidentIn, staff: Staff = Depends(need("health_edit")), db: Session = Depends(get_db)):
    if not db.get(Language, code):
        raise HTTPException(404, {"code": "not_found"})
    db.add(ServiceHealthCheck(service=f"channel:{code}", status="note", note=body.note.strip()))
    audit(db, staff, "translation_channel.incident", "language", code, {"note": body.note.strip()[:200]})
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ «صندوق النوازل»

def reply_out(db: Session, r: NawazilReply | None) -> dict | None:
    if not r:
        return None
    who = {u.id: u for u in db.scalars(select(StaffUser).where(StaffUser.id.in_([x for x in (r.author_id, r.approver_id) if x])))}
    lec = db.get(Lecture, r.source_lecture_id) if r.source_lecture_id else None
    role = lambda u: u.role if u else None  # noqa: E731
    return {"id": r.id, "body": r.body, "source_ref": r.source_ref, "source_lecture_id": r.source_lecture_id, "source_lecture": lec.title_ar if lec else None,
            "source_ms": r.source_ms, "status": r.status, "author": who[r.author_id].name if r.author_id in who else None, "author_id": r.author_id,
            "author_role": role(who.get(r.author_id)), "approver": who[r.approver_id].name if r.approver_id in who else None,
            "approver_note": r.approver_note, "approved_at": iso(r.approved_at), "updated_at": iso(r.updated_at or r.created_at), "example": r.is_example}


@router.get("/maajem/nawazil")
def nawazil(view: Literal["open", "pending", "approved", "all"] = "open", staff: Staff = Depends(need("maajem_view")), db: Session = Depends(get_db)):
    """Distinct not-found questions (same dataset as «الأسئلة غير المُجابة», a reply workflow view) with their latest reply."""
    topics = {t.id: t.name_ar for t in db.scalars(select(Topic))}
    replies: dict[int, NawazilReply] = {}
    for r in db.scalars(select(NawazilReply).order_by(NawazilReply.id)):
        replies[r.question_id] = r
    groups: dict[str, dict] = {}
    for log in db.scalars(select(MaajemQuestionLog).where(MaajemQuestionLog.answered.is_(False)).order_by(MaajemQuestionLog.id.desc()).limit(2000)):
        g = groups.get(log.normalised_question)
        if not g:
            if log.unanswered_status == "ignored":
                continue
            user = question_of(db, log)
            txt = user.text if user else log.normalised_question
            groups[log.normalised_question] = g = {
                "id": log.id, "question": txt, "lang": "ar" if has_arabic(txt) else (user.language if user and user.language != "ar" else "en"),
                "count": 0, "last_asked": iso(user.created_at) if user else None, "topic": topics.get(log.topic_id), "status": log.unanswered_status,
                "added_to_report": log.added_to_report, "example": log.is_example, "reply": None, "_ids": []}
        g["count"] += 1
        g["_ids"].append(log.id)
    rows = list(groups.values())
    for g in rows:
        r = next((replies[i] for i in g.pop("_ids") if i in replies), None)
        g["reply"] = reply_out(db, r)
        g["stage"] = r.status if r else "new"
    keep = {"open": ("new", "draft", "returned"), "pending": ("pending",), "approved": ("approved",)}.get(view)
    pending = sum(1 for g in rows if g["stage"] != "approved")
    return {"rows": [g for g in rows if not keep or g["stage"] in keep], "pending": pending}


class NawazilIn(BaseModel):
    action: Literal["draft", "submit", "approve", "return", "link", "needs_content", "report", "ignore"]
    body: str | None = Field(None, max_length=8000)
    source_ref: str | None = Field(None, max_length=1000)
    source_lecture_id: int | None = None
    source_ms: int | None = Field(None, ge=0)
    note: str | None = Field(None, max_length=2000)
    lecture_id: int | None = None


@router.patch("/maajem/nawazil/{log_id}")
def nawazil_patch(log_id: int, body: NawazilIn, staff: Staff = Depends(need("maajem_edit")), db: Session = Depends(get_db)):
    log = db.get(MaajemQuestionLog, log_id)
    if not log or log.answered:
        raise HTTPException(404, {"code": "not_found"})
    if body.action in ("link", "needs_content", "report", "ignore"):  # same effect as the «الأسئلة غير المُجابة» actions
        from .admin_api import UnansweredPatch, unanswered_patch
        return unanswered_patch(log_id, UnansweredPatch(action=body.action, lecture_id=body.lecture_id), staff, db)
    r = db.scalar(select(NawazilReply).where(NawazilReply.question_id == log_id).order_by(NawazilReply.id.desc()).limit(1))
    if body.action == "draft" or (body.action == "submit" and body.body is not None):
        if r and r.status in ("pending", "approved"):
            raise HTTPException(409, {"code": "locked"})
        text_ = (body.body or "").strip()
        src = (body.source_ref or "").strip()
        lec = db.get(Lecture, body.source_lecture_id) if body.source_lecture_id else None
        if body.source_lecture_id and not lec:
            raise HTTPException(422, {"code": "lecture_required"})
        if lec and not src:
            src = lec.title_ar
        if not text_:
            raise HTTPException(422, {"code": "reply_required"})
        if not src:  # a reply is a scholarly answer: it must say where it comes from (admin prompt §4.3)
            raise HTTPException(422, {"code": "source_required"})
        if not r or r.status == "approved":
            r = NawazilReply(question_id=log_id, body=text_, source_ref=src, author_id=staff.id)
            db.add(r)
        r.body, r.source_ref, r.source_lecture_id, r.source_ms = text_, src, body.source_lecture_id, body.source_ms if lec else None
        r.author_id, r.status, r.updated_at = staff.id, "draft", now()
        r.approver_id = r.approved_at = r.approver_note = None
    if body.action == "submit":
        if not r or r.status not in ("draft", "returned"):
            raise HTTPException(409, {"code": "no_draft"})
        r.status, r.updated_at = "pending", now()
    elif body.action in ("approve", "return"):
        if not r or r.status != "pending":
            raise HTTPException(409, {"code": "not_pending"})
        if r.author_id == staff.id:  # second-person approval, enforced here (not by hiding a button)
            raise HTTPException(403, {"code": "self_approval", "message": "لا يمكن اعتماد ردّ كتبته بنفسك"})
        if body.action == "return" and not (body.note or "").strip():
            raise HTTPException(422, {"code": "note_required"})
        r.status = "approved" if body.action == "approve" else "returned"
        r.approver_id, r.approver_note, r.updated_at = staff.id, (body.note or "").strip() or None, now()
        r.approved_at = now() if body.action == "approve" else None
    db.flush()
    audit(db, staff, f"nawazil.{body.action}", "nawazil_reply", r.id if r else None, {"question_id": log_id, "status": r.status if r else None})
    db.commit()
    return reply_out(db, r)


# ------------------------------------------------------------------ recommendations + report approval

def rec_out(r: Recommendation) -> dict:
    return {"id": r.id, "order": r.order, "title": r.title, "body": r.body, "author": r.author_name, "created_at": iso(r.created_at),
            "updated_at": iso(r.updated_at or r.created_at), "example": r.is_example}


@router.get("/analytics/recommendations")
def recommendations(staff: Staff = Depends(need("analytics_view")), db: Session = Depends(get_db)):
    return [rec_out(r) for r in db.scalars(select(Recommendation).order_by(Recommendation.order, Recommendation.id))]


class RecIn(BaseModel):
    id: int | None = None
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=4000)


@router.put("/analytics/recommendations")
def put_recommendations(body: list[RecIn], staff: Staff = Depends(need("analytics_edit")), db: Session = Depends(get_db)):
    """Replace the list (add / edit / reorder / remove) in one write. Text is whatever staff typed: no generation anywhere."""
    if len(body) > 50:
        raise HTTPException(422, {"code": "too_many"})
    old = {r.id: r for r in db.scalars(select(Recommendation))}
    keep = set()
    for i, x in enumerate(body):
        r = old.get(x.id) if x.id else None
        if r is None:
            r = Recommendation(author_id=staff.id, author_name=staff.user.name)
            db.add(r)
        elif (r.title, r.body) != (x.title.strip(), x.body.strip()):
            r.updated_at, r.is_example = now(), False  # an edited example becomes staff text
            r.author_id, r.author_name = staff.id, staff.user.name
        r.order, r.title, r.body = i, x.title.strip(), x.body.strip()
        if r.id:
            keep.add(r.id)
    removed = [i for i in old if i not in keep]
    if removed:
        db.execute(delete(Recommendation).where(Recommendation.id.in_(removed)))
    audit(db, staff, "recommendations.put", "recommendation", None, {"count": len(body), "removed": len(removed)})
    db.commit()
    return recommendations(staff, db)


def approval_out(db: Session, v: ReportVersion | None, n: int) -> dict | None:
    if not v:
        return None
    u = db.get(StaffUser, v.approved_by) if v.approved_by else None
    return {"version": n, "approved_by": u.name if u else None, "approved_at": iso(v.approved_at), "period": v.period}


def latest_approval(db: Session, period: str) -> dict | None:
    rows = list(db.scalars(select(ReportVersion).where(ReportVersion.period == period).order_by(ReportVersion.id)))
    return approval_out(db, rows[-1], len(rows)) if rows else None


@router.get("/analytics/report/approval")
def report_approval(q: Q = Depends(), staff: Staff = Depends(need("analytics_view")), db: Session = Depends(get_db)):
    return {"approval": latest_approval(db, f"{q.win.start}..{q.win.end}")}


@router.post("/analytics/report/approve")
def approve_report(q: Q = Depends(), staff: Staff = Depends(need("analytics_edit")), db: Session = Depends(get_db)):
    """draft → approved: stores the figures as approved, who and when. Nothing is sent anywhere (Appendix B-8)."""
    period = f"{q.win.start}..{q.win.end}"
    snap = build(db, q)
    snap["recommendations"] = recommendations(staff, db)
    db.add(ReportVersion(period=period, approved_by=staff.id, snapshot_json=snap))
    audit(db, staff, "report.approve", "report_version", period)
    db.commit()
    return {"approval": latest_approval(db, period)}


# ------------------------------------------------------------------ TOTP (old «رمز التحقق الأمني 2FA»)

TOTP_STEP, TOTP_DIGITS, TICKET_TTL = 30, 6, 300


def _key() -> bytes:
    return hashlib.sha256(b"totp-key:" + auth._secret()).digest()


def seal(secret: str) -> str:
    """Encrypt-then-MAC with an HMAC-SHA256 keystream derived from SESSION_SECRET (no extra dependency, never stored in clear)."""
    nonce = secrets.token_bytes(16)
    raw = secret.encode()
    stream = hmac.new(_key(), b"enc" + nonce, hashlib.sha256).digest()
    ct = bytes(a ^ b for a, b in zip(raw, stream))
    tag = hmac.new(_key(), b"mac" + nonce + ct, hashlib.sha256).digest()[:16]
    return base64.urlsafe_b64encode(nonce + tag + ct).decode()


def unseal(blob: str) -> str | None:
    d = base64.urlsafe_b64decode(blob.encode())
    nonce, tag, ct = d[:16], d[16:32], d[32:]
    if not hmac.compare_digest(tag, hmac.new(_key(), b"mac" + nonce + ct, hashlib.sha256).digest()[:16]):
        return None
    stream = hmac.new(_key(), b"enc" + nonce, hashlib.sha256).digest()
    return bytes(a ^ b for a, b in zip(ct, stream)).decode()


def totp(secret: str, at: float | None = None) -> str:
    """RFC 6238 (SHA-1, 30s, 6 digits): what authenticator apps compute."""
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    mac = hmac.new(key, struct.pack(">Q", int((at or time.time()) // TOTP_STEP)), hashlib.sha1).digest()
    o = mac[-1] & 15
    return str((struct.unpack(">I", mac[o:o + 4])[0] & 0x7FFFFFFF) % 10 ** TOTP_DIGITS).zfill(TOTP_DIGITS)


def code_ok(secret: str, code: str) -> bool:
    code = (code or "").strip()
    return any(hmac.compare_digest(totp(secret, time.time() + d * TOTP_STEP), code) for d in (-1, 0, 1))


def enrolled(db: Session, user_id: int) -> StaffTotp | None:
    t = db.get(StaffTotp, user_id)
    return t if t and t.enabled_at else None


def ticket_for(user_id: int) -> str:
    exp = int(time.time()) + TICKET_TTL
    return f"{user_id}.{exp}.{auth._mac(f'totp-ticket:{user_id}.{exp}')}"


def ticket_user(ticket: str) -> int | None:
    try:
        uid, exp, mac = ticket.split(".")
        if int(exp) < time.time() or not hmac.compare_digest(mac, auth._mac(f"totp-ticket:{uid}.{exp}")):
            return None
        return int(uid)
    except ValueError:
        return None


@router.get("/auth/totp")
def totp_status(staff: Staff = Depends(auth.current_staff), db: Session = Depends(get_db)):
    return {"enabled": bool(enrolled(db, staff.id))}


@router.post("/auth/totp/enroll")
def totp_enroll(staff: Staff = Depends(auth.current_staff), db: Session = Depends(get_db)):
    """New secret, shown once (to scan or type into an authenticator app). Active only after /auth/totp/confirm."""
    secret = base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")
    row = db.get(StaffTotp, staff.id) or StaffTotp(staff_id=staff.id)
    row.secret_enc, row.enabled_at = seal(secret), None
    db.add(row)
    audit(db, staff, "auth.totp_enroll_start", "staff_user", staff.id)
    db.commit()
    return {"secret": secret, "uri": f"otpauth://totp/Tibyan:{staff.user.email}?secret={secret}&issuer=Tibyan&digits=6&period=30"}


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=8)


@router.post("/auth/totp/confirm")
def totp_confirm(body: CodeIn, staff: Staff = Depends(auth.current_staff), db: Session = Depends(get_db)):
    row = db.get(StaffTotp, staff.id)
    secret = unseal(row.secret_enc) if row else None
    if not secret or not code_ok(secret, body.code):
        raise HTTPException(422, {"code": "bad_code"})
    row.enabled_at = now()
    audit(db, staff, "auth.totp_enabled", "staff_user", staff.id)
    db.commit()
    return {"enabled": True}


@router.post("/auth/totp/disable", status_code=204)
def totp_disable(body: CodeIn, staff: Staff = Depends(auth.current_staff), db: Session = Depends(get_db)):
    row = enrolled(db, staff.id)
    secret = unseal(row.secret_enc) if row else None
    if not secret or not code_ok(secret, body.code):
        raise HTTPException(422, {"code": "bad_code"})
    db.delete(row)
    audit(db, staff, "auth.totp_disabled", "staff_user", staff.id)
    db.commit()
    return Response(status_code=204)


class VerifyIn(BaseModel):
    ticket: str = Field(max_length=200)
    code: str = Field(min_length=6, max_length=8)


@router.post("/auth/totp/verify")
def totp_verify(body: VerifyIn, request: Request, response: Response, db: Session = Depends(get_db)):
    """Second sign-in step: the ticket from /auth/login (password already checked, 5 minutes) + the current code."""
    client = "client:" + client_key(request)
    retry = auth.throttle.retry_after(client, auth.CLIENT_LIMIT)
    if retry:
        return rate_limited(retry)
    uid = ticket_user(body.ticket)
    row = enrolled(db, uid) if uid else None
    user = db.get(StaffUser, uid) if uid else None
    secret = unseal(row.secret_enc) if row else None
    if not user or user.status != "active" or not secret or not code_ok(secret, body.code):
        auth.throttle.fail(client)
        audit(db, None, "auth.totp_failed", "staff_user", uid)
        db.commit()
        raise HTTPException(401, {"code": "bad_code"})
    token = auth.start_session(db, user)
    audit(db, Staff(user, token), "auth.login", "staff_user", user.id, {"totp": True})
    db.commit()
    auth.set_cookie(response, token)
    return me_out(user, token)


# ------------------------------------------------------------------ migration register (A-10 «حول»)

REGISTER = Path(__file__).resolve().parents[2] / "docs" / "admin-migration-register.md"


@router.get("/docs/migration-register")
def migration_register(staff: Staff = Depends(need("overview"))):
    try:
        return {"markdown": REGISTER.read_text(encoding="utf-8")}
    except OSError:
        raise HTTPException(404, {"code": "not_found"})
