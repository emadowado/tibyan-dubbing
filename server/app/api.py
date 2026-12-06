"""Public read API for visitors (prompt §9.2). Visitors only ever see published content and published languages.
معاجم (M6) and POST /api/events are not here yet."""
from datetime import datetime, timedelta, timezone
from typing import Literal

import hashlib

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .switches import enabled as switch_on
from .arabic import normalize_arabic
from .db import get_db
from .models import (
    Chapter, Clip, DubbingAudio, Language, LanguageTrack, Lecture, LectureTopic, Place, Quiz, ScheduleSlot, Sheikh, Topic,
    TranscriptSegment, Zubda,
)

router = APIRouter(prefix="/api")
UI_LANGS = ("ar", "en", "ur", "id", "tr", "fr")
PUB = "published"


# ---------- response models ----------

class SheikhRef(BaseModel):
    id: int
    name_ar: str
    name_translations: dict
    is_example: bool


class PlaceRef(BaseModel):
    id: int
    mosque: str
    name: str
    floor: str | None = None
    nearest_gate: str | None = None
    directions_text: str | None = None
    has_real_plan: bool
    is_example: bool


class TopicOut(BaseModel):
    id: int
    slug: str
    name_ar: str
    name_translations: dict


class LectureLang(BaseModel):
    code: str
    captions: bool
    dubbing: bool
    transcript: bool


class LectureSummary(BaseModel):
    id: int
    slug: str
    title_ar: str
    title_translations: dict
    sheikh: SheikhRef | None
    place: PlaceRef | None
    scheduled_at: datetime | None
    duration_seconds: int | None
    kind: str
    live: bool
    poster_url: str | None
    languages: list[str]
    topics: list[str]
    is_example: bool


class MediaOut(BaseModel):
    type: str
    source: str
    url: str | None
    youtube_id: str | None
    duration_seconds: int | None
    size_bytes: int | None


class DubbingOut(BaseModel):
    code: str
    url: str
    offset_ms: int


class ChapterOut(BaseModel):
    id: int
    start_ms: int
    title: str
    is_example: bool


class ClipOut(BaseModel):
    id: int
    lecture_id: int
    lecture_title_ar: str
    start_ms: int
    end_ms: int
    title: str
    is_example: bool


class LectureDetail(LectureSummary):
    description: str | None
    tags: list
    live_stream_url: str | None
    media: list[MediaOut]
    chapters: list[ChapterOut]
    language_tracks: list[LectureLang]
    dubbing: list[DubbingOut]
    zubda_published: bool
    quiz_published: bool
    clips: list[ClipOut]
    topic_refs: list[TopicOut]


class Page(BaseModel):
    items: list[LectureSummary]
    total: int
    page: int
    page_size: int


class SegmentOut(BaseModel):
    id: int
    start_ms: int
    end_ms: int
    speaker_label: str | None
    text: str
    contains_quran_flag: bool
    is_example: bool


class Transcript(BaseModel):
    lecture_id: int
    language: str
    segments: list[SegmentOut]


class ZubdaPointOut(BaseModel):
    order: int
    text: str
    start_ms: int


class ZubdaOut(BaseModel):
    lecture_id: int
    points: list[ZubdaPointOut]
    terms: list[str]
    reviewer: str | None
    is_example: bool


class QuizOptionOut(BaseModel):
    id: int
    text: str
    is_correct: bool


class QuizQuestionOut(BaseModel):
    id: int
    text: str
    source_start_ms: int
    options: list[QuizOptionOut]


class QuizOut(BaseModel):
    lecture_id: int
    questions: list[QuizQuestionOut]
    is_example: bool


class SlotOut(BaseModel):
    id: int
    starts_at: datetime
    ends_at: datetime
    lecture: LectureSummary


class Hero(BaseModel):
    kind: Literal["live", "next", "none"]
    lecture: LectureSummary | None = None
    slot: SlotOut | None = None


class SheikhOut(SheikhRef):
    role_line: str | None
    bio: str | None
    bio_source: str | None
    photo_url: str | None
    lecture_count: int


class SheikhDetail(SheikhOut):
    lectures: list[LectureSummary]
    topics: list[TopicOut]
    next_lessons: list[SlotOut]


class Home(BaseModel):
    hero: Hero
    upcoming: list[SlotOut]
    latest: list[LectureSummary]
    topics: list[TopicOut]
    clips: list[ClipOut]
    sheikhs: list[SheikhOut]


