"""Presidency analytics «تقارير الرئاسة» (prompt §8, §9.3; design spec §7). All numbers are aggregated from real rows:
attendance_record (each row carries its `source`), view_event (caption/dub selections, plays), maajem_question_log and
lecture. Nothing is estimated or invented, and there is deliberately no «recommendations» field: analysts write notes.

Days are Saudi calendar days (UTC+3, no DST). Filters: place → lecture/attendance; topic → lectures, attendance, questions;
sheikh → lectures, attendance, events; lang → questions and language events (a lecture has no single language).
shortcut: rows are aggregated in Python after one query per source, fine for tens of thousands of rows; move to SQL GROUP BY beyond that.
"""
import csv
import io
import logging
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from functools import cached_property
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .auth import Staff, audit, need
from .db import get_db
from .admin_api import iso, question_of
from .maajem.policy import has_arabic
from .models import (
    AnalystNote, AttendanceRecord, Language, Lecture, LectureTopic, MaajemMessage, MaajemQuestionLog, Place, StaffUser, Topic, ViewEvent,
)

router = APIRouter(prefix="/api/admin/analytics")
log = logging.getLogger("tibyan.analytics")
KSA = timezone(timedelta(hours=3))
MAX_DAYS = 400
TOP_LECTURES, TOP_TOPICS, TOP_QUESTIONS = 10, 8, 10
SOURCE_AR = {"online": "مشاهدات عبر الإنترنت", "onsite": "عدّ الحضور في الموقع", "unknown": "غير محدد", "example": "مثال",
             "mixed": "مصادر متعددة", "platform": "منصة تبيان", "maajem_log": "سجل أسئلة معاجم", "events": "أحداث اختيار اللغة"}
PRESET_DAYS = {"7d": 7, "30d": 30, "quarter": 90}


def today() -> date:
    return datetime.now(KSA).date()


@dataclass(frozen=True)
class Flt:
    place: str | None = None
    topic: int | None = None
    sheikh: int | None = None
    lang: str | None = None


@dataclass(frozen=True)
class Win:
    start: date  # inclusive
    end: date  # inclusive

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    @property
    def a(self) -> datetime:
        return datetime.combine(self.start, time.min, KSA).astimezone(timezone.utc)

    @property
    def b(self) -> datetime:
        return datetime.combine(self.end + timedelta(days=1), time.min, KSA).astimezone(timezone.utc)

    def prior(self) -> "Win":
        return Win(self.start - timedelta(days=self.days), self.start - timedelta(days=1))


def resolve(period: str, start: date | None, end: date | None) -> Win:
    if period in PRESET_DAYS:
        e = today()
        return Win(e - timedelta(days=PRESET_DAYS[period] - 1), e)
    if not start or not end or start > end or (end - start).days >= MAX_DAYS:
        raise HTTPException(400, {"code": "bad_range", "message": "نطاق التاريخ غير صالح"})
    return Win(start, end)


class Q:
    """Query params shared by the dashboard, the report and the CSV export."""

    def __init__(self, period: Literal["7d", "30d", "quarter", "month", "custom"] = "30d", start: date | None = None, end: date | None = None,
                 compare: bool = False, place: Literal["makkah", "madinah", "remote"] | None = None, topic: int | None = None,
                 sheikh: int | None = None, lang: str | None = Query(None, max_length=16)):
        self.period, self.compare = period, compare
        self.win = resolve(period, start, end)
        self.flt = Flt(place, topic, sheikh, lang)


# ------------------------------------------------------------------ data access

