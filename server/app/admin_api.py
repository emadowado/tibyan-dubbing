"""Admin API «بوابة الإدارة» (prompt §9.3, §12; M7 scope — analytics/report are M8).

Every endpoint is behind `need(capability)` (role matrix in app.auth.CAN): 401 when signed out, 403 «غير مصرّح» when the
role may not, 403 `csrf` when a write lacks the X-CSRF-Token header. Every write adds an audit_log row in the same commit.
"""
import os
import re
import secrets
import shutil
import time
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.orm import Session

from . import auth
from .api import detail_of, ts_ok, ZUBDA_MAX, ZUBDA_MIN, QUIZ_MAX, QUIZ_MIN
from .arabic import normalize_arabic
from .auth import Staff, audit, need
from .db import DATABASE_URL, get_db
from .maajem.api import GROUNDED, citations_of, client_key, limiter
from .maajem.policy import REFERRAL_AR, has_arabic, tx
from .maajem.providers import get_provider
from .models import (
    AuditLog, Chapter, Clip, DubbingAudio, Language, LanguageTrack, Lecture, LectureTopic, MaajemFeedback, MaajemMessage,
    MaajemQualityReview, MaajemQuestionLog, MaajemScopeSetting, MediaAsset, Place, Quiz, QuizOption, QuizQuestion, ScheduleSlot,
    ServiceHealthCheck, Sheikh, StaffUser, Topic, TranscriptSegment, TRACK_STATUSES, Zubda, ZubdaPoint,
)

router = APIRouter(prefix="/api/admin")
PUB = "published"
RANK = {s: i for i, s in enumerate(TRACK_STATUSES)}


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(d: datetime | None) -> str | None:
    return d.isoformat() if d else None


# ======================================================================= auth

class LoginIn(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=256)


def me_out(staff_user: StaffUser, token: str) -> dict:
    return {"user": {"id": staff_user.id, "email": staff_user.email, "name": staff_user.name, "role": staff_user.role,
                     "can": sorted(c for c, roles in auth.CAN.items() if staff_user.role in roles)},
            "csrf": auth.csrf_for(token), "demo": auth.demo_mode()}


@router.get("/auth/status")
def auth_status(db: Session = Depends(get_db)):
    """Public: whether sign-in is enabled (an active admin exists) and whether this is a demo environment."""
    enabled = db.scalar(select(func.count()).select_from(StaffUser).where(StaffUser.role == "admin", StaffUser.status == "active")) > 0
    return {"enabled": enabled, "demo": auth.demo_mode()}


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email, client = body.email.strip().lower(), "client:" + client_key(request)
    retry = max(auth.throttle.retry_after("email:" + email, auth.EMAIL_LIMIT), auth.throttle.retry_after(client, auth.CLIENT_LIMIT))
    if retry:
        return rate_limited(retry)
    user = db.scalar(select(StaffUser).where(StaffUser.email == email))
    if not auth.verify_password(user, body.password) or user.status != "active":
        auth.throttle.fail("email:" + email)
        auth.throttle.fail(client)
        audit(db, None, "auth.login_failed", "staff_user", user.id if user else None)
        db.commit()
        raise HTTPException(401, {"code": "bad_credentials"})
    auth.throttle.clear("email:" + email)
    from .ops_api import enrolled, ticket_for  # second step when the staff member enrolled TOTP (Appendix C-5)
    if enrolled(db, user.id):
        audit(db, None, "auth.password_ok_totp_pending", "staff_user", user.id)
        db.commit()
        return {"totp_required": True, "ticket": ticket_for(user.id)}
    token = auth.start_session(db, user)
    audit(db, Staff(user, token), "auth.login", "staff_user", user.id)
    db.commit()
    auth.set_cookie(response, token)
    return me_out(user, token)


def rate_limited(retry: int):
    return JSONResponse({"detail": {"code": "rate_limited", "retry_after": retry}}, status_code=429, headers={"Retry-After": str(retry)})


@router.post("/auth/logout", status_code=204)
def logout(staff: Staff = Depends(auth.current_staff), db: Session = Depends(get_db)):
    db.execute(delete(auth.StaffSession).where(auth.StaffSession.token_hash == auth.token_hash(staff.token)))
    audit(db, staff, "auth.logout", "staff_user", staff.id)
    db.commit()
    response = Response(status_code=204)
    auth.clear_cookie(response)
    return response


@router.get("/auth/me")
def me(staff: Staff = Depends(auth.current_staff)):
    return me_out(staff.user, staff.token)


class PasswordIn(BaseModel):
    current: str = Field(max_length=256)
    new: str = Field(max_length=256)


@router.post("/auth/password", status_code=204)
def change_password(body: PasswordIn, staff: Staff = Depends(auth.current_staff), db: Session = Depends(get_db)):
    if not auth.verify_password(staff.user, body.current):
        raise HTTPException(400, {"code": "bad_current"})
    if err := auth.password_problem(body.new):
        raise HTTPException(422, {"code": "weak_password", "message": err})
    staff.user.password_hash = auth.hash_password(body.new)
    db.execute(delete(auth.StaffSession).where(auth.StaffSession.user_id == staff.id, auth.StaffSession.token_hash != auth.token_hash(staff.token)))
    audit(db, staff, "auth.password_changed", "staff_user", staff.id)
    db.commit()
    return Response(status_code=204)


# ======================================================================= shared lookups

@router.get("/meta")
def meta(staff: Staff = Depends(auth.current_staff), db: Session = Depends(get_db)):
    """Pick-lists for forms and filters."""
    return {
        "sheikhs": [{"id": s.id, "name": s.name_ar, "is_example": s.is_example} for s in db.scalars(select(Sheikh).order_by(Sheikh.id))],
        "topics": [{"id": t.id, "slug": t.slug, "name": t.name_ar, "name_en": t.name_translations.get("en")} for t in db.scalars(select(Topic).order_by(Topic.order))],
        "places": [{"id": p.id, "name": p.name, "mosque": p.mosque, "is_example": p.is_example} for p in db.scalars(select(Place).order_by(Place.id))],
        "languages": [lang_out(x) for x in db.scalars(select(Language).order_by(Language.order))],
        "staff": [{"id": u.id, "name": u.name, "role": u.role} for u in db.scalars(select(StaffUser).order_by(StaffUser.name))],
    }


def lang_out(x: Language) -> dict:
    return {"code": x.code, "native_name": x.native_name, "english_name": x.english_name, "direction": x.direction,
            "font": x.font, "enabled": x.enabled, "order": x.order, "usage": x.usage}


# ======================================================================= tracks helpers

def components(t: LanguageTrack) -> dict[str, str]:
    if t.language_code == "ar":
        return {"arabic_transcript": t.arabic_transcript_status, "captions": t.captions_status}
    return {"captions": t.captions_status, "translation": t.translation_status, "dubbing": t.dubbing_status}


def overall(t: LanguageTrack) -> str:
    present = [s for s in components(t).values() if s != "not_available"]
    return min(present, key=RANK.__getitem__) if present else "not_available"


def set_components(t: LanguageTrack, frm: tuple[str, ...], to: str, only: tuple[str, ...] | None = None) -> None:
    for name, val in components(t).items():
        if val in frm and (only is None or name in only):
            setattr(t, f"{name}_status", to)


def get_track(db: Session, lecture_id: int, lang: str, create: bool = False) -> LanguageTrack:
    t = db.scalar(select(LanguageTrack).where(LanguageTrack.lecture_id == lecture_id, LanguageTrack.language_code == lang))
    if not t and create:
        if not db.get(Language, lang):
            raise HTTPException(404, {"code": "unknown_language"})
        t = LanguageTrack(lecture_id=lecture_id, language_code=lang, arabic_transcript_status="not_available",
                          captions_status="not_available", translation_status="not_available", dubbing_status="not_available", version=1)
        db.add(t)
        db.flush()
    if not t:
        raise HTTPException(404, {"code": "track_not_found"})
    return t


def track_row(db: Session, t: LanguageTrack, lec: Lecture | None = None) -> dict:
    lec = lec or db.get(Lecture, t.lecture_id)
    reviewer = db.get(StaffUser, t.reviewer_id) if t.reviewer_id else None
    return {"lecture_id": t.lecture_id, "lecture_title": lec.title_ar, "lecture_status": lec.status, "code": t.language_code,
            "native_name": (db.get(Language, t.language_code) or Language(native_name=t.language_code)).native_name,
            "statuses": {"arabic_transcript": t.arabic_transcript_status, "captions": t.captions_status,
                         "translation": t.translation_status, "dubbing": t.dubbing_status},
            "overall": overall(t), "reviewer": reviewer.name if reviewer else None, "reviewer_id": t.reviewer_id,
            "version": t.version, "is_example": t.is_example}