class SearchOut(BaseModel):
    lectures: list[LectureSummary]
    sheikhs: list[SheikhOut]
    topics: list[TopicOut]


class LanguageOut(BaseModel):
    code: str
    native_name: str
    english_name: str
    direction: str


class Languages(BaseModel):
    ui: list[LanguageOut]
    captions: list[LanguageOut]
    dubbing: list[LanguageOut]


# ---------- helpers ----------

def visible():
    """Published lecture whose sheikh (if any) is published."""
    return select(Lecture).outerjoin(Sheikh, Lecture.sheikh_id == Sheikh.id).where(
        Lecture.status == PUB, or_(Lecture.sheikh_id.is_(None), Sheikh.published.is_(True))
    )


def track_langs(lec: Lecture) -> list[LectureLang]:
    out = []
    for t in lec.tracks:
        cap = t.captions_status == PUB or t.translation_status == PUB
        dub = t.dubbing_status == PUB
        tr = t.arabic_transcript_status == PUB if t.language_code == "ar" else t.translation_status == PUB
        if cap or dub or tr:
            out.append(LectureLang(code=t.language_code, captions=cap, dubbing=dub, transcript=tr))
    return out


def summary(lec: Lecture) -> LectureSummary:
    poster = next((m.url for m in lec.media if m.type == "poster"), None)
    return LectureSummary(
        id=lec.id, slug=lec.slug, title_ar=lec.title_ar, title_translations=lec.title_translations,
        sheikh=SheikhRef.model_validate(lec.sheikh, from_attributes=True) if lec.sheikh else None,
        place=PlaceRef.model_validate(lec.place, from_attributes=True) if lec.place else None,
        scheduled_at=lec.scheduled_at, duration_seconds=lec.duration_seconds, kind=lec.kind,
        live=lec.kind == "live" and bool(lec.live_stream_url), poster_url=poster,
        languages=[x.code for x in track_langs(lec)], topics=[t.slug for t in lec.topics], is_example=lec.is_example,
    )


def clip_out(c: Clip) -> ClipOut:
    return ClipOut(id=c.id, lecture_id=c.lecture_id, lecture_title_ar=c.lecture.title_ar, start_ms=c.start_ms,
                   end_ms=c.end_ms, title=c.title, is_example=c.is_example)


def slot_out(s: ScheduleSlot) -> SlotOut:
    return SlotOut(id=s.id, starts_at=s.starts_at, ends_at=s.ends_at, lecture=summary(s.lecture))


def get_visible(db: Session, lecture_id: int) -> Lecture:
    lec = db.scalars(visible().where(Lecture.id == lecture_id)).unique().first()
    if not lec:
        raise HTTPException(404, "Lecture not found")
    return lec


def published_clips(db: Session, limit: int | None = None, lecture_id: int | None = None, clip_id: int | None = None):
    q = select(Clip).join(Lecture).where(Clip.published.is_(True), Lecture.status == PUB).order_by(Clip.created_at.desc())
    if lecture_id:
        q = q.where(Clip.lecture_id == lecture_id)
    if clip_id:
        q = q.where(Clip.id == clip_id)
    return db.scalars(q.limit(limit)).unique().all()


def slots(db: Session, start: datetime, end: datetime, sheikh_id: int | None = None, limit: int | None = None,
          place: str | None = None, lang: str | None = None):
    q = (select(ScheduleSlot).join(Lecture).outerjoin(Sheikh, Lecture.sheikh_id == Sheikh.id)
         .where(Lecture.status == PUB, or_(Lecture.sheikh_id.is_(None), Sheikh.published.is_(True)),
                ScheduleSlot.ends_at >= start, ScheduleSlot.starts_at < end)
         .order_by(ScheduleSlot.starts_at))
    if sheikh_id:
        q = q.where(Lecture.sheikh_id == sheikh_id)
    if place:
        q = q.where(Lecture.place_id.in_(select(Place.id).where(Place.mosque == place)))
    if lang:  # published tracks only (prompt §14.7)
        q = q.where(Lecture.id.in_(select(LanguageTrack.lecture_id).where(
            LanguageTrack.language_code == lang,
            or_(LanguageTrack.captions_status == PUB, LanguageTrack.translation_status == PUB, LanguageTrack.dubbing_status == PUB),
        )))
    return db.scalars(q.limit(limit)).unique().all()