class Data:
    """Rows for one window, fetched lazily and once."""

    def __init__(self, db: Session, w: Win, f: Flt):
        self.db, self.w, self.f = db, w, f

    @cached_property
    def lecture_ids(self):
        q = select(Lecture.id)
        if self.f.sheikh:
            q = q.where(Lecture.sheikh_id == self.f.sheikh)
        if self.f.place:
            q = q.where(Lecture.place_id.in_(select(Place.id).where(Place.mosque == self.f.place)))
        if self.f.topic:
            q = q.where(Lecture.id.in_(select(LectureTopic.lecture_id).where(LectureTopic.topic_id == self.f.topic)))
        return q

    @cached_property
    def lectures(self) -> list[Lecture]:
        return list(self.db.scalars(select(Lecture).where(Lecture.status == "published", Lecture.scheduled_at >= self.w.a,
                                                          Lecture.scheduled_at < self.w.b, Lecture.id.in_(self.lecture_ids))))

    @cached_property
    def attendance(self) -> list[AttendanceRecord]:
        return list(self.db.scalars(select(AttendanceRecord).where(
            AttendanceRecord.period_start >= self.w.a, AttendanceRecord.period_start < self.w.b, AttendanceRecord.lecture_id.in_(self.lecture_ids))))

    @cached_property
    def questions(self) -> list[tuple[MaajemQuestionLog, datetime, str | None]]:
        q = (select(MaajemQuestionLog, MaajemMessage.created_at, MaajemMessage.language).join(MaajemMessage, MaajemMessage.id == MaajemQuestionLog.message_id)
             .where(MaajemMessage.created_at >= self.w.a, MaajemMessage.created_at < self.w.b))
        if self.f.topic:
            q = q.where(MaajemQuestionLog.topic_id == self.f.topic)
        if self.f.lang:
            q = q.where(MaajemMessage.language == self.f.lang)
        return [tuple(r) for r in self.db.execute(q)]

    @cached_property
    def events(self) -> list[ViewEvent]:
        q = select(ViewEvent).where(ViewEvent.created_at >= self.w.a, ViewEvent.created_at < self.w.b, ViewEvent.lecture_id.in_(self.lecture_ids))
        return list(self.db.scalars(q))

    @cached_property
    def lang_events(self) -> list[ViewEvent]:
        return [e for e in self.events if e.event in ("caption_lang", "dub_lang") and e.language_code and (not self.f.lang or e.language_code == self.f.lang)]


def pct_rate(num: int, den: int) -> float | None:
    return round(num / den, 4) if den else None


def sources_of(rows) -> dict[str, int]:
    out: dict[str, int] = defaultdict(int)
    for r in rows:
        out[r.source or "unknown"] += r.value
    return dict(out)


def source_code(by: dict[str, int]) -> str:
    return next(iter(by)) if len(by) == 1 else ("mixed" if by else "unknown")


def latest(*vals):
    v = [x for x in vals if x]
    return iso(max(v)) if v else None


# ------------------------------------------------------------------ sections

def kpis(c: Data, p: Data | None) -> dict:
    def rate(d: Data):
        return pct_rate(sum(1 for q, _, _ in d.questions if q.answered), len(d.questions))

    att = sources_of(c.attendance)
    q_ex = any(q.is_example for q, _, _ in c.questions)
    langs = lambda d: len({e.language_code for e in d.lang_events})  # noqa: E731
    return {
        "lectures": {"value": len(c.lectures), "prior": len(p.lectures) if p else None, "source": "platform",
                     "fresh": latest(*(l.updated_at for l in c.lectures)), "example": any(l.is_example for l in c.lectures)},
        "attendance": {"value": sum(att.values()), "prior": sum(sources_of(p.attendance).values()) if p else None, "source": source_code(att),
                       "by_source": att, "fresh": latest(*(r.period_end for r in c.attendance)), "example": any(r.is_example for r in c.attendance)},
        "questions": {"value": len(c.questions), "prior": len(p.questions) if p else None, "source": "maajem_log",
                      "fresh": latest(*(t for _, t, _ in c.questions)), "example": q_ex},
        "languages": {"value": langs(c), "prior": langs(p) if p else None, "source": "events",
                      "fresh": latest(*(e.created_at for e in c.lang_events)), "example": any(e.is_example for e in c.lang_events)},
        "answer_rate": {"value": rate(c), "prior": rate(p) if p else None, "source": "maajem_log",
                        "answered": sum(1 for q, _, _ in c.questions if q.answered), "total": len(c.questions), "example": q_ex},
    }


def per_lecture(d: Data) -> dict[int, dict]:
    out: dict[int, dict] = {}
    for r in d.attendance:
        o = out.setdefault(r.lecture_id, {"value": 0, "sources": set(), "example": False})
        o["value"] += r.value
        o["sources"].add(r.source or "unknown")
        o["example"] |= r.is_example
    return out


