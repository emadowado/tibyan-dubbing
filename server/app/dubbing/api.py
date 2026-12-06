"""Public dubbing API and the staff aggregates mounted under /api/admin/dubbing.

Write endpoints for staff use the existing session cookie and CSRF check.
"""
from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from collections import deque
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import auth
from ..auth import Staff, audit
from ..db import get_db
from ..models import DubEvent, DubJob, DubQuestion, DubRendition, DubSegment, DubSource, now
from . import catalog, media, pipeline, providers, quran, stats
from .media import MediaError
from .ssrf import UnsafeURL

router = APIRouter()
admin = APIRouter(prefix="/api/admin/dubbing")

ANON = "tibyan_anon"
_EMAIL = re.compile(r"[\w.+\-]+@[\w\-]+\.[\w.\-]+")

MESSAGES = {
    "bad_url": ("الرابط غير صالح.", "This link is not valid."),
    "blocked_url": ("لا يمكن فتح هذا العنوان.", "This address is not allowed."),
    "youtube_blocked": ("يوتيوب رفض الطلب من الخادم. ارفع الملف، أو الصق رابط ملف مباشر، أو الصق النص العربي.", "YouTube blocked this server. Upload the file, paste a direct media link, or paste the Arabic text."),
    "video_unavailable": ("هذا الفيديو خاص أو غير متاح.", "This video is private or unavailable."),
    "too_long": ("المدة أطول من الحد المسموح.", "This is longer than the allowed limit."),
    "no_speech": ("لم يُرصد كلام في هذا المقطع.", "No speech was detected."),
    "stt_unavailable": ("التعرف على الكلام يحتاج مفتاح المزود، أو ترجمة مضمّنة في الرابط. يمكنك لصق النص العربي.", "Speech-to-text needs a provider key, or captions on the link. You can paste the Arabic text."),
    "stt_quota": ("استُهلك حد التعرف على الكلام اليوم.", "Today's speech-to-text budget is used up."),
    "stt_failed": ("تعذّر تفريغ الصوت.", "Speech-to-text failed."),
    "translation_failed": ("تعذّرت الترجمة.", "Translation failed."),
    "translation_quota": ("استُهلك حد الترجمة.", "The translation quota is used up."),
    "tts_failed": ("تعذّر توليد الصوت في الخادم. يمكن لهذا الجهاز قراءته.", "The server voice failed. This device can read it."),
    "resolve_failed": ("تعذّر فتح الرابط.", "The link could not be opened."),
    "timeout": ("انتهت مهلة فتح الرابط.", "Opening the link timed out."),
    "tool_missing": ("أداة المعالجة غير مثبّتة على الخادم.", "A processing tool is missing on the server."),
    "decode_failed": ("تعذّر قراءة الصوت.", "The audio could not be read."),
    "playlist": ("ضع رابط مقطع واحد، لا قائمة تشغيل.", "Paste one video, not a playlist."),
    "upload_too_large": ("الملف أكبر من الحد المسموح.", "The file is larger than the limit."),
    "upload_type": ("نوع الملف غير مدعوم.", "This file type is not supported."),
    "internal": ("حدث خطأ أثناء المعالجة.", "Processing failed."),
    "personal": ("احذف البريد وأي بيانات شخصية من السؤال.", "Remove the email and any personal details from the question."),
    "empty": ("اكتب السؤال أولاً.", "Write the question first."),
}


def err(code: str, status: int = 400) -> HTTPException:
    ar, en = MESSAGES.get(code, MESSAGES["internal"])
    return HTTPException(status, {"code": code, "message_ar": ar, "message_en": en})


class _Limiter:
    def __init__(self):
        self.hits: dict[str, deque] = {}
        self.lock = threading.Lock()

    def check(self, key: str) -> int:
        try:
            limit = int((os_limit()))
        except ValueError:
            limit = 8
        now_s = time.time()
        with self.lock:
            q = self.hits.setdefault(key, deque())
            while q and q[0] <= now_s - 60:
                q.popleft()
            if len(q) >= limit:
                return max(1, int(q[0] + 60 - now_s))
            q.append(now_s)
            return 0