def sheikh_out(db: Session, s: Sheikh) -> SheikhOut:
    n = db.scalar(select(func.count()).select_from(Lecture).where(Lecture.sheikh_id == s.id, Lecture.status == PUB))
    return SheikhOut(**SheikhRef.model_validate(s, from_attributes=True).model_dump(), role_line=s.role_line, bio=s.bio,
                     bio_source=s.bio_source, photo_url=s.photo_url, lecture_count=n or 0)


def published_sheikhs(db: Session):
    return db.scalars(select(Sheikh).where(Sheikh.published.is_(True)).order_by(Sheikh.id)).all()


def topics_all(db: Session):
    return [TopicOut.model_validate(t, from_attributes=True) for t in db.scalars(select(Topic).order_by(Topic.order))]


def now() -> datetime:
    return datetime.now(timezone.utc)


# ---------- endpoints ----------

@router.get("/home", response_model=Home)
def home(db: Session = Depends(get_db)):
    t = now()
    upcoming = slots(db, t, t + timedelta(days=30), limit=4)
    live = next((s for s in upcoming if s.starts_at <= t and s.lecture.kind == "live" and s.lecture.live_stream_url), None)
    if live:
        hero = Hero(kind="live", lecture=summary(live.lecture), slot=slot_out(live))
    elif nxt := next((s for s in upcoming if s.starts_at > t), None):
        hero = Hero(kind="next", lecture=summary(nxt.lecture), slot=slot_out(nxt))
    else:
        hero = Hero(kind="none")
    latest = db.scalars(visible().where(or_(Lecture.scheduled_at.is_(None), Lecture.scheduled_at <= t))
                        .order_by(Lecture.scheduled_at.desc()).limit(8)).unique().all()
    return Home(
        hero=hero, upcoming=[slot_out(s) for s in upcoming if s.starts_at > t and (not hero.slot or s.id != hero.slot.id)][:3],
        latest=[summary(x) for x in latest], topics=topics_all(db), clips=[clip_out(c) for c in published_clips(db, 8)],
        sheikhs=[sheikh_out(db, s) for s in published_sheikhs(db)[:8]],
    )


@router.get("/lectures", response_model=Page)
def lectures(
    q: str | None = None, topic: str | None = None, sheikh: int | None = None,
    place: Literal["makkah", "madinah", "remote"] | None = None, lang: str | None = None,
    type: Literal["live", "recorded", "clips"] | None = None, sort: Literal["newest", "oldest"] = "newest",
    page: int = Query(1, ge=1), page_size: int = Query(24, ge=1, le=100), db: Session = Depends(get_db),
):
    stmt = visible()
    if q and (nq := normalize_arabic(q)):
        stmt = stmt.where(Lecture.search_text.contains(nq))
    if topic:
        stmt = stmt.where(Lecture.id.in_(select(LectureTopic.lecture_id).join(Topic).where(Topic.slug == topic)))
    if sheikh:
        stmt = stmt.where(Lecture.sheikh_id == sheikh)
    if place:
        stmt = stmt.where(Lecture.place_id.in_(select(Place.id).where(Place.mosque == place)))
    if lang:
        stmt = stmt.where(Lecture.id.in_(select(LanguageTrack.lecture_id).where(
            LanguageTrack.language_code == lang,
            or_(LanguageTrack.captions_status == PUB, LanguageTrack.translation_status == PUB, LanguageTrack.dubbing_status == PUB),
        )))
    if type == "clips":
        stmt = stmt.where(Lecture.id.in_(select(Clip.lecture_id).where(Clip.published.is_(True))))
    elif type:
        stmt = stmt.where(Lecture.kind == type)
    total = db.scalar(select(func.count()).select_from(stmt.with_only_columns(Lecture.id).subquery())) or 0
    order = Lecture.scheduled_at.desc() if sort == "newest" else Lecture.scheduled_at.asc()
    rows = db.scalars(stmt.order_by(order, Lecture.id).offset((page - 1) * page_size).limit(page_size)).unique().all()
    return Page(items=[summary(x) for x in rows], total=total, page=page, page_size=page_size)


@router.get("/lectures/{lecture_id}", response_model=LectureDetail)
def lecture_detail(lecture_id: int, db: Session = Depends(get_db)):
    return detail_of(db, get_visible(db, lecture_id))