def top_lectures(db: Session, c: Data, p: Data | None) -> list[dict]:
    cur, pri = per_lecture(c), per_lecture(p) if p else {}
    ids = sorted(cur, key=lambda i: (-cur[i]["value"], i))[:TOP_LECTURES]
    by_id = {l.id: l for l in db.scalars(select(Lecture).where(Lecture.id.in_(ids)))}
    return [{"id": i, "title": by_id[i].title_ar, "title_en": by_id[i].title_translations.get("en"),
             "sheikh": by_id[i].sheikh.name_ar if by_id[i].sheikh else None, "sheikh_en": (by_id[i].sheikh.name_translations or {}).get("en") if by_id[i].sheikh else None,
             "place": by_id[i].place.name if by_id[i].place else None, "date": iso(by_id[i].scheduled_at),
             "attendance": cur[i]["value"], "prior": pri[i]["value"] if p and i in pri else (0 if p else None),
             "sources": sorted(cur[i]["sources"]), "example": cur[i]["example"] or by_id[i].is_example} for i in ids]


def top_topics(db: Session, c: Data, p: Data | None) -> list[dict]:
    def by_topic(d: Data) -> dict[int, int]:
        lec = per_lecture(d)
        out: dict[int, int] = defaultdict(int)
        for lid, tid in db.execute(select(LectureTopic.lecture_id, LectureTopic.topic_id).where(LectureTopic.lecture_id.in_(lec))):
            out[tid] += lec[lid]["value"]
        return out

    cur, pri = by_topic(c), by_topic(p) if p else {}
    ids = sorted(cur, key=lambda i: (-cur[i], i))[:TOP_TOPICS]
    names = {t.id: t for t in db.scalars(select(Topic).where(Topic.id.in_(ids)))}
    return [{"id": i, "name": names[i].name_ar, "name_en": names[i].name_translations.get("en"), "attendance": cur[i],
             "prior": pri.get(i, 0) if p else None} for i in ids]


def groups(rows) -> dict[str, list]:
    g: dict[str, list] = defaultdict(list)
    for r in rows:
        g[r[0].normalised_question].append(r)
    return g


def ranked(db: Session, c: Data, p: Data | None, only_unanswered: bool, topics: dict[int, Topic]) -> list[dict]:
    keep = (lambda r: not r[0].answered and r[0].unanswered_status != "ignored") if only_unanswered else (lambda r: True)
    cur = groups(r for r in c.questions if keep(r))
    pri = {k: len(v) for k, v in groups(r for r in p.questions if keep(r)).items()} if p else {}
    out = []
    for key in sorted(cur, key=lambda k: (-len(cur[k]), k))[:TOP_QUESTIONS]:
        rows = cur[key]
        first = max(rows, key=lambda r: r[1])  # latest occurrence represents the group
        user = question_of(db, first[0])
        txt = user.text if user else key
        lecture = db.get(Lecture, first[0].linked_lecture_id) if first[0].linked_lecture_id else None
        out.append({"question": txt, "lang": "ar" if has_arabic(txt) else (user.language if user and user.language else "en"),
                    "count": len(rows), "prior": pri.get(key, 0) if p else None, "topic": topics[first[0].topic_id].name_ar if first[0].topic_id in topics else None,
                    "topic_en": topics[first[0].topic_id].name_translations.get("en") if first[0].topic_id in topics else None,
                    "status": first[0].unanswered_status if only_unanswered else None, "linked_lecture": lecture.title_ar if lecture else None,
                    "example": any(r[0].is_example for r in rows)})
    return out


def languages(db: Session, c: Data, p: Data | None) -> list[dict]:
    def count(d: Data):
        o: dict[str, dict[str, int]] = defaultdict(lambda: {"captions": 0, "dubbing": 0})
        for e in d.lang_events:
            o[e.language_code]["captions" if e.event == "caption_lang" else "dubbing"] += 1
        return o

    cur, pri = count(c), count(p) if p else {}
    names = {l.code: l for l in db.scalars(select(Language))}
    ex = {e.language_code for e in c.lang_events if e.is_example}
    codes = sorted(cur, key=lambda k: (-(cur[k]["captions"] + cur[k]["dubbing"]), k))
    return [{"code": k, "name": names[k].native_name if k in names else k, "name_en": names[k].english_name if k in names else k,
             **cur[k], "prior": (pri.get(k, {"captions": 0, "dubbing": 0}) if p else None), "example": k in ex} for k in codes]