# ======================================================================= overview

@router.get("/overview")
def overview(staff: Staff = Depends(need("overview")), db: Session = Depends(get_db)):
    count = lambda q: db.scalar(select(func.count()).select_from(q.subquery())) or 0  # noqa: E731
    tracks = db.scalars(select(LanguageTrack)).all()
    in_review = db.scalars(select(Lecture).where(Lecture.status == "in_review")).all()
    t = now()
    slot = db.scalars(select(ScheduleSlot).where(ScheduleSlot.ends_at >= t).order_by(ScheduleSlot.starts_at).limit(1)).first()
    today = None
    if slot:
        lec = slot.lecture
        today = {"lecture_id": lec.id, "title": lec.title_ar, "sheikh": lec.sheikh.name_ar if lec.sheikh else None,
                 "place": lec.place.name if lec.place else None, "starts_at": iso(slot.starts_at), "ends_at": iso(slot.ends_at),
                 "status": lec.status, "live": slot.starts_at <= t and lec.kind == "live" and bool(lec.live_stream_url),
                 "is_example": lec.is_example}
    from .dashboards_api import active_visitors  # local import: dashboards_api imports this module
    return {
        "today": today,
        "counts": {
            "draft": count(select(Lecture.id).where(Lecture.status == "draft")),
            "in_review": len(in_review),
            "languages_waiting": sum(overall(x) in ("machine_draft", "in_review") for x in tracks),
            "unanswered": count(select(MaajemQuestionLog.id).where(MaajemQuestionLog.answered.is_(False), MaajemQuestionLog.unanswered_status.is_(None))),
            "ready": sum(all(c["ok"] for c in checklist(db, lec)) for lec in in_review),
        },
        "health": health_snapshot(db),
        "activity": activity(db, limit=10),
        "active_visitors": active_visitors(db),
    }


def activity(db: Session, limit: int = 10, entity: str | None = None, entity_id=None) -> list[dict]:
    q = select(AuditLog, StaffUser.name).outerjoin(StaffUser, AuditLog.actor_id == StaffUser.id).order_by(AuditLog.id.desc()).limit(limit)
    if entity:
        q = q.where(AuditLog.entity == entity, AuditLog.entity_id == str(entity_id))
    else:
        q = q.where(AuditLog.action.not_like("auth.%"))
    return [{"id": a.id, "actor": name, "action": a.action, "entity": a.entity, "entity_id": a.entity_id, "created_at": iso(a.created_at)}
            for a, name in db.execute(q).all()]


# ======================================================================= lectures

def get_lecture(db: Session, lecture_id: int) -> Lecture:
    lec = db.get(Lecture, lecture_id)
    if not lec:
        raise HTTPException(404, {"code": "lecture_not_found"})
    return lec


def lecture_row(lec: Lecture) -> dict:
    return {"id": lec.id, "title": lec.title_ar, "sheikh": lec.sheikh.name_ar if lec.sheikh else None, "sheikh_id": lec.sheikh_id,
            "place": lec.place.name if lec.place else None, "scheduled_at": iso(lec.scheduled_at), "status": lec.status,
            "languages": [{"code": t.language_code, "status": overall(t)} for t in sorted(lec.tracks, key=lambda x: x.language_code)],
            "updated_at": iso(lec.updated_at), "is_example": lec.is_example, "topics": [t.slug for t in lec.topics]}


@router.get("/lectures")
def lectures(q: str | None = None, status: Literal["draft", "in_review", "published", "archived", "ready"] | None = None,
             sheikh: int | None = None, topic: str | None = None, place: int | None = None,
             date_from: datetime | None = None, date_to: datetime | None = None,
             sort: Literal["updated", "title", "date"] = "updated", page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
             staff: Staff = Depends(need("content_view")), db: Session = Depends(get_db)):
    stmt = select(Lecture)
    if q and (nq := normalize_arabic(q)):
        stmt = stmt.where(or_(Lecture.search_text.contains(nq), Lecture.title_ar.contains(q)))
    if status:
        stmt = stmt.where(Lecture.status == ("in_review" if status == "ready" else status))
    if sheikh:
        stmt = stmt.where(Lecture.sheikh_id == sheikh)
    if place:
        stmt = stmt.where(Lecture.place_id == place)
    if topic:
        stmt = stmt.where(Lecture.id.in_(select(LectureTopic.lecture_id).join(Topic).where(Topic.slug == topic)))
    if date_from:
        stmt = stmt.where(Lecture.scheduled_at >= date_from)
    if date_to:
        stmt = stmt.where(Lecture.scheduled_at <= date_to)
    order = {"updated": Lecture.updated_at.desc(), "title": Lecture.title_ar.asc(), "date": Lecture.scheduled_at.desc()}[sort]
    rows = db.scalars(stmt.order_by(order, Lecture.id.desc())).unique().all()
    if status == "ready":
        rows = [x for x in rows if all(c["ok"] for c in checklist(db, x))]
    return {"items": [lecture_row(x) for x in rows[(page - 1) * page_size: page * page_size]], "total": len(rows),
            "page": page, "page_size": page_size}


class LectureIn(BaseModel):
    title_ar: str | None = Field(None, min_length=1, max_length=512)
    title_translations: dict[str, str] | None = None
    sheikh_id: int | None = None
    place_id: int | None = None
    scheduled_at: datetime | None = None
    duration_seconds: int | None = Field(None, ge=0, le=24 * 3600)
    kind: Literal["live", "recorded"] | None = None
    live_stream_url: str | None = Field(None, max_length=1024)
    description: str | None = Field(None, max_length=10_000)
    tags: list[str] | None = Field(None, max_length=30)
    topic_ids: list[int] | None = None
    is_example: bool | None = None


URL_RE = re.compile(r"^(https?://[^\s<>\"']+|/[^\s<>\"']*)$")


def safe_url(u: str | None, field: str) -> str | None:
    u = (u or "").strip()
    if not u:
        return None
    if not URL_RE.match(u):
        raise HTTPException(422, {"code": "bad_url", "field": field})
    return u


def apply_lecture(db: Session, lec: Lecture, body: LectureIn) -> dict:
    data = body.model_dump(exclude_unset=True)
    if "title_ar" in data and not (data["title_ar"] or "").strip():
        raise HTTPException(422, {"code": "title_required"})
    if data.get("sheikh_id") and not db.get(Sheikh, data["sheikh_id"]):
        raise HTTPException(422, {"code": "unknown_sheikh"})
    if data.get("place_id") and not db.get(Place, data["place_id"]):
        raise HTTPException(422, {"code": "unknown_place"})
    if "live_stream_url" in data:
        data["live_stream_url"] = safe_url(data["live_stream_url"], "live_stream_url")
    if "title_translations" in data:
        data["title_translations"] = {k: v.strip() for k, v in (data["title_translations"] or {}).items() if k in ("en", "ur", "id", "tr", "fr") and v.strip()}
    if "tags" in data:
        data["tags"] = [t.strip()[:64] for t in data["tags"] or [] if t.strip()]
    topic_ids = data.pop("topic_ids", None)
    diff = {}
    for k, v in data.items():
        if k == "title_ar":
            v = v.strip()
        if getattr(lec, k) != v:
            diff[k] = v if not isinstance(v, datetime) else iso(v)
            setattr(lec, k, v)
    if topic_ids is not None:
        topics = db.scalars(select(Topic).where(Topic.id.in_(topic_ids))).all()
        lec.topics = list(topics)
        diff["topic_ids"] = [t.id for t in topics]
    db.flush()
    sheikh = db.get(Sheikh, lec.sheikh_id) if lec.sheikh_id else None
    lec.search_text = normalize_arabic(" ".join(x for x in [lec.title_ar, sheikh.name_ar if sheikh else "", *(t.name_ar for t in lec.topics),
                                                         lec.description or ""] if x))
    return diff