def detail_of(db: Session, lec: Lecture) -> LectureDetail:
    """Visitor view of one lecture; also the admin «معاينة كزائر» (which skips the published filter)."""
    zubda = published_zubda(db, lec)
    quiz = published_quiz(db, lec)
    chapters = db.scalars(select(Chapter).where(Chapter.lecture_id == lec.id).order_by(Chapter.order, Chapter.start_ms)).all()
    return LectureDetail(
        **summary(lec).model_dump(), description=lec.description, tags=lec.tags, live_stream_url=lec.live_stream_url,
        media=[MediaOut.model_validate(m, from_attributes=True) for m in lec.media if m.type != "poster"],
        chapters=[ChapterOut.model_validate(c, from_attributes=True) for c in chapters],
        language_tracks=track_langs(lec), dubbing=dubbing_out(db, lec), zubda_published=zubda is not None, quiz_published=quiz is not None,
        clips=[clip_out(c) for c in published_clips(db, lecture_id=lec.id)],
        topic_refs=[TopicOut.model_validate(t, from_attributes=True) for t in lec.topics],
    )


def dubbing_out(db: Session, lec: Lecture) -> list[DubbingOut]:
    """Dubbed audio visitors may hear: the audio row and its language track are both published (prompt §14.7)."""
    langs = {x.code for x in track_langs(lec) if x.dubbing}
    rows = db.scalars(select(DubbingAudio).where(DubbingAudio.lecture_id == lec.id, DubbingAudio.status == PUB)).all()
    return [DubbingOut(code=d.language_code, url=d.url, offset_ms=d.offset_ms) for d in rows if d.language_code in langs]


def published_segments(db: Session, lec: Lecture, lang: str):
    ok = any(x.code == lang and (x.transcript or x.captions) for x in track_langs(lec))
    if not ok:
        raise HTTPException(404, "Language not published for this lecture")
    return db.scalars(select(TranscriptSegment).where(
        TranscriptSegment.lecture_id == lec.id, TranscriptSegment.language_code == lang, TranscriptSegment.status == PUB,
    ).order_by(TranscriptSegment.start_ms)).all()


@router.get("/lectures/{lecture_id}/transcript", response_model=Transcript)
def transcript(lecture_id: int, lang: str = "ar", db: Session = Depends(get_db)):
    lec = get_visible(db, lecture_id)
    segs = published_segments(db, lec, lang)
    return Transcript(lecture_id=lec.id, language=lang, segments=[SegmentOut.model_validate(s, from_attributes=True) for s in segs])


def vtt_time(ms: int) -> str:
    h, rem = divmod(ms, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02}:{m:02}:{s:02}.{ms:03}"


@router.get("/lectures/{lecture_id}/captions/{lang}.vtt")
def captions(lecture_id: int, lang: str, db: Session = Depends(get_db)):
    lec = get_visible(db, lecture_id)
    segs = published_segments(db, lec, lang)
    body = "WEBVTT\n\n" + "\n".join(f"{vtt_time(s.start_ms)} --> {vtt_time(s.end_ms)}\n{s.text.strip()}\n" for s in segs)
    return Response(body, media_type="text/vtt; charset=utf-8")


ZUBDA_MIN, ZUBDA_MAX, QUIZ_MIN, QUIZ_MAX = 3, 7, 3, 5


def ts_ok(ms: int | None, lec: Lecture) -> bool:
    """A citation timestamp must lie inside the lecture (prompt §6.4: every point cites a timestamp)."""
    return ms is not None and ms >= 0 and (not lec.duration_seconds or ms <= lec.duration_seconds * 1000)


def zubda_points(z: Zubda, lec: Lecture) -> list:
    """Points with a valid timestamp, at most 7. Invalid ones are omitted, never shown uncited."""
    return [p for p in z.points if p.text.strip() and ts_ok(p.start_ms, lec)][:ZUBDA_MAX]


def published_zubda(db: Session, lec: Lecture) -> Zubda | None:
    """Published and still holding 3–7 valid points; otherwise visitors see «not published»."""
    z = db.scalar(select(Zubda).where(Zubda.lecture_id == lec.id, Zubda.status == PUB))
    return z if z and len(zubda_points(z, lec)) >= ZUBDA_MIN else None


def quiz_questions(qz: Quiz, lec: Lecture) -> list:
    """Questions with >=2 options, exactly one correct, and a valid source timestamp; at most 5."""
    return [q for q in qz.questions if len(q.options) >= 2 and sum(o.is_correct for o in q.options) == 1 and ts_ok(q.source_start_ms, lec)][:QUIZ_MAX]