def buckets(w: Win) -> tuple[int, int]:
    size = 1 if w.days <= 45 else 7
    return size, -(-w.days // size)


def trend(c: Data, p: Data | None) -> dict:
    size, n = buckets(c.w)

    def series(d: Data, rows, ts, val):
        out = [0] * n
        for r in rows:
            i = (ts(r).astimezone(KSA).date() - d.w.start).days // size
            if 0 <= i < n:
                out[i] += val(r)
        return out

    cur = series(c, c.attendance, lambda r: r.period_start, lambda r: r.value)
    pri = series(p, p.attendance, lambda r: r.period_start, lambda r: r.value) if p else None
    qa = series(c, [r for r in c.questions if r[0].answered], lambda r: r[1], lambda r: 1)
    qu = series(c, [r for r in c.questions if not r[0].answered], lambda r: r[1], lambda r: 1)
    days = [(c.w.start + timedelta(days=i * size)).isoformat() for i in range(n)]
    return {"bucket_days": size, "points": [{"date": days[i], "attendance": cur[i], "prior": pri[i] if pri else None,
                                             "answered": qa[i], "unanswered": qu[i]} for i in range(n)]}


def heatmap(c: Data) -> dict:
    """Plays by weekday (Sunday first) × 4-hour slot, Saudi time."""
    v = [[0] * 6 for _ in range(7)]
    for e in c.events:
        if e.event == "play":
            t = e.created_at.astimezone(KSA)
            v[(t.weekday() + 1) % 7][t.hour // 4] += 1
    return {"values": v, "source": "online", "example": any(e.is_example for e in c.events if e.event == "play")}


def note_key(w: Win) -> str:
    return f"{w.start.isoformat()}_{w.end.isoformat()}"


def build(db: Session, q: Q) -> dict:
    c = Data(db, q.win, q.flt)
    p = Data(db, q.win.prior(), q.flt) if q.compare else None
    topics = {t.id: t for t in db.scalars(select(Topic))}
    errors: list[str] = []

    def safe(name: str, fn):
        try:
            return fn()
        except Exception:  # one failing widget must not blank the screen (spec §7.7); the UI shows a per-widget error
            log.exception("analytics section %s failed", name)
            errors.append(name)
            return None

    out = {
        "range": {"period": q.period, "start": q.win.start.isoformat(), "end": q.win.end.isoformat(), "days": q.win.days, "compare": q.compare,
                  "prior_start": q.win.prior().start.isoformat() if p else None, "prior_end": q.win.prior().end.isoformat() if p else None},
        "filters": {"place": q.flt.place, "topic": q.flt.topic, "sheikh": q.flt.sheikh, "lang": q.flt.lang},
        "kpis": safe("kpis", lambda: kpis(c, p)),
        "top_lectures": safe("top_lectures", lambda: top_lectures(db, c, p)),
        "top_topics": safe("top_topics", lambda: top_topics(db, c, p)),
        "top_questions": safe("top_questions", lambda: ranked(db, c, p, False, topics)),
        "unanswered": safe("unanswered", lambda: ranked(db, c, p, True, topics)),
        "languages": safe("languages", lambda: languages(db, c, p)),
        "trend": safe("trend", lambda: trend(c, p)),
        "heatmap": safe("heatmap", lambda: heatmap(c)),
    }
    k = out["kpis"]
    out["errors"] = errors
    out["example"] = bool(k and any(v["example"] for v in k.values()))
    out["empty"] = bool(k) and not any(k[n]["value"] for n in ("lectures", "attendance", "questions", "languages"))
    # partial (spec §7.7): attendance exists but none of it is an on-site count
    out["partial"] = ["onsite_attendance"] if k and k["attendance"]["value"] and "onsite" not in k["attendance"]["by_source"] else []
    out["generated_at"] = iso(datetime.now(timezone.utc))
    return out


# ------------------------------------------------------------------ endpoints

@router.get("")
def dashboard(q: Q = Depends(), staff: Staff = Depends(need("analytics_view")), db: Session = Depends(get_db)):
    return build(db, q)


def note_out(db: Session, key: str) -> dict:
    n = db.scalar(select(AnalystNote).where(AnalystNote.period == key).order_by(AnalystNote.id.desc()).limit(1))
    author = db.get(StaffUser, n.author_id) if n and n.author_id else None
    return {"period": key, "text": n.text if n else "", "updated_at": iso(n.created_at) if n else None, "author": author.name if author else None}


@router.get("/report")
def report(q: Q = Depends(), staff: Staff = Depends(need("analytics_view")), db: Session = Depends(get_db)):
    """Everything the print layout shows. `recipient` stays null until the Presidency confirms the wording (Appendix C #7)."""
    return {**build(db, q), "notes": note_out(db, note_key(q.win)), "recipient": None}


@router.get("/notes")
def notes(start: date, end: date, staff: Staff = Depends(need("analytics_view")), db: Session = Depends(get_db)):
    return note_out(db, note_key(resolve("custom", start, end)))


class NoteIn(BaseModel):
    start: date
    end: date
    text: str = Field(max_length=8000)


@router.put("/notes")
def put_notes(body: NoteIn, staff: Staff = Depends(need("analytics_edit")), db: Session = Depends(get_db)):
    """One human-written note per report period; empty text removes it."""
    key = note_key(resolve("custom", body.start, body.end))
    text = body.text.strip()
    existing = db.scalars(select(AnalystNote).where(AnalystNote.period == key)).all()
    if not text:
        db.execute(delete(AnalystNote).where(AnalystNote.period == key))
    elif existing:
        existing[0].text, existing[0].author_id = text, staff.id
        existing[0].created_at = datetime.now(timezone.utc)
    else:
        db.add(AnalystNote(period=key, text=text, author_id=staff.id))
    audit(db, staff, "analytics.notes", "analyst_note", key, {"chars": len(text)})
    db.commit()
    return note_out(db, key)


SECTIONS = ("kpis", "lectures", "topics", "questions", "unanswered", "languages", "trend")
KPI_AR = {"lectures": "محاضرات منشورة", "attendance": "الحضور", "questions": "أسئلة معاجم", "languages": "اللغات المستخدمة", "answer_rate": "نسبة الأسئلة المُجابة"}


def csv_rows(section: str, d: dict) -> tuple[list[str], list[list]]:
    ex = lambda r: "مثال" if r.get("example") else ""  # noqa: E731
    src = lambda codes: "، ".join(SOURCE_AR[c] for c in codes)  # noqa: E731
    if section == "kpis":
        return (["المؤشر", "القيمة", "الفترة السابقة", "المصدر", "البيانات حتى", "مثال"],
                [[KPI_AR[n], v["value"], v["prior"] if v["prior"] is not None else "", SOURCE_AR[v["source"]], v.get("fresh") or "", ex(v)] for n, v in d["kpis"].items()])
    if section == "lectures":
        return (["#", "المحاضرة", "الشيخ", "المكان", "التاريخ", "الحضور", "الفترة السابقة", "المصدر", "مثال"],
                [[i + 1, r["title"], r["sheikh"] or "", r["place"] or "", r["date"] or "", r["attendance"], "" if r["prior"] is None else r["prior"], src(r["sources"]), ex(r)] for i, r in enumerate(d["top_lectures"])])
    if section == "topics":
        return ["#", "الموضوع", "الحضور", "الفترة السابقة"], [[i + 1, r["name"], r["attendance"], "" if r["prior"] is None else r["prior"]] for i, r in enumerate(d["top_topics"])]
    if section in ("questions", "unanswered"):
        rows = d["top_questions" if section == "questions" else "unanswered"]
        return (["#", "السؤال", "الموضوع", "العدد", "الفترة السابقة", "مثال"],
                [[i + 1, r["question"], r["topic"] or "", r["count"], "" if r["prior"] is None else r["prior"], ex(r)] for i, r in enumerate(rows)])
    if section == "languages":
        return ["اللغة", "الترجمة النصية", "الدبلجة", "مثال"], [[r["name"], r["captions"], r["dubbing"], ex(r)] for r in d["languages"]]
    return (["التاريخ", "الحضور", "الفترة السابقة", "أسئلة مُجابة", "أسئلة بلا إجابة"],
            [[r["date"], r["attendance"], "" if r["prior"] is None else r["prior"], r["answered"], r["unanswered"]] for r in d["trend"]["points"]])


def safe_cell(v):
    """Spreadsheet formula injection: question text is visitor-supplied."""
    return "'" + v if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


@router.get("/export.csv")
def export_csv(section: Literal["kpis", "lectures", "topics", "questions", "unanswered", "languages", "trend"] = "lectures", q: Q = Depends(),
               staff: Staff = Depends(need("analytics_view")), db: Session = Depends(get_db)):
    d = build(db, q)
    key = {"lectures": "top_lectures", "topics": "top_topics", "questions": "top_questions", "kpis": "kpis"}.get(section, section)
    if d[key] is None:
        raise HTTPException(500, {"code": "section_failed"})
    head, rows = csv_rows(section, d)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(head)
    w.writerows([[safe_cell(v) for v in r] for r in rows])
    name = f"tibyan-{section}-{q.win.start}_{q.win.end}.csv"
    return Response("﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'})