def os_limit() -> str:
    import os
    return os.environ.get("RATE_LIMIT_PER_MIN") or "8"


limiter = _Limiter()


def _client(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return fwd.split(",")[-1].strip() if fwd else (request.client.host if request.client else "unknown")


def _anon(request: Request, response: Response) -> tuple[str, bool]:
    sid = request.cookies.get(ANON) or ""
    if re.fullmatch(r"[A-Za-z0-9_\-]{16,80}", sid):
        return sid, False
    sid = secrets.token_urlsafe(18)
    response.set_cookie(ANON, sid, max_age=86400 * 400, httponly=True, samesite="lax", secure=auth.is_production(), path="/")
    return sid, True


def _log_session(db: Session, sid: str, fresh: bool) -> None:
    if fresh:
        db.add(DubEvent(type="session_start", session_id=sid))


class JobIn(BaseModel):
    url: str | None = None
    text: str | None = Field(None, max_length=8000)
    lang: str
    mock: bool = False


class EventIn(BaseModel):
    source_id: int
    lang: str | None = None
    type: str
    position_s: float | None = None
    duration_s: float | None = None
    watch_s: float | None = None
    mode: str | None = None


class QuestionIn(BaseModel):
    text: str = Field(min_length=3, max_length=1000)
    lang: str = "ar"
    source_id: int | None = None


class AnswerIn(BaseModel):
    answer: str = Field(min_length=1, max_length=4000)
    citation: str | None = Field(None, max_length=500)


class TopicIn(BaseModel):
    topic: str = Field(min_length=1, max_length=200)


def _public_job(db: Session, job: DubJob, src: DubSource) -> dict:
    segments = list(db.scalars(select(DubSegment).where(DubSegment.source_id == src.id).order_by(DubSegment.idx)))
    renditions = {r.segment_id: r for r in db.scalars(select(DubRendition).where(DubRendition.job_id == job.id))}
    cues = []
    for seg in segments:
        rend = renditions.get(seg.id)
        if not rend and job.status == "running":
            continue
        audio = f"/api/dub/audio/{rend.id}" if rend and rend.audio_rel else None
        cues.append({
            "id": seg.id,
            "start": seg.start_ms / 1000,
            "end": seg.end_ms / 1000,
            "ar": seg.ar_text,
            "heard": seg.heard_text,
            "text": rend.text if rend else "",
            "kind": seg.kind,
            "origin": seg.origin,
            "quran": None if seg.kind != "quran" else {
                "ref": seg.quran_ref, "surah": seg.quran_surah, "verified": seg.quran_verified,
                "uthmani": seg.ar_text if seg.quran_verified else None,
                "credit": seg.translation_credit if seg.quran_verified else None,
            },
            "mt": bool(rend and rend.mt),
            "lower_confidence": bool(rend and rend.lower_confidence) or job.lower_confidence,
            "audio_url": audio,
            "duck": seg.duck,
            "tts": rend.tts if rend else "none",
        })
    meta = catalog.meta(job.lang) or {"rtl": False}
    code = job.error_code
    message = None
    if code:
        ar, en = MESSAGES.get(code, MESSAGES["internal"])
        message = {"code": code, "message_ar": ar, "message_en": en}
    delay = None
    if src.mode == "live" and job.t_first_subtitle_ms:
        delay = round(job.t_first_subtitle_ms / 1000, 1)
    return {
        "id": job.id,
        "source_id": src.id,
        "status": job.status,
        "progress": job.progress,
        "lang": job.lang,
        "rtl": bool(meta.get("rtl")),
        "mode": src.mode,
        "kind": src.kind,
        "title": src.title,
        "duration_s": src.duration_s,
        "youtube_id": src.youtube_id,
        "media_url": src.url if src.kind in ("direct", "hls") else None,
        "mock": job.mock or src.mock,
        "lower_confidence": job.lower_confidence,
        "providers": {"stt": job.stt_provider, "mt": job.mt_provider, "tts": job.tts_provider, "voice": job.voice_id},
        "t_first_subtitle_ms": job.t_first_subtitle_ms,
        "t_first_audio_ms": job.t_first_audio_ms,
        "delay_s": delay,
        "error": message,
        "cues": cues,
        "labels": {
            "mt_ar": "ترجمة آلية بالذكاء الاصطناعي — قد تحتوي على أخطاء",
            "mt_en": "AI machine translation — may contain errors",
            "voice_ar": "صوت اصطناعي",
            "voice_en": "synthetic voice",
        },
    }


def _find_job(db: Session, source_key: str, lang: str) -> DubJob | None:
    src = db.scalar(select(DubSource).where(DubSource.source_key == source_key))
    if not src:
        return None
    return db.scalar(select(DubJob).where(DubJob.source_id == src.id, DubJob.lang == lang, DubJob.status.in_(("ready", "running", "queued"))).order_by(DubJob.id.desc()))


@router.get("/api/dub/languages")
def languages():
    return {"languages": catalog.languages()}


@router.post("/api/dub/jobs")
def create_job(body: JobIn, request: Request, response: Response, db: Session = Depends(get_db)):
    retry = limiter.check(_client(request))
    if retry:
        return Response(status_code=429, headers={"Retry-After": str(retry)})
    if not catalog.known(body.lang):
        raise err("bad_url")
    sid, fresh = _anon(request, response)
    _log_session(db, sid, fresh)
    if body.text and body.text.strip():
        text = body.text.strip()
        key = hashlib.sha256(b"text:" + text.encode()).hexdigest()
        cached = _find_job(db, key, body.lang)
        if cached and cached.status == "ready":
            src = db.get(DubSource, cached.source_id)
            db.commit()
            return _public_job(db, cached, src)
        src = db.scalar(select(DubSource).where(DubSource.source_key == key))
        if not src:
            path = media.cache_dir() / "text" / f"{key}.txt"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
            src = DubSource(source_key=key, kind="text", mode="text", title=text[:80], media_path=str(path), resolver="text")
            db.add(src)
            db.flush()
        job = DubJob(source_id=src.id, lang=body.lang, allow_mock=body.mock, status="queued")
        db.add(job)
        db.commit()
        if pipeline.sync_mode():
            pipeline.run_job(db, job.id)
        else:
            pipeline.schedule(job.id)
        db.refresh(job)
        return _public_job(db, job, src)
    if not body.url:
        raise err("bad_url")
    try:
        kind = media.classify_url(body.url)
    except UnsafeURL as exc:
        raise err(exc.code) from None
    key = media.source_key_for_url(body.url)
    cached = _find_job(db, key, body.lang)
    if cached and cached.status == "ready":
        src = db.get(DubSource, cached.source_id)
        db.add(DubEvent(type="lecture_view", session_id=sid, source_id=src.id, lang=body.lang, mode=src.mode))
        db.commit()
        return _public_job(db, cached, src)
    src = db.scalar(select(DubSource).where(DubSource.source_key == key))
    if not src:
        src = DubSource(
            source_key=key, kind=kind, mode="live" if "/live/" in body.url else "vod",
            url=body.url.strip(), title=body.url.strip()[:180], youtube_id=media.youtube_id(body.url), resolver=None,
        )
        db.add(src)
        db.flush()
    job = DubJob(source_id=src.id, lang=body.lang, allow_mock=body.mock, status="queued")
    db.add(job)
    db.add(DubEvent(type="dub_job", source_id=src.id, lang=body.lang, mode=src.mode, status="started"))
    db.add(DubEvent(type="lecture_view", session_id=sid, source_id=src.id, lang=body.lang, mode=src.mode))
    db.commit()
    if pipeline.sync_mode():
        pipeline.run_job(db, job.id)
    else:
        pipeline.schedule(job.id)
    db.refresh(job)
    db.refresh(src)
    return _public_job(db, job, src)


@router.post("/api/dub/uploads")
async def upload(request: Request, response: Response, lang: str = Form(...), mock: bool = Form(False), file: UploadFile = File(...), db: Session = Depends(get_db)):
    retry = limiter.check(_client(request))
    if retry:
        return Response(status_code=429, headers={"Retry-After": str(retry)})
    if not catalog.known(lang):
        raise err("bad_url")
    name = (file.filename or "audio").lower()
    if not name.endswith((".mp3", ".m4a", ".wav", ".mp4", ".webm", ".ogg")):
        raise err("upload_type")
    dest_dir = media.cache_dir() / "uploads"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{secrets.token_hex(8)}{Path(name).suffix}"
    size = 0
    limit = media.max_upload_bytes()
    with dest.open("wb") as fh:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > limit:
                dest.unlink(missing_ok=True)
                raise err("upload_too_large")
            fh.write(chunk)
    digest = hashlib.sha256(dest.read_bytes()).hexdigest()
    sid, fresh = _anon(request, response)
    _log_session(db, sid, fresh)
    src = db.scalar(select(DubSource).where(DubSource.source_key == digest))
    if not src:
        duration = media.probe_duration(dest)
        if duration and duration > media.max_vod_s():
            dest.unlink(missing_ok=True)
            raise err("too_long")
        src = DubSource(source_key=digest, kind="upload", mode="vod", title=Path(name).name, media_path=str(dest), duration_s=duration or None, resolver="upload")
        db.add(src)
        db.flush()
    cached = _find_job(db, digest, lang)
    if cached and cached.status == "ready":
        db.commit()
        return _public_job(db, cached, src)
    job = DubJob(source_id=src.id, lang=lang, allow_mock=mock, status="queued")
    db.add(job)
    db.add(DubEvent(type="dub_job", source_id=src.id, lang=lang, mode="vod", status="started"))
    db.commit()
    if pipeline.sync_mode():
        pipeline.run_job(db, job.id)
    else:
        pipeline.schedule(job.id)
    db.refresh(job)
    return _public_job(db, job, src)


@router.get("/api/dub/jobs/{job_id}")
def get_job(job_id: int, db: Session = Depends(get_db)):
    job = db.get(DubJob, job_id)
    if not job:
        raise HTTPException(404, {"code": "not_found"})
    src = db.get(DubSource, job.source_id)
    return _public_job(db, job, src)


@router.get("/api/dub/jobs/{job_id}/subtitles.vtt")
def subtitles(job_id: int, db: Session = Depends(get_db)):
    job = db.get(DubJob, job_id)
    if not job:
        raise HTTPException(404, {"code": "not_found"})
    payload = _public_job(db, job, db.get(DubSource, job.source_id))
    lines = ["WEBVTT", ""]
    for cue in payload["cues"]:
        if not (cue["text"] or cue["ar"]):
            continue
        lines.append(f"{_vtt(cue['start'])} --> {_vtt(cue['end'])}")
        lines.append(cue["text"] or cue["ar"])
        lines.append("")
    return Response("\n".join(lines), media_type="text/vtt; charset=utf-8")


def _vtt(seconds: float) -> str:
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


@router.get("/api/dub/audio/{rendition_id}")
def audio(rendition_id: int, db: Session = Depends(get_db)):
    rend = db.get(DubRendition, rendition_id)
    if not rend or not rend.audio_rel:
        raise HTTPException(404, {"code": "not_found"})
    root = media.cache_dir().resolve()
    path = (root / rend.audio_rel).resolve()
    if root not in path.parents or not path.is_file():
        raise HTTPException(404, {"code": "not_found"})
    return FileResponse(path)


@router.post("/api/dub/events", status_code=204)
def post_event(body: EventIn, request: Request, response: Response, db: Session = Depends(get_db)):
    if body.type not in ("lecture_view", "watch_progress"):
        raise err("bad_url")
    sid, fresh = _anon(request, response)
    _log_session(db, sid, fresh)
    watch = min(40.0, max(0.0, body.watch_s or 0))
    db.add(DubEvent(
        type=body.type, session_id=sid, source_id=body.source_id, lang=body.lang, mode=body.mode,
        position_s=body.position_s, duration_s=body.duration_s, watch_s=watch,
    ))
    db.commit()
    return Response(status_code=204)


@router.post("/api/dub/questions")
def ask(body: QuestionIn, db: Session = Depends(get_db)):
    text = body.text.strip()
    if _EMAIL.search(text):
        raise err("personal")
    if not text:
        raise err("empty")
    row = DubQuestion(source_id=body.source_id, lang=body.lang[:16], text=text, normalised=stats.norm_question(text), status="unanswered")
    db.add(row)
    db.flush()
    db.add(DubEvent(type="question_asked", source_id=body.source_id, lang=body.lang))
    db.commit()
    return {"id": row.id, "received": True}


def health_body(db: Session | None = None) -> dict:
    body = {"status": "ok", "providers": providers.health_providers()}
    if db is not None:
        body["stt_budget"] = pipeline.stt_remaining(db)
        body["quran_verses"] = len(quran.load())
    return body


def need_any(*caps: str):
    def dep(staff: Staff = Depends(auth.current_staff)) -> Staff:
        if not any(staff.can(c) for c in caps):
            raise auth.forbidden()
        return staff
    return dep


@admin.get("")
def dashboard(period: str = "7d", start: str | None = None, end: str | None = None, lang: str | None = None, demo: int = 0,
              staff: Staff = Depends(auth.need("analytics_view")), db: Session = Depends(get_db)):
    return stats.report(db, period, start, end, lang or None, bool(demo))


@admin.get("/export.csv")
def export_csv(kind: str = "lectures", period: str = "7d", start: str | None = None, end: str | None = None, lang: str | None = None, demo: int = 0,
               staff: Staff = Depends(auth.need("analytics_view")), db: Session = Depends(get_db)):
    data = stats.report(db, period, start, end, lang or None, bool(demo))
    body = stats.to_csv(kind if kind in ("lectures", "questions", "errors") else "lectures", data)
    return Response(body, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{kind}.csv"'})


@admin.get("/questions")
def questions(status: str = "unanswered", staff: Staff = Depends(auth.need("maajem_view")), db: Session = Depends(get_db)):
    q = select(DubQuestion).order_by(DubQuestion.id.desc())
    if status in ("unanswered", "answered"):
        q = q.where(DubQuestion.status == status)
    rows = []
    for row in db.scalars(q.limit(200)):
        src = db.get(DubSource, row.source_id) if row.source_id else None
        rows.append({
            "id": row.id, "text": row.text, "lang": row.lang, "status": row.status, "example": row.is_example,
            "source_id": row.source_id, "source_title": src.title if src else None,
            "answer": row.answer_text, "citation": row.citation, "answered_by": row.answered_by,
            "answered_role": row.answered_role, "created_at": row.created_at.isoformat() if row.created_at else None,
        })
    return {"rows": rows}


@admin.post("/questions/{qid}/answer")
def answer(qid: int, body: AnswerIn, staff: Staff = Depends(need_any("maajem_edit", "analytics_edit")), db: Session = Depends(get_db)):
    row = db.get(DubQuestion, qid)
    if not row:
        raise HTTPException(404, {"code": "not_found"})
    row.answer_text = body.answer.strip()
    row.citation = (body.citation or "").strip() or None
    row.status = "answered"
    row.answered_by = staff.user.name
    row.answered_role = "موظف الرئاسة"
    row.answered_at = now()
    audit(db, staff, "dub.question.answer", "dub_question", row.id, {"citation": bool(row.citation)})
    db.commit()
    return {"id": row.id, "status": row.status}


@admin.patch("/sources/{source_id}")
def set_topic(source_id: int, body: TopicIn, staff: Staff = Depends(need_any("analytics_edit", "content_edit")), db: Session = Depends(get_db)):
    src = db.get(DubSource, source_id)
    if not src:
        raise HTTPException(404, {"code": "not_found"})
    src.topic = body.topic.strip()
    audit(db, staff, "dub.source.topic", "dub_source", src.id, {"topic": src.topic})
    db.commit()
    return {"id": src.id, "topic": src.topic}