def published_quiz(db: Session, lec: Lecture) -> Quiz | None:
    """Published quiz of a lecture whose «الزبدة» is published (quiz is tied to it, §6.5), with 3–5 valid questions."""
    if not switch_on(db, "short_quizzes"):  # «الاختبارات القصيرة» switched off in «لوحة الخدمات»
        return None
    qz = db.scalar(select(Quiz).where(Quiz.lecture_id == lec.id, Quiz.status == PUB))
    return qz if qz and published_zubda(db, lec) and len(quiz_questions(qz, lec)) >= QUIZ_MIN else None


def cached_json(request: Request, body: BaseModel) -> Response:
    """Published authored content: ETag + revalidating Cache-Control so the browser and the M9 service worker can reuse it."""
    raw = body.model_dump_json()
    etag = f'"{hashlib.sha1(raw.encode()).hexdigest()[:16]}"'
    headers = {"ETag": etag, "Cache-Control": "public, max-age=300, stale-while-revalidate=86400"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(raw, media_type="application/json", headers=headers)


@router.get("/lectures/{lecture_id}/zubda", response_model=ZubdaOut)
def zubda(lecture_id: int, request: Request, db: Session = Depends(get_db)):
    lec = get_visible(db, lecture_id)
    z = published_zubda(db, lec)
    if not z:
        raise HTTPException(404, "No published zubda")
    return cached_json(request, ZubdaOut(
        lecture_id=lec.id, is_example=z.is_example, terms=[str(t) for t in z.key_terms or []],
        reviewer=z.reviewer.name if z.reviewer else None,
        points=[ZubdaPointOut.model_validate(p, from_attributes=True) for p in zubda_points(z, lec)]))


@router.get("/lectures/{lecture_id}/quiz", response_model=QuizOut)
def quiz(lecture_id: int, request: Request, db: Session = Depends(get_db)):
    lec = get_visible(db, lecture_id)
    qz = published_quiz(db, lec)
    if not qz:
        raise HTTPException(404, "No published quiz")
    return cached_json(request, QuizOut.model_validate(
        {"lecture_id": lec.id, "is_example": qz.is_example, "questions": quiz_questions(qz, lec)}, from_attributes=True))


@router.get("/clips/{clip_id}", response_model=ClipOut)
def clip(clip_id: int, db: Session = Depends(get_db)):
    c = next(iter(published_clips(db, clip_id=clip_id)), None)
    if not c:
        raise HTTPException(404, "Clip not found")
    return clip_out(c)


def schedule_window(from_: datetime | None, to: datetime | None, default_days: int):
    start = from_ or now().replace(hour=0, minute=0, second=0, microsecond=0)
    end = to or start + timedelta(days=default_days)
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    if end - start > timedelta(days=62):
        raise HTTPException(400, "Range too long")
    return start, end


Mosque = Literal["makkah", "madinah", "remote"]


@router.get("/schedule", response_model=list[SlotOut])
def schedule(from_: datetime | None = Query(None, alias="from"), to: datetime | None = None, sheikh: int | None = None,
             place: Mosque | None = None, lang: str | None = None, db: Session = Depends(get_db)):
    start, end = schedule_window(from_, to, 7)
    return [slot_out(s) for s in slots(db, start, end, sheikh, place=place, lang=lang)]


def ics_text(s: str) -> str:
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def ics_response(items: list[ScheduleSlot], filename: str) -> Response:
    fmt = lambda d: d.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")  # noqa: E731
    events = ""
    for s in items:
        lec = s.lecture
        title = lec.title_ar + (" (مثال)" if lec.is_example and "مثال" not in lec.title_ar else "")
        events += (
            "BEGIN:VEVENT\r\n"
            f"UID:tibyan-slot-{s.id}@tibyan\r\nDTSTAMP:{fmt(now())}\r\nDTSTART:{fmt(s.starts_at)}\r\nDTEND:{fmt(s.ends_at)}\r\n"
            f"SUMMARY:{ics_text(title)}\r\n"
            + (f"LOCATION:{ics_text(lec.place.name)}\r\n" if lec.place else "")
            + (f"DESCRIPTION:{ics_text(lec.sheikh.name_ar)}\r\n" if lec.sheikh else "")
            + "END:VEVENT\r\n"
        )
    body = f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Tibyan//AR\r\nCALSCALE:GREGORIAN\r\n{events}END:VCALENDAR\r\n"
    return Response(body, media_type="text/calendar; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/schedule.ics")
def schedule_all_ics(from_: datetime | None = Query(None, alias="from"), to: datetime | None = None, sheikh: int | None = None,
                     place: Mosque | None = None, lang: str | None = None, db: Session = Depends(get_db)):
    """Whole timetable (same filters as /schedule); default window = from now, 60 days."""
    start, end = schedule_window(from_ or now(), to, 60)
    return ics_response(slots(db, start, end, sheikh, place=place, lang=lang), "tibyan-schedule.ics")


@router.get("/schedule/slot/{slot_id}.ics")
def schedule_slot_ics(slot_id: int, db: Session = Depends(get_db)):
    s = db.get(ScheduleSlot, slot_id)
    if not s or s.lecture.status != PUB or (s.lecture.sheikh and not s.lecture.sheikh.published):
        raise HTTPException(404, "No scheduled session")
    return ics_response([s], f"tibyan-session-{s.id}.ics")


@router.get("/schedule/{lecture_id}.ics")
def schedule_ics(lecture_id: int, db: Session = Depends(get_db)):
    lec = get_visible(db, lecture_id)
    up = list(db.scalars(select(ScheduleSlot).where(ScheduleSlot.lecture_id == lec.id).order_by(ScheduleSlot.starts_at)))
    if not up:
        raise HTTPException(404, "No scheduled session")
    return ics_response(up, f"tibyan-{lec.id}.ics")


@router.get("/sheikhs", response_model=list[SheikhOut])
def sheikhs(db: Session = Depends(get_db)):
    return [sheikh_out(db, s) for s in published_sheikhs(db)]


@router.get("/sheikhs/{sheikh_id}", response_model=SheikhDetail)
def sheikh(sheikh_id: int, db: Session = Depends(get_db)):
    s = db.scalar(select(Sheikh).where(Sheikh.id == sheikh_id, Sheikh.published.is_(True)))
    if not s:
        raise HTTPException(404, "Sheikh not found")
    lecs = db.scalars(visible().where(Lecture.sheikh_id == s.id).order_by(Lecture.scheduled_at.desc())).unique().all()
    topic_map = {t.id: t for lec in lecs for t in lec.topics}
    t = now()
    return SheikhDetail(
        **sheikh_out(db, s).model_dump(), lectures=[summary(x) for x in lecs],
        topics=[TopicOut.model_validate(x, from_attributes=True) for x in sorted(topic_map.values(), key=lambda x: x.order)],
        next_lessons=[slot_out(x) for x in slots(db, t, t + timedelta(days=30), sheikh_id=s.id, limit=5)],
    )


@router.get("/search", response_model=SearchOut)
def search(q: str = Query(..., min_length=1, max_length=200), db: Session = Depends(get_db)):
    nq = normalize_arabic(q)
    if not nq:
        return SearchOut(lectures=[], sheikhs=[], topics=[])
    lecs = db.scalars(visible().where(Lecture.search_text.contains(nq)).order_by(Lecture.scheduled_at.desc()).limit(8)).unique().all()
    match = lambda *names: any(nq in normalize_arabic(n) for n in names if n)  # noqa: E731
    shs = [s for s in published_sheikhs(db) if match(s.name_ar, *s.name_translations.values())][:5]
    tps = [t for t in topics_all(db) if match(t.name_ar, t.slug, *t.name_translations.values())][:8]
    return SearchOut(lectures=[summary(x) for x in lecs], sheikhs=[sheikh_out(db, s) for s in shs], topics=tps)


@router.get("/languages", response_model=Languages)
def languages(db: Session = Depends(get_db)):
    langs = {x.code: x for x in db.scalars(select(Language).where(Language.enabled.is_(True)).order_by(Language.order))}
    out = lambda codes: [LanguageOut.model_validate(langs[c], from_attributes=True) for c in langs if c in codes]  # noqa: E731
    pub = db.execute(select(LanguageTrack.language_code, LanguageTrack.captions_status, LanguageTrack.translation_status,
                            LanguageTrack.dubbing_status).join(Lecture).where(Lecture.status == PUB)).all()
    caps = {r[0] for r in pub if PUB in (r[1], r[2])}
    dubs = {r[0] for r in pub if r[3] == PUB}
    return Languages(ui=out(UI_LANGS), captions=out(caps), dubbing=out(dubs))