@router.post("/lectures", status_code=201)
def create_lecture(body: LectureIn, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    if not body.title_ar or not body.title_ar.strip():
        raise HTTPException(422, {"code": "title_required"})
    lec = Lecture(slug=f"l-{secrets.token_hex(5)}", title_ar=body.title_ar.strip(), title_translations={}, search_text="",
                  status="draft", tags=[], created_by=staff.id, kind="recorded")
    db.add(lec)
    db.flush()
    diff = apply_lecture(db, lec, body)
    audit(db, staff, "lecture.create", "lecture", lec.id, diff)
    db.commit()
    return {"id": lec.id}


def segment_out(s: TranscriptSegment) -> dict:
    return {"id": s.id, "start_ms": s.start_ms, "end_ms": s.end_ms, "speaker_label": s.speaker_label, "text": s.text,
            "status": s.status, "contains_quran_flag": s.contains_quran_flag}


def segments(db: Session, lecture_id: int, lang: str):
    return db.scalars(select(TranscriptSegment).where(TranscriptSegment.lecture_id == lecture_id, TranscriptSegment.language_code == lang)
                      .order_by(TranscriptSegment.start_ms, TranscriptSegment.id)).all()


@router.get("/lectures/{lecture_id}")
def lecture(lecture_id: int, staff: Staff = Depends(need("content_view")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    scope = db.get(MaajemScopeSetting, lec.id)
    return {
        **lecture_row(lec), "slug": lec.slug, "title_translations": lec.title_translations, "place_id": lec.place_id,
        "duration_seconds": lec.duration_seconds, "kind": lec.kind, "live_stream_url": lec.live_stream_url,
        "description": lec.description, "tags": lec.tags, "topic_ids": [t.id for t in lec.topics],
        "media": [{"type": m.type, "source": m.source, "url": m.url, "youtube_id": m.youtube_id, "duration_seconds": m.duration_seconds} for m in lec.media],
        "transcript": [segment_out(s) for s in segments(db, lec.id, "ar")],
        "chapters": [{"id": c.id, "start_ms": c.start_ms, "title": c.title, "is_example": c.is_example}
                     for c in db.scalars(select(Chapter).where(Chapter.lecture_id == lec.id).order_by(Chapter.order, Chapter.start_ms))],
        "clips": [clip_out(c) for c in db.scalars(select(Clip).where(Clip.lecture_id == lec.id).order_by(Clip.start_ms))],
        "zubda": zubda_out(db.scalar(select(Zubda).where(Zubda.lecture_id == lec.id))),
        "quiz": quiz_out(db.scalar(select(Quiz).where(Quiz.lecture_id == lec.id))),
        "tracks": [track_row(db, t, lec) for t in sorted(lec.tracks, key=lambda x: x.language_code)],
        "slots": [{"id": s.id, "starts_at": iso(s.starts_at), "ends_at": iso(s.ends_at)}
                  for s in db.scalars(select(ScheduleSlot).where(ScheduleSlot.lecture_id == lec.id).order_by(ScheduleSlot.starts_at))],
        "checklist": checklist(db, lec),
        "history": activity(db, limit=20, entity="lecture", entity_id=lec.id),
        "maajem_enabled": scope.enabled_for_maajem if scope else True,
    }


@router.patch("/lectures/{lecture_id}")
def update_lecture(lecture_id: int, body: LectureIn, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    diff = apply_lecture(db, lec, body)
    if diff:
        audit(db, staff, "lecture.update", "lecture", lec.id, diff)
    db.commit()
    return {"ok": True, "updated_at": iso(lec.updated_at)}


def checklist(db: Session, lec: Lecture) -> list[dict]:
    """Review-before-publish (spec A-04): media ✓, transcript ✓, «الزبدة» reviewed ✓, Arabic captions ✓, no «مثال» data ✓."""
    z = db.scalar(select(Zubda).where(Zubda.lecture_id == lec.id))
    ar = next((t for t in lec.tracks if t.language_code == "ar"), None)
    has_seg = db.scalar(select(func.count()).select_from(TranscriptSegment).where(TranscriptSegment.lecture_id == lec.id, TranscriptSegment.language_code == "ar")) or 0
    example = lec.is_example or bool(z and z.is_example) or any(t.is_example for t in lec.tracks) or bool(db.scalar(
        select(func.count()).select_from(TranscriptSegment).where(TranscriptSegment.lecture_id == lec.id, TranscriptSegment.is_example.is_(True))))
    example = example or bool(db.scalar(select(func.count()).select_from(Clip).where(Clip.lecture_id == lec.id, Clip.is_example.is_(True))))
    example = example or bool(db.scalar(select(func.count()).select_from(Chapter).where(Chapter.lecture_id == lec.id, Chapter.is_example.is_(True))))
    return [
        {"key": "media", "ok": any(m.type in ("video", "audio") for m in lec.media) or bool(lec.live_stream_url)},
        {"key": "transcript", "ok": has_seg > 0},
        {"key": "zubda", "ok": bool(z and z.status in ("reviewed", PUB) and ZUBDA_MIN <= len(valid_points(z, lec)) <= ZUBDA_MAX)},
        {"key": "captions_ar", "ok": bool(ar and ar.captions_status in ("approved", PUB))},
        {"key": "no_example", "ok": not example},
    ]


def valid_points(z: Zubda, lec: Lecture) -> list:
    return [p for p in z.points if p.text.strip() and ts_ok(p.start_ms, lec)]


@router.post("/lectures/{lecture_id}/submit-review")
def submit_review(lecture_id: int, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    if lec.status not in ("draft",):
        raise HTTPException(409, {"code": "bad_state", "status": lec.status})
    lec.status = "in_review"
    audit(db, staff, "lecture.submit_review", "lecture", lec.id, {"status": "in_review"})
    db.commit()
    return {"status": lec.status}


@router.post("/lectures/{lecture_id}/publish")
def publish(lecture_id: int, staff: Staff = Depends(need("publish")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    items = checklist(db, lec)
    if not all(c["ok"] for c in items):
        raise HTTPException(409, {"code": "checklist_incomplete", "checklist": items})
    if lec.status not in ("draft", "in_review"):
        raise HTTPException(409, {"code": "bad_state", "status": lec.status})
    lec.status = PUB
    # what the reviewers approved goes live with the lecture
    z = db.scalar(select(Zubda).where(Zubda.lecture_id == lec.id))
    if z and z.status == "reviewed":
        z.status = PUB
    qz = db.scalar(select(Quiz).where(Quiz.lecture_id == lec.id))
    if qz and qz.status == "reviewed" and z and z.status == PUB:
        qz.status = PUB
    for t in lec.tracks:
        if any(v == "approved" for v in components(t).values()):
            publish_track(db, t)
    audit(db, staff, "lecture.publish", "lecture", lec.id, {"status": PUB})
    db.commit()
    return {"status": lec.status}


@router.post("/lectures/{lecture_id}/archive")
def archive(lecture_id: int, staff: Staff = Depends(need("publish")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    lec.status = "archived"
    audit(db, staff, "lecture.archive", "lecture", lec.id, {"status": "archived"})
    db.commit()
    return {"status": lec.status}


@router.post("/lectures/{lecture_id}/restore")
def restore(lecture_id: int, staff: Staff = Depends(need("publish")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    if lec.status not in ("archived", PUB):
        raise HTTPException(409, {"code": "bad_state", "status": lec.status})
    lec.status = "draft"
    audit(db, staff, "lecture.to_draft", "lecture", lec.id, {"status": "draft"})
    db.commit()
    return {"status": lec.status}


@router.post("/lectures/{lecture_id}/duplicate", status_code=201)
def duplicate(lecture_id: int, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    src = get_lecture(db, lecture_id)
    lec = Lecture(slug=f"l-{secrets.token_hex(5)}", title_ar=f"{src.title_ar} (نسخة)", title_translations=dict(src.title_translations),
                  search_text=src.search_text, sheikh_id=src.sheikh_id, place_id=src.place_id, duration_seconds=src.duration_seconds,
                  kind=src.kind, description=src.description, tags=list(src.tags), is_example=src.is_example, status="draft", created_by=staff.id)
    lec.topics = list(src.topics)
    db.add(lec)
    db.flush()
    audit(db, staff, "lecture.duplicate", "lecture", lec.id, {"from": src.id})
    db.commit()
    return {"id": lec.id}


@router.get("/lectures/{lecture_id}/preview")
def preview(lecture_id: int, staff: Staff = Depends(need("content_view")), db: Session = Depends(get_db)):
    """«معاينة كزائر»: the visitor lecture payload regardless of status (published languages/zubda rules still apply)."""
    return detail_of(db, get_lecture(db, lecture_id))


# ---------- media (URL fields; no upload storage without credentials, prompt §2) ----------

YT_RE = re.compile(r"(?:v=|youtu\.be/|embed/|shorts/|live/)([A-Za-z0-9_-]{11})")
YT_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


class MediaIn(BaseModel):
    type: Literal["video", "audio", "poster"]
    source: Literal["youtube", "hls", "url"]
    url: str | None = Field(None, max_length=1024)
    youtube_id: str | None = Field(None, max_length=64)
    duration_seconds: int | None = Field(None, ge=0, le=24 * 3600)


@router.put("/lectures/{lecture_id}/media")
def put_media(lecture_id: int, body: list[MediaIn], staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    if len(body) > 10:
        raise HTTPException(422, {"code": "too_many"})
    rows = []
    for m in body:
        yid, url = None, None
        if m.source == "youtube":
            raw = (m.youtube_id or m.url or "").strip()
            hit = YT_ID.match(raw) or YT_RE.search(raw)
            if not hit:
                raise HTTPException(422, {"code": "bad_youtube"})
            yid = hit.group(1) if hit.re is YT_RE else raw
            # each lecture has its own media (prompt §13): one YouTube id is never attached to two lectures
            if db.scalar(select(MediaAsset.id).where(MediaAsset.youtube_id == yid, MediaAsset.lecture_id != lec.id)):
                raise HTTPException(409, {"code": "media_reused"})
        else:
            url = safe_url(m.url, "url")
            if not url:
                raise HTTPException(422, {"code": "bad_url", "field": "url"})
        rows.append(MediaAsset(lecture_id=lec.id, type=m.type, source=m.source, url=url, youtube_id=yid, duration_seconds=m.duration_seconds))
    db.execute(delete(MediaAsset).where(MediaAsset.lecture_id == lec.id))
    db.add_all(rows)
    if not lec.duration_seconds:
        lec.duration_seconds = next((m.duration_seconds for m in body if m.duration_seconds), None)
    audit(db, staff, "lecture.media", "lecture", lec.id, {"media": [m.model_dump() for m in body]})
    db.commit()
    db.refresh(lec)
    return {"ok": True}


# ---------- transcript ----------

SPK_RE = re.compile(r"^\s*spk[\s:_-]*(\d+)\s*$", re.I)
FRIENDLY = {0: "الشيخ", 1: "المترجم", 2: "السائل"}
QURAN_HINT = re.compile(r"[﴿﴾]|قال\s+(الله\s+)?تعالي|قوله\s+تعالي|بسم\s+الله\s+الرحمن\s+الرحيم")


def friendly_speaker(raw: str | None) -> str | None:
    """Never store or show raw diarisation ids such as spk:0 (spec C-30)."""
    raw = (raw or "").strip()
    if not raw:
        return None
    m = SPK_RE.match(raw)
    if m:
        n = int(m.group(1))
        return FRIENDLY.get(n, f"متحدث {n + 1}")
    return raw[:64]


def may_contain_quran(text_: str) -> bool:
    """Heuristic flag for the editor warning; the text itself is never changed (prompt §14.11)."""
    return bool(QURAN_HINT.search(normalize_arabic(text_)))


class SegmentIn(BaseModel):
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=0)
    speaker_label: str | None = Field(None, max_length=64)
    text: str = Field(min_length=1, max_length=2000)


def save_segments(db: Session, lec: Lecture, lang: str, body: list[SegmentIn]) -> list[TranscriptSegment]:
    if len(body) > 5000:
        raise HTTPException(422, {"code": "too_many"})
    for i, s in enumerate(body):
        if s.end_ms <= s.start_ms or not ts_ok(s.end_ms, lec) or not s.text.strip():
            raise HTTPException(422, {"code": "bad_segment", "index": i})
    t = get_track(db, lec.id, lang, create=True)
    # an edit needs a fresh review before visitors see it again (prompt §14.7)
    if lang == "ar":
        t.arabic_transcript_status = t.captions_status = "in_review"
    else:
        t.captions_status = t.translation_status = "in_review"
    t.version += 1
    db.execute(delete(TranscriptSegment).where(TranscriptSegment.lecture_id == lec.id, TranscriptSegment.language_code == lang))
    rows = [TranscriptSegment(lecture_id=lec.id, language_code=lang, start_ms=s.start_ms, end_ms=s.end_ms,
                              speaker_label=friendly_speaker(s.speaker_label), text=s.text.strip(),
                              search_text=normalize_arabic(s.text), status="in_review", contains_quran_flag=may_contain_quran(s.text))
            for s in sorted(body, key=lambda x: x.start_ms)]
    db.add_all(rows)
    return rows


@router.get("/lectures/{lecture_id}/transcript")
def get_transcript(lecture_id: int, lang: str = "ar", staff: Staff = Depends(need("content_view")), db: Session = Depends(get_db)):
    get_lecture(db, lecture_id)
    return [segment_out(s) for s in segments(db, lecture_id, lang)]


@router.put("/lectures/{lecture_id}/transcript")
def put_transcript(lecture_id: int, body: list[SegmentIn], staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    rows = save_segments(db, lec, "ar", body)
    audit(db, staff, "lecture.transcript", "lecture", lec.id, {"lang": "ar", "segments": len(rows)})
    db.commit()
    return [segment_out(s) for s in rows]


TIME_RE = re.compile(r"(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?")
CUE_RE = re.compile(rf"({TIME_RE.pattern})\s*-->\s*({TIME_RE.pattern})")


def to_ms(m: re.Match, off: int = 0) -> int:
    h, mi, s, frac = (m.group(off + i) for i in range(1, 5))
    return ((int(h or 0) * 60 + int(mi)) * 60 + int(s)) * 1000 + int((frac or "0").ljust(3, "0")[:3])


def parse_cues(raw: str) -> list[dict]:
    """SRT / WebVTT → segments. VTT voice tags <v Name> become the (friendly) speaker; other tags are stripped."""
    out = []
    for block in re.split(r"\r?\n\s*\r?\n", raw.replace("﻿", "")):
        lines = [x for x in block.strip().splitlines() if x.strip()]
        idx = next((i for i, x in enumerate(lines) if "-->" in x), None)
        if idx is None:
            continue
        m = CUE_RE.search(lines[idx])
        if not m:
            raise HTTPException(422, {"code": "bad_file", "line": lines[idx][:80]})
        body = " ".join(lines[idx + 1:])
        spk = re.search(r"<v(?:\.[^ >]*)?\s+([^>]+)>", body)
        txt = re.sub(r"<[^>]+>", "", body).strip()
        if txt:
            out.append({"start_ms": to_ms(m, 1), "end_ms": to_ms(m, 6), "speaker_label": spk.group(1).strip() if spk else None, "text": txt})
    return out


def parse_txt(raw: str, duration_s: int | None) -> list[dict]:
    """TXT: each segment starts with a timestamp («00:12 نص…» or «[1:02:03] نص…»); untimed lines join the previous one."""
    out: list[dict] = []
    for n, line in enumerate(raw.replace("﻿", "").splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        m = re.match(rf"^\[?({TIME_RE.pattern})\]?\s*(.*)$", line)
        if m:
            out.append({"start_ms": to_ms(m, 1), "text": m.group(6).strip(), "speaker_label": None})
        elif out:
            out[-1]["text"] = f'{out[-1]["text"]} {line}'.strip()
        else:
            raise HTTPException(422, {"code": "txt_needs_timestamps", "line": n})
    for i, s in enumerate(out):
        s["end_ms"] = out[i + 1]["start_ms"] if i + 1 < len(out) else (duration_s * 1000 if duration_s else s["start_ms"] + 5000)
    return [s for s in out if s["text"] and s["end_ms"] > s["start_ms"]]


@router.post("/lectures/{lecture_id}/transcript/import")
async def import_transcript(lecture_id: int, file: UploadFile = File(...), lang: str = "ar",
                            staff: Staff = Depends(auth.current_staff), db: Session = Depends(get_db)):
    """SRT / VTT / TXT (≤ 2 MB, UTF-8) → replaces the segments of `lang`, stored in the database."""
    if not staff.can("content_edit" if lang == "ar" else "languages"):
        raise auth.forbidden()
    lec = get_lecture(db, lecture_id)
    name = (file.filename or "").lower()
    ext = name.rsplit(".", 1)[-1] if "." in name else ""
    if ext not in ("srt", "vtt", "txt"):
        raise HTTPException(415, {"code": "bad_type"})
    raw = await file.read(2 * 1024 * 1024 + 1)
    if len(raw) > 2 * 1024 * 1024:
        raise HTTPException(413, {"code": "too_large"})
    try:
        txt = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise HTTPException(422, {"code": "not_utf8"})
    parsed = parse_txt(txt, lec.duration_seconds) if ext == "txt" else parse_cues(txt)
    if not parsed:
        raise HTTPException(422, {"code": "empty_file"})
    try:
        body = [SegmentIn(**s) for s in parsed]
    except ValueError:
        raise HTTPException(422, {"code": "bad_file"})
    rows = save_segments(db, lec, lang, body)
    audit(db, staff, "lecture.transcript_import", "lecture", lec.id, {"lang": lang, "file": name[:120], "segments": len(rows)})
    db.commit()
    return [segment_out(s) for s in rows]


# ---------- chapters / clips / schedule ----------

class ChapterIn(BaseModel):
    start_ms: int = Field(ge=0)
    title: str = Field(min_length=1, max_length=512)


@router.put("/lectures/{lecture_id}/chapters")
def put_chapters(lecture_id: int, body: list[ChapterIn], staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    if len(body) > 100 or any(not ts_ok(c.start_ms, lec) for c in body):
        raise HTTPException(422, {"code": "bad_chapter"})
    db.execute(delete(Chapter).where(Chapter.lecture_id == lec.id))
    db.add_all([Chapter(lecture_id=lec.id, start_ms=c.start_ms, title=c.title.strip(), order=i) for i, c in enumerate(body)])
    audit(db, staff, "lecture.chapters", "lecture", lec.id, {"chapters": len(body)})
    db.commit()
    return {"ok": True}


class ClipIn(BaseModel):
    start_ms: int | None = Field(None, ge=0)
    end_ms: int | None = Field(None, ge=0)
    title: str | None = Field(None, min_length=1, max_length=512)
    published: bool | None = None


def clip_out(c: Clip) -> dict:
    return {"id": c.id, "start_ms": c.start_ms, "end_ms": c.end_ms, "title": c.title, "published": c.published, "is_example": c.is_example}


def check_clip(c: Clip, lec: Lecture) -> None:
    if c.end_ms <= c.start_ms or not ts_ok(c.end_ms, lec) or c.end_ms - c.start_ms > 180_000:
        raise HTTPException(422, {"code": "bad_clip"})


@router.post("/lectures/{lecture_id}/clips", status_code=201)
def add_clip(lecture_id: int, body: ClipIn, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    if body.start_ms is None or body.end_ms is None or not body.title:
        raise HTTPException(422, {"code": "bad_clip"})
    c = Clip(lecture_id=lec.id, start_ms=body.start_ms, end_ms=body.end_ms, title=body.title.strip(), published=bool(body.published))
    check_clip(c, lec)
    db.add(c)
    db.flush()
    audit(db, staff, "lecture.clip_add", "lecture", lec.id, {"clip": c.id})
    db.commit()
    return clip_out(c)


@router.patch("/lectures/{lecture_id}/clips/{clip_id}")
def edit_clip(lecture_id: int, clip_id: int, body: ClipIn, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    c = db.get(Clip, clip_id)
    if not c or c.lecture_id != lec.id:
        raise HTTPException(404, {"code": "clip_not_found"})
    data = body.model_dump(exclude_unset=True, exclude_none=True)
    for k, v in data.items():
        setattr(c, k, v.strip() if isinstance(v, str) else v)
    check_clip(c, lec)
    audit(db, staff, "lecture.clip_edit", "lecture", lec.id, {"clip": c.id, **data})
    db.commit()
    return clip_out(c)


@router.delete("/lectures/{lecture_id}/clips/{clip_id}", status_code=204)
def delete_clip(lecture_id: int, clip_id: int, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    c = db.get(Clip, clip_id)
    if not c or c.lecture_id != lecture_id:
        raise HTTPException(404, {"code": "clip_not_found"})
    db.delete(c)
    audit(db, staff, "lecture.clip_delete", "lecture", lecture_id, {"clip": clip_id})
    db.commit()
    return Response(status_code=204)


class SlotIn(BaseModel):
    starts_at: datetime
    ends_at: datetime


@router.put("/lectures/{lecture_id}/schedule")
def put_schedule(lecture_id: int, body: list[SlotIn], staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    if len(body) > 50 or any(s.ends_at <= s.starts_at or s.starts_at.tzinfo is None for s in body):
        raise HTTPException(422, {"code": "bad_slot"})
    db.execute(delete(ScheduleSlot).where(ScheduleSlot.lecture_id == lec.id))
    db.add_all([ScheduleSlot(lecture_id=lec.id, starts_at=s.starts_at, ends_at=s.ends_at) for s in body])
    audit(db, staff, "lecture.schedule", "lecture", lec.id, {"slots": [(iso(s.starts_at), iso(s.ends_at)) for s in body]})
    db.commit()
    return {"ok": True}


# ---------- «الزبدة» and quiz (timestamps validated like M5) ----------

AUTHOR_STATUS = Literal["draft", "reviewed", "published"]


def zubda_out(z: Zubda | None) -> dict | None:
    if not z:
        return None
    return {"status": z.status, "is_example": z.is_example, "key_terms": z.key_terms, "generated_at": iso(z.generated_at),
            "reviewer": z.reviewer.name if z.reviewer else None,
            "points": [{"text": p.text, "start_ms": p.start_ms} for p in z.points]}


class PointIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    start_ms: int = Field(ge=0)


class ZubdaIn(BaseModel):
    status: AUTHOR_STATUS = "draft"
    points: list[PointIn] = Field(max_length=ZUBDA_MAX)
    key_terms: list[str] = Field(default_factory=list, max_length=12)
    is_example: bool = False


def status_allowed(staff: Staff, status: str) -> None:
    if status == PUB and not staff.can("publish"):
        raise auth.forbidden()


@router.put("/lectures/{lecture_id}/zubda")
def put_zubda(lecture_id: int, body: ZubdaIn, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    status_allowed(staff, body.status)
    bad = [i for i, p in enumerate(body.points) if not p.text.strip() or not ts_ok(p.start_ms, lec)]
    if bad:
        raise HTTPException(422, {"code": "bad_timestamp", "indexes": bad})
    if body.status != "draft" and len(body.points) < ZUBDA_MIN:
        raise HTTPException(422, {"code": "too_few_points", "min": ZUBDA_MIN})
    z = db.scalar(select(Zubda).where(Zubda.lecture_id == lec.id))
    if not z:
        z = Zubda(lecture_id=lec.id, generated_at=None)
        db.add(z)
    z.status, z.is_example = body.status, body.is_example
    z.key_terms = [t.strip()[:80] for t in body.key_terms if t.strip()]
    z.reviewed_by = staff.id if body.status != "draft" else None
    z.points = [ZubdaPoint(order=i, text=p.text.strip(), start_ms=p.start_ms, supporting_segment_ids=[]) for i, p in enumerate(body.points)]
    audit(db, staff, "lecture.zubda", "lecture", lec.id, {"status": body.status, "points": len(body.points)})
    db.commit()
    db.refresh(z)
    return zubda_out(z)


def quiz_out(q: Quiz | None) -> dict | None:
    if not q:
        return None
    return {"status": q.status, "is_example": q.is_example, "questions": [
        {"text": x.text, "source_start_ms": x.source_start_ms, "options": [{"text": o.text, "is_correct": o.is_correct} for o in x.options]}
        for x in q.questions]}


class OptionIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    is_correct: bool = False


class QuestionIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    source_start_ms: int = Field(ge=0)
    options: list[OptionIn] = Field(min_length=2, max_length=6)


class QuizIn(BaseModel):
    status: AUTHOR_STATUS = "draft"
    questions: list[QuestionIn] = Field(max_length=QUIZ_MAX)
    is_example: bool = False


@router.put("/lectures/{lecture_id}/quiz")
def put_quiz(lecture_id: int, body: QuizIn, staff: Staff = Depends(need("content_edit")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    status_allowed(staff, body.status)
    bad = [i for i, q in enumerate(body.questions) if not ts_ok(q.source_start_ms, lec) or sum(o.is_correct for o in q.options) != 1]
    if bad:
        raise HTTPException(422, {"code": "bad_question", "indexes": bad})
    if body.status != "draft" and len(body.questions) < QUIZ_MIN:
        raise HTTPException(422, {"code": "too_few_questions", "min": QUIZ_MIN})
    if body.status == PUB:
        z = db.scalar(select(Zubda).where(Zubda.lecture_id == lec.id))
        if not z or z.status != PUB:
            raise HTTPException(409, {"code": "zubda_not_published"})
    qz = db.scalar(select(Quiz).where(Quiz.lecture_id == lec.id))
    if not qz:
        qz = Quiz(lecture_id=lec.id)
        db.add(qz)
    qz.status, qz.is_example = body.status, body.is_example
    qz.questions = [QuizQuestion(order=i, text=q.text.strip(), source_start_ms=q.source_start_ms,
                                 options=[QuizOption(order=j, text=o.text.strip(), is_correct=o.is_correct) for j, o in enumerate(q.options)])
                    for i, q in enumerate(body.questions)]
    audit(db, staff, "lecture.quiz", "lecture", lec.id, {"status": body.status, "questions": len(body.questions)})
    db.commit()
    db.refresh(qz)
    return quiz_out(qz)


# ======================================================================= languages (translation & dubbing)

@router.get("/language-tracks")
def tracks_queue(tab: Literal["all", "waiting", "in_review", "approved", "published"] = "all", lang: str | None = None,
                 lecture_id: int | None = None, reviewer_id: int | None = None,
                 type: Literal["captions", "translation", "dubbing"] | None = None,
                 staff: Staff = Depends(need("languages")), db: Session = Depends(get_db)):
    q = select(LanguageTrack).join(Lecture).where(Lecture.status != "archived").order_by(Lecture.updated_at.desc(), LanguageTrack.language_code)
    if lang:
        q = q.where(LanguageTrack.language_code == lang)
    if lecture_id:
        q = q.where(LanguageTrack.lecture_id == lecture_id)
    if reviewer_id:
        q = q.where(LanguageTrack.reviewer_id == reviewer_id)
    want = {"waiting": "machine_draft", "in_review": "in_review", "approved": "approved", "published": PUB}.get(tab)
    rows = []
    for t in db.scalars(q):
        if want and overall(t) != want:
            continue
        if type and components(t).get(type, "not_available") == "not_available":
            continue
        rows.append(track_row(db, t))
    return rows


@router.get("/language-tracks/{lecture_id}/{lang}")
def track_detail(lecture_id: int, lang: str, staff: Staff = Depends(need("languages")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    t = get_track(db, lecture_id, lang)
    dub = db.scalar(select(DubbingAudio).where(DubbingAudio.lecture_id == lec.id, DubbingAudio.language_code == lang))
    language = db.get(Language, lang)
    return {
        **track_row(db, t, lec), "direction": language.direction if language else "ltr", "duration_seconds": lec.duration_seconds,
        "media": [{"type": m.type, "source": m.source, "url": m.url, "youtube_id": m.youtube_id} for m in lec.media],
        "arabic": [segment_out(s) for s in segments(db, lec.id, "ar")],
        "segments": [segment_out(s) for s in segments(db, lec.id, lang)] if lang != "ar" else [],
        "dubbing": {"url": dub.url, "offset_ms": dub.offset_ms, "status": dub.status} if dub else None,
        "history": [a for a in activity(db, limit=30, entity="lecture", entity_id=lec.id) if a["action"].startswith("track.")],
    }


class TrackPatch(BaseModel):
    segments: list[SegmentIn] | None = None
    assign_to_me: bool | None = None


@router.patch("/language-tracks/{lecture_id}/{lang}")
def track_patch(lecture_id: int, lang: str, body: TrackPatch, staff: Staff = Depends(need("languages")), db: Session = Depends(get_db)):
    """Upsert the lecture × language row; optionally save its segments (→ قيد المراجعة) and take it as reviewer."""
    lec = get_lecture(db, lecture_id)
    t = get_track(db, lec.id, lang, create=True)
    diff = {}
    if body.segments is not None:
        diff["segments"] = len(save_segments(db, lec, lang, body.segments))
    if body.assign_to_me or body.segments is not None:
        t.reviewer_id = staff.id
        diff["reviewer"] = staff.id
    audit(db, staff, "track.save", "lecture", lec.id, {"lang": lang, **diff})
    db.commit()
    return track_row(db, t, lec)


class DubbingIn(BaseModel):
    url: str = Field(min_length=1, max_length=1024)
    offset_ms: int = Field(0, ge=-10_000, le=10_000)


@router.put("/language-tracks/{lecture_id}/{lang}/dubbing")
def put_dubbing(lecture_id: int, lang: str, body: DubbingIn, staff: Staff = Depends(need("languages")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    if lang == "ar":
        raise HTTPException(422, {"code": "no_dubbing_for_source"})
    t = get_track(db, lec.id, lang, create=True)
    url = safe_url(body.url, "url")
    dub = db.scalar(select(DubbingAudio).where(DubbingAudio.lecture_id == lec.id, DubbingAudio.language_code == lang))
    if not dub:
        dub = DubbingAudio(lecture_id=lec.id, language_code=lang, url=url)
        db.add(dub)
    dub.url, dub.offset_ms, dub.status = url, body.offset_ms, "in_review"
    t.dubbing_status, t.reviewer_id = "in_review", staff.id
    audit(db, staff, "track.dubbing", "lecture", lec.id, {"lang": lang, "offset_ms": body.offset_ms})
    db.commit()
    return track_row(db, t, lec)


def publish_track(db: Session, t: LanguageTrack) -> None:
    set_components(t, ("approved",), PUB)
    st = components(t)
    seg_live = st.get("captions") == PUB or st.get("translation") == PUB or st.get("arabic_transcript") == PUB
    if seg_live:
        db.execute(TranscriptSegment.__table__.update().where(TranscriptSegment.lecture_id == t.lecture_id,
                                                              TranscriptSegment.language_code == t.language_code).values(status=PUB))
    if st.get("dubbing") == PUB:
        db.execute(DubbingAudio.__table__.update().where(DubbingAudio.lecture_id == t.lecture_id,
                                                         DubbingAudio.language_code == t.language_code).values(status=PUB))


class ReturnIn(BaseModel):
    note: str = Field("", max_length=1000)


@router.post("/language-tracks/{lecture_id}/{lang}/{action}")
def track_action(lecture_id: int, lang: str, action: Literal["approve", "return", "publish"], body: ReturnIn | None = None,
                 staff: Staff = Depends(need("languages")), db: Session = Depends(get_db)):
    lec = get_lecture(db, lecture_id)
    t = get_track(db, lec.id, lang)
    if action == "approve":
        if not any(v in ("machine_draft", "in_review") for v in components(t).values()):
            raise HTTPException(409, {"code": "nothing_to_approve"})
        set_components(t, ("machine_draft", "in_review"), "approved")
        db.execute(DubbingAudio.__table__.update().where(DubbingAudio.lecture_id == lec.id, DubbingAudio.language_code == lang,
                                                         DubbingAudio.status != PUB).values(status="approved"))
        t.reviewer_id = staff.id
    elif action == "return":
        set_components(t, ("in_review", "approved"), "machine_draft")
    else:
        if not any(v == "approved" for v in components(t).values()):
            raise HTTPException(409, {"code": "nothing_approved"})
        publish_track(db, t)
    audit(db, staff, f"track.{action}", "lecture", lec.id, {"lang": lang, "note": (body.note if body else "")[:1000] or None})
    db.commit()
    return track_row(db, t, lec)


class LanguageIn(BaseModel):
    code: str = Field(pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$")
    native_name: str = Field(min_length=1, max_length=64)
    english_name: str = Field(min_length=1, max_length=64)
    direction: Literal["rtl", "ltr"]
    font: str | None = Field(None, max_length=64)
    enabled: bool = True
    usage: list[Literal["ui", "captions", "dubbing"]] = Field(default_factory=lambda: ["captions"])


@router.get("/languages")
def languages(staff: Staff = Depends(need("languages")), db: Session = Depends(get_db)):
    return [lang_out(x) for x in db.scalars(select(Language).order_by(Language.order))]


@router.put("/languages")
def put_languages(body: list[LanguageIn], staff: Staff = Depends(need("languages")), db: Session = Depends(get_db)):
    """Curated caption/dubbing list: order = list order. Languages in use are disabled, never deleted."""
    if len({x.code for x in body}) != len(body) or not any(x.code == "ar" for x in body):
        raise HTTPException(422, {"code": "bad_languages"})
    for i, x in enumerate(body):
        row = db.get(Language, x.code) or Language(code=x.code)
        for k, v in x.model_dump().items():
            setattr(row, k, v)
        row.order = i
        if x.code == "ar":
            row.enabled = True
        db.add(row)
    audit(db, staff, "languages.update", "language", None, {"codes": [x.code for x in body]})
    db.commit()
    return [lang_out(x) for x in db.scalars(select(Language).order_by(Language.order))]


# ======================================================================= معاجم operations

def question_of(db: Session, log: MaajemQuestionLog) -> MaajemMessage | None:
    a = db.get(MaajemMessage, log.message_id)
    return db.scalar(select(MaajemMessage).where(MaajemMessage.conversation_id == a.conversation_id, MaajemMessage.role == "user",
                                                 MaajemMessage.id < a.id).order_by(MaajemMessage.id.desc()).limit(1)) if a else None


@router.get("/maajem/unanswered")
def unanswered(view: Literal["open", "needs_content", "linked", "ignored", "all"] = "open",
               staff: Staff = Depends(need("maajem_view")), db: Session = Depends(get_db)):
    """Not-found questions grouped by normalised text (one row per distinct question), then by topic."""
    q = select(MaajemQuestionLog).where(MaajemQuestionLog.answered.is_(False)).order_by(MaajemQuestionLog.id.desc()).limit(2000)
    groups: dict[str, dict] = {}
    topics = {t.id: t.name_ar for t in db.scalars(select(Topic))}
    for log in db.scalars(q):
        g = groups.get(log.normalised_question)
        if not g:
            user = question_of(db, log)
            txt = user.text if user else log.normalised_question
            groups[log.normalised_question] = g = {
                "id": log.id, "question": txt, "lang": "ar" if has_arabic(txt) else (user.language if user and user.language != "ar" else "en"),
                "count": 0, "last_asked": iso(user.created_at) if user else None, "status": log.unanswered_status,
                "linked_lecture_id": log.linked_lecture_id if log.unanswered_status == "linked" else None,
                "added_to_report": log.added_to_report, "topic": topics.get(log.topic_id)}
        g["count"] += 1
    rows = list(groups.values())
    keep = {"open": (None,), "needs_content": ("needs_content",), "linked": ("linked",), "ignored": ("ignored",)}.get(view)
    if keep:
        rows = [r for r in rows if r["status"] in keep]
    titles = {i: t for i, t in db.execute(select(Lecture.id, Lecture.title_ar).where(Lecture.id.in_([r["linked_lecture_id"] for r in rows if r["linked_lecture_id"]])))}
    for r in rows:
        r["linked_lecture_title"] = titles.get(r["linked_lecture_id"])
    return rows


class UnansweredPatch(BaseModel):
    action: Literal["link", "needs_content", "report", "unreport", "ignore", "reopen"]
    lecture_id: int | None = None


@router.patch("/maajem/unanswered/{log_id}")
def unanswered_patch(log_id: int, body: UnansweredPatch, staff: Staff = Depends(need("maajem_edit")), db: Session = Depends(get_db)):
    log = db.get(MaajemQuestionLog, log_id)
    if not log or log.answered:
        raise HTTPException(404, {"code": "not_found"})
    if body.action == "link" and not (body.lecture_id and db.get(Lecture, body.lecture_id)):
        raise HTTPException(422, {"code": "lecture_required"})
    same = db.scalars(select(MaajemQuestionLog).where(MaajemQuestionLog.normalised_question == log.normalised_question,
                                                      MaajemQuestionLog.answered.is_(False))).all()
    for x in same:
        if body.action == "link":
            x.unanswered_status, x.linked_lecture_id = "linked", body.lecture_id
        elif body.action in ("needs_content", "ignore"):
            x.unanswered_status = "ignored" if body.action == "ignore" else "needs_content"
        elif body.action == "reopen":
            x.unanswered_status = None
        else:
            x.added_to_report = body.action == "report"
    audit(db, staff, f"maajem.unanswered.{body.action}", "maajem_question_log", log.id, {"rows": len(same), "lecture_id": body.lecture_id})
    db.commit()
    return {"ok": True, "rows": len(same)}


@router.get("/maajem/reports")
def reports(status: Literal["new", "in_review", "resolved", "all"] = "all", kind: Literal["report", "not_helpful", "all"] = "all",
            staff: Staff = Depends(need("maajem_view")), db: Session = Depends(get_db)):
    q = select(MaajemFeedback, MaajemMessage).join(MaajemMessage, MaajemFeedback.message_id == MaajemMessage.id) \
        .where(MaajemFeedback.kind.in_(("report", "not_helpful") if kind == "all" else (kind,))).order_by(MaajemFeedback.id.desc()).limit(500)
    if status != "all":
        q = q.where(MaajemFeedback.status == status)
    rows = db.execute(q).all()
    cits = citations_of(db, [m.id for _, m in rows])
    return [{"id": f.id, "reference": f.reference_number, "kind": f.kind, "reason": f.reason, "text": f.text, "status": f.status,
             "created_at": iso(f.created_at), "answer": m.text, "answer_lang": m.language, "response_type": m.response_type,
             "citations": cits.get(m.id, [])} for f, m in rows]


class ReportPatch(BaseModel):
    status: Literal["new", "in_review", "resolved"]


@router.patch("/maajem/reports/{report_id}")
def report_patch(report_id: int, body: ReportPatch, staff: Staff = Depends(need("maajem_edit")), db: Session = Depends(get_db)):
    f = db.get(MaajemFeedback, report_id)
    if not f:
        raise HTTPException(404, {"code": "not_found"})
    f.status = body.status
    audit(db, staff, "maajem.report", "maajem_feedback", f.id, {"status": body.status, "reference": f.reference_number})
    db.commit()
    return {"ok": True}


@router.get("/maajem/quality")
def quality(staff: Staff = Depends(need("maajem_view")), db: Session = Depends(get_db)):
    """Sample: the latest 50 lesson answers (grounded types), uncited ones flagged."""
    msgs = db.scalars(select(MaajemMessage).where(MaajemMessage.role == "assistant", MaajemMessage.response_type.in_(GROUNDED))
                      .order_by(MaajemMessage.id.desc()).limit(50)).all()
    cits = citations_of(db, [m.id for m in msgs])
    reviews = {r.message_id: r for r in db.scalars(select(MaajemQualityReview).where(MaajemQualityReview.message_id.in_([m.id for m in msgs])))}
    out = []
    for m in msgs:
        user = db.scalar(select(MaajemMessage).where(MaajemMessage.conversation_id == m.conversation_id, MaajemMessage.role == "user",
                                                     MaajemMessage.id < m.id).order_by(MaajemMessage.id.desc()).limit(1))
        r = reviews.get(m.id)
        out.append({"message_id": m.id, "question": user.text if user else None, "answer": m.text, "lang": m.language,
                    "created_at": iso(m.created_at), "citations": cits.get(m.id, []), "uncited": not cits.get(m.id),
                    "verdict": r.verdict if r else None, "notes": r.notes if r else None})
    return out


class QualityIn(BaseModel):
    verdict: Literal["citation_ok", "citation_wrong", "unsupported"]
    notes: str | None = Field(None, max_length=2000)


@router.post("/maajem/quality/{message_id}")
def quality_review(message_id: int, body: QualityIn, staff: Staff = Depends(need("maajem_edit")), db: Session = Depends(get_db)):
    m = db.get(MaajemMessage, message_id)
    if not m or m.role != "assistant":
        raise HTTPException(404, {"code": "not_found"})
    r = db.scalar(select(MaajemQualityReview).where(MaajemQualityReview.message_id == m.id))
    if not r:
        r = MaajemQualityReview(message_id=m.id)
        db.add(r)
    r.verdict, r.notes, r.reviewer_id = body.verdict, (body.notes or "").strip() or None, staff.id
    audit(db, staff, "maajem.quality", "maajem_message", m.id, {"verdict": body.verdict})
    db.commit()
    return {"ok": True}


@router.get("/maajem/scope")
def scope(staff: Staff = Depends(need("maajem_view")), db: Session = Depends(get_db)):
    counts = dict(db.execute(select(TranscriptSegment.lecture_id, func.count()).where(TranscriptSegment.status == PUB)
                             .group_by(TranscriptSegment.lecture_id)).all())
    off = {s.lecture_id for s in db.scalars(select(MaajemScopeSetting).where(MaajemScopeSetting.enabled_for_maajem.is_(False)))}
    return [{"lecture_id": x.id, "title": x.title_ar, "status": x.status, "enabled": x.id not in off, "segments": counts.get(x.id, 0),
             "is_example": x.is_example} for x in db.scalars(select(Lecture).where(Lecture.status != "archived").order_by(Lecture.title_ar))]


class ScopeIn(BaseModel):
    lecture_id: int
    enabled: bool


@router.put("/maajem/scope")
def put_scope(body: ScopeIn, staff: Staff = Depends(need("maajem_edit")), db: Session = Depends(get_db)):
    get_lecture(db, body.lecture_id)
    s = db.get(MaajemScopeSetting, body.lecture_id) or MaajemScopeSetting(lecture_id=body.lecture_id)
    s.enabled_for_maajem = body.enabled
    db.add(s)
    audit(db, staff, "maajem.scope", "lecture", body.lecture_id, {"enabled": body.enabled})
    db.commit()
    return {"ok": True}


@router.get("/maajem/settings")
def maajem_settings(staff: Staff = Depends(need("maajem_view"))):
    """Read-only (prompt §5.5 A-07): rate limit from the server, fixed templates, the Presidency's fatwa-referral slot."""
    return {"rate_limit_per_hour": limiter.limit(), "provider_configured": get_provider() is not None,
            "templates": {k: tx("ar", k) for k in ("hello", "refused", "out_of_scope", "not_found", "unavailable")},
            "referral": REFERRAL_AR, "referral_channel": None}


# ======================================================================= staff

class StaffIn(BaseModel):
    email: str = Field(max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    name: str = Field(min_length=1, max_length=255)
    role: Literal["editor", "translation_reviewer", "maajem_supervisor", "presidency_viewer", "admin"]


class StaffPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=255)
    role: Literal["editor", "translation_reviewer", "maajem_supervisor", "presidency_viewer", "admin"] | None = None
    status: Literal["active", "disabled"] | None = None
    reset_password: bool | None = None


def staff_out(u: StaffUser) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "role": u.role, "status": u.status, "last_active_at": iso(u.last_active_at)}


@router.get("/staff")
def staff_list(staff: Staff = Depends(need("staff")), db: Session = Depends(get_db)):
    return [staff_out(u) for u in db.scalars(select(StaffUser).order_by(StaffUser.name))]


def temp_password() -> str:
    return secrets.token_urlsafe(12)  # 16 chars; shown once to the admin, never stored in clear


@router.post("/staff", status_code=201)
def staff_create(body: StaffIn, staff: Staff = Depends(need("staff")), db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if db.scalar(select(StaffUser.id).where(StaffUser.email == email)):
        raise HTTPException(409, {"code": "email_taken"})
    pw = temp_password()
    u = StaffUser(email=email, name=body.name.strip(), role=body.role, status="active", password_hash=auth.hash_password(pw))
    db.add(u)
    db.flush()
    audit(db, staff, "staff.create", "staff_user", u.id, {"email": email, "role": body.role})
    db.commit()
    return {**staff_out(u), "temporary_password": pw}


@router.patch("/staff/{user_id}")
def staff_patch(user_id: int, body: StaffPatch, staff: Staff = Depends(need("staff")), db: Session = Depends(get_db)):
    u = db.get(StaffUser, user_id)
    if not u:
        raise HTTPException(404, {"code": "not_found"})
    if u.id == staff.id and (body.role not in (None, u.role) or body.status == "disabled"):
        raise HTTPException(409, {"code": "cannot_change_self"})
    data = body.model_dump(exclude_unset=True, exclude_none=True)
    pw = None
    if data.pop("reset_password", False):
        pw = temp_password()
        u.password_hash = auth.hash_password(pw)
    for k, v in data.items():
        setattr(u, k, v.strip() if isinstance(v, str) else v)
    if pw or "role" in data or data.get("status") == "disabled":
        auth.end_sessions(db, u.id)  # server-side revocation
    audit(db, staff, "staff.update", "staff_user", u.id, {**data, "password_reset": bool(pw)})
    db.commit()
    return {**staff_out(u), **({"temporary_password": pw} if pw else {})}


# ======================================================================= service health

SERVICES = ("media", "transcription", "translation", "dubbing", "maajem", "storage", "database")


def migration_version(db: Session) -> str | None:
    try:
        return db.scalar(text("SELECT version_num FROM alembic_version"))
    except Exception:
        db.rollback()
        return None


def run_checks(db: Session) -> list[dict]:
    """Real checks only. Services with no configured backend say so; nothing is hard-coded green."""
    out = []
    t0 = time.perf_counter()
    try:
        db.execute(text("SELECT 1"))
        out.append({"service": "database", "status": "up", "response_ms": int((time.perf_counter() - t0) * 1000),
                    "detail": {"backend": DATABASE_URL.split(":", 1)[0].split("+")[0], "migration": migration_version(db)}})
    except Exception:
        db.rollback()
        out.append({"service": "database", "status": "down", "response_ms": None, "detail": {}})
    provider = os.environ.get("MAAJEM_PROVIDER", "none").strip().lower()
    # configured only: pinging the model provider costs a request, so it is not done on every page view
    out.append({"service": "maajem", "status": "configured" if get_provider() else "not_configured", "response_ms": None,
                "detail": {"provider": provider if get_provider() else None}})
    storage = any(k.startswith("MEDIA_STORAGE_") and v for k, v in os.environ.items())
    out.append({"service": "media", "status": "configured" if storage else "not_configured", "response_ms": None,
                "detail": {"mode": "object_storage" if storage else "url_fields"}})
    for s in ("transcription", "translation", "dubbing"):
        out.append({"service": s, "status": "not_configured", "response_ms": None, "detail": {"mode": "manual"}})
    try:
        path = DATABASE_URL.split("///", 1)[1] if DATABASE_URL.startswith("sqlite") else "."
        du = shutil.disk_usage(os.path.dirname(os.path.abspath(path)) or ".")
        free = du.free / du.total
        out.append({"service": "storage", "status": "up" if free > 0.10 else "degraded" if free > 0.02 else "down", "response_ms": None,
                    "detail": {"free_percent": round(free * 100, 1), "free_gb": round(du.free / 1e9, 1)}})
    except OSError:
        out.append({"service": "storage", "status": "down", "response_ms": None, "detail": {}})
    return out


def record(db: Session, checks: list[dict]) -> None:
    """Keep at most one stored check per service per minute (history for the 30-day bar)."""
    cutoff = now() - timedelta(minutes=1)
    recent = {s for s in db.scalars(select(ServiceHealthCheck.service).where(ServiceHealthCheck.checked_at >= cutoff, ServiceHealthCheck.note.is_(None)))}
    for c in checks:
        if c["service"] not in recent:
            db.add(ServiceHealthCheck(service=c["service"], status=c["status"], response_ms=c["response_ms"]))
    db.commit()


def health_snapshot(db: Session) -> list[dict]:
    checks = run_checks(db)
    record(db, checks)
    t = iso(now())
    return [{**c, "checked_at": t} for c in checks]


@router.get("/health")
def health(staff: Staff = Depends(need("health_view")), db: Session = Depends(get_db)):
    checks = health_snapshot(db)
    since = now() - timedelta(days=30)
    rows = db.scalars(select(ServiceHealthCheck).where(ServiceHealthCheck.checked_at >= since).order_by(ServiceHealthCheck.checked_at)).all()
    worst = {"down": 3, "degraded": 2, "up": 1, "configured": 1, "not_configured": 0}
    days: dict[str, dict[str, str]] = {}
    notes: dict[str, list] = {}
    for r in rows:
        if r.note:
            notes.setdefault(r.service, []).append({"note": r.note, "at": iso(r.checked_at)})
            continue
        d = days.setdefault(r.service, {})
        k = r.checked_at.date().isoformat()
        if worst.get(r.status, 0) >= worst.get(d.get(k, "not_configured"), 0):
            d[k] = r.status
    return {"services": [{**c, "days": days.get(c["service"], {}), "notes": notes.get(c["service"], [])[-5:][::-1]} for c in checks],
            "checked_at": iso(now())}


class NoteIn(BaseModel):
    note: str = Field(min_length=1, max_length=2000)


@router.post("/health/{service}/note", status_code=201)
def health_note(service: Literal["media", "transcription", "translation", "dubbing", "maajem", "storage", "database"], body: NoteIn,
                staff: Staff = Depends(need("health_edit")), db: Session = Depends(get_db)):
    db.add(ServiceHealthCheck(service=service, status="note", note=body.note.strip()))
    audit(db, staff, "health.note", "service", service, {"note": body.note.strip()[:200]})
    db.commit()
    return {"ok": True}
