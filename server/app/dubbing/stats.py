"""Presidency aggregates for dubbing usage. Every number is counted from dub_event / dub_question.

Empty input returns empty lists, not a zero dressed up as a rate. Example rows are included
only when DEMO_DATA_ENABLED is on and the request asks for them.
"""
from __future__ import annotations

import csv
import io
import os
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import DubEvent, DubQuestion, DubSource, now

RIYADH = ZoneInfo("Asia/Riyadh")


def demo_enabled() -> bool:
    return (os.environ.get("DEMO_DATA_ENABLED") or "").strip().lower() in ("1", "true", "yes")


def norm_question(text: str) -> str:
    text = re.sub(r"\s+", " ", (text or "").strip().casefold())
    return text.strip("؟?!.،,;: ")


def window(period: str, start: str | None, end: str | None) -> tuple[datetime, datetime]:
    today = datetime.now(RIYADH).replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "today":
        a, b = today, today + timedelta(days=1)
    elif period == "7d":
        a, b = today - timedelta(days=6), today + timedelta(days=1)
    elif period == "30d":
        a, b = today - timedelta(days=29), today + timedelta(days=1)
    elif period == "custom" and start and end:
        a = datetime.fromisoformat(start).replace(tzinfo=RIYADH)
        b = datetime.fromisoformat(end).replace(tzinfo=RIYADH) + timedelta(days=1)
    else:
        a, b = today - timedelta(days=6), today + timedelta(days=1)
    return a.astimezone(timezone.utc), b.astimezone(timezone.utc)


def _events(db: Session, a: datetime, b: datetime, lang: str | None, demo: bool) -> list[DubEvent]:
    q = select(DubEvent).where(DubEvent.created_at >= a, DubEvent.created_at < b)
    if not demo:
        q = q.where(DubEvent.is_example == False)  # noqa: E712
    if lang:
        q = q.where(DubEvent.lang == lang)
    return list(db.scalars(q))


def _questions(db: Session, a: datetime, b: datetime, lang: str | None, demo: bool) -> list[DubQuestion]:
    q = select(DubQuestion).where(DubQuestion.created_at >= a, DubQuestion.created_at < b)
    if not demo:
        q = q.where(DubQuestion.is_example == False)  # noqa: E712
    if lang:
        q = q.where(DubQuestion.lang == lang)
    return list(db.scalars(q))


def report(db: Session, period: str, start: str | None, end: str | None, lang: str | None, demo: bool) -> dict:
    demo = bool(demo and demo_enabled())
    a, b = window(period, start, end)
    events = _events(db, a, b, lang, demo)
    questions = _questions(db, a, b, lang, demo)
    sources = {s.id: s for s in db.scalars(select(DubSource))}
    lectures: dict[int, dict] = {}
    langs: dict[str, dict] = {}
    days: dict[str, set] = {}
    errors: dict[str, int] = {}
    jobs = {"started": 0, "succeeded": 0, "failed": 0}
    health: dict[str, dict] = {}
    sessions: set[str] = set()
    by_session_source: dict[tuple, dict] = {}
    for ev in events:
        if ev.session_id:
            sessions.add(ev.session_id)
            day = ev.created_at.astimezone(RIYADH).date().isoformat()
            days.setdefault(day, set()).add(ev.session_id)
        if ev.type == "dub_job":
            jobs["started"] += 1
            if ev.status == "succeeded":
                jobs["succeeded"] += 1
            elif ev.status == "failed":
                jobs["failed"] += 1
                if ev.error_code:
                    errors[ev.error_code] = errors.get(ev.error_code, 0) + 1
            if ev.lang:
                bucket = health.setdefault(ev.lang, {"ok": 0, "fail": 0})
                if ev.status == "succeeded":
                    bucket["ok"] += 1
                elif ev.status == "failed":
                    bucket["fail"] += 1
                langs.setdefault(ev.lang, _lang_row(ev.lang))["jobs"] += 1
        if ev.type in ("lecture_view", "watch_progress") and ev.source_id:
            row = lectures.setdefault(ev.source_id, _lecture_row(sources.get(ev.source_id), ev.source_id))
            if ev.type == "lecture_view":
                row["starts"] += 1
            key = (ev.session_id or "", ev.source_id)
            acc = by_session_source.setdefault(key, {"watch": 0.0, "pos": 0.0, "dur": ev.duration_s or 0})
            acc["watch"] += min(40.0, ev.watch_s or 0)
            acc["pos"] = max(acc["pos"], ev.position_s or 0)
            if ev.duration_s:
                acc["dur"] = ev.duration_s
            if ev.is_example:
                row["example"] = True
            if ev.lang:
                langs.setdefault(ev.lang, _lang_row(ev.lang))["sessions"] += 1 if ev.type == "lecture_view" else 0
                row["langs"].add(ev.lang)
    for (sid, source_id), acc in by_session_source.items():
        row = lectures.setdefault(source_id, _lecture_row(sources.get(source_id), source_id))
        row["sessions"].add(sid)
        row["watch_s"] += acc["watch"]
        if acc["dur"] and acc["pos"] >= 0.8 * acc["dur"]:
            row["completed"] += 1
    lecture_rows = []
    for row in lectures.values():
        lecture_rows.append({
            "source_id": row["source_id"],
            "title": row["title"],
            "topic": row["topic"],
            "starts": row["starts"],
            "sessions": len(row["sessions"]),
            "completed": row["completed"],
            "watch_s": round(row["watch_s"], 1),
            "langs": sorted(row["langs"]),
            "example": row["example"],
        })
    lecture_rows.sort(key=lambda r: r["watch_s"], reverse=True)
    q_groups: dict[str, dict] = {}
    for q in questions:
        g = q_groups.setdefault(q.normalised, {"text": q.text, "count": 0, "lang": q.lang, "status": q.status, "example": q.is_example})
        g["count"] += 1
        if q.status == "unanswered":
            g["status"] = "unanswered"
    most = sorted(q_groups.values(), key=lambda g: g["count"], reverse=True)
    health_rows = []
    for code, bucket in sorted(health.items()):
        total = bucket["ok"] + bucket["fail"]
        if total == 0:
            status = "none"
        elif bucket["fail"] / total >= 0.5:
            status = "down"
        elif bucket["fail"] / total >= 0.2:
            status = "degraded"
        else:
            status = "healthy"
        health_rows.append({"lang": code, "ok": bucket["ok"], "fail": bucket["fail"], "status": status})
    returning = _returning(db, demo)
    summary = _summary(lecture_rows, langs, questions)
    empty = not events and not questions
    return {
        "demo": demo,
        "demo_available": demo_enabled(),
        "empty": empty,
        "persistence_note": True,
        "range": {"period": period, "start": a.isoformat(), "end": b.isoformat(), "lang": lang},
        "lectures": lecture_rows,
        "languages": [
            {"lang": code, **{k: v for k, v in row.items()}}
            for code, row in sorted(langs.items(), key=lambda kv: kv[1]["sessions"] + kv[1]["jobs"], reverse=True)
        ],
        "jobs": jobs,
        "errors": [{"code": c, "count": n} for c, n in sorted(errors.items(), key=lambda kv: -kv[1])],
        "health": health_rows,
        "sessions_per_day": [{"date": d, "sessions": len(s)} for d, s in sorted(days.items())],
        "session_count": len(sessions),
        "returning_browsers": returning,
        "questions": {
            "asked": len(questions),
            "unanswered": sum(1 for q in questions if q.status != "answered"),
            "answered": sum(1 for q in questions if q.status == "answered"),
            "most_asked": most[:20],
        },
        "summary": summary,
    }


def _lang_row(code: str) -> dict:
    return {"sessions": 0, "jobs": 0}


def _lecture_row(src: DubSource | None, source_id: int) -> dict:
    title = (src.title if src and src.title else None) or f"#{source_id}"
    topic = (src.topic if src and src.topic else None) or title
    return {
        "source_id": source_id, "title": title, "topic": topic, "starts": 0, "sessions": set(),
        "completed": 0, "watch_s": 0.0, "langs": set(), "example": bool(src and src.mock),
    }


def _returning(db: Session, demo: bool) -> dict:
    """7-day return of the anonymous browser cookie. Null until two visits are at least 7 days apart."""
    q = select(DubEvent.session_id, DubEvent.created_at).where(DubEvent.session_id.is_not(None), DubEvent.type == "session_start")
    if not demo:
        q = q.where(DubEvent.is_example == False)  # noqa: E712
    first: dict[str, datetime] = {}
    last: dict[str, datetime] = {}
    for sid, ts in db.execute(q):
        if sid not in first or ts < first[sid]:
            first[sid] = ts
        if sid not in last or ts > last[sid]:
            last[sid] = ts
    # session_start is once; watch events carry later days. Use any event.
    q2 = select(DubEvent.session_id, DubEvent.created_at).where(DubEvent.session_id.is_not(None))
    if not demo:
        q2 = q2.where(DubEvent.is_example == False)  # noqa: E712
    span: dict[str, list] = {}
    for sid, ts in db.execute(q2):
        span.setdefault(sid, []).append(ts)
    eligible = returned = 0
    for sid, times in span.items():
        times.sort()
        if times[-1] - times[0] >= timedelta(days=7):
            eligible += 1
            if len(times) >= 2:
                returned += 1
    if eligible == 0:
        return {"value": None, "reason": "not_measured", "label": "returning_browsers"}
    return {"value": round(returned / eligible, 3), "reason": None, "sample": eligible, "label": "returning_browsers"}


def _summary(lectures: list[dict], langs: dict, questions: list) -> list[dict]:
    """Plain facts from the same aggregates. No recommendation and no sentence when there is no data."""
    out = []
    if langs:
        top = max(langs.items(), key=lambda kv: kv[1]["sessions"] + kv[1]["jobs"])
        if top[1]["sessions"] + top[1]["jobs"] > 0:
            out.append({"kind": "top_lang", "lang": top[0], "count": top[1]["sessions"] + top[1]["jobs"]})
    if lectures:
        out.append({"kind": "top_lecture", "title": lectures[0]["title"], "watch_s": lectures[0]["watch_s"]})
    if questions:
        out.append({"kind": "questions", "count": len(questions)})
    return out


def to_csv(kind: str, data: dict) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    if kind == "questions":
        writer.writerow(["question", "count", "lang", "status"])
        for row in data["questions"]["most_asked"]:
            writer.writerow([row["text"], row["count"], row["lang"], row["status"]])
    elif kind == "errors":
        writer.writerow(["error_code", "count"])
        for row in data["errors"]:
            writer.writerow([row["code"], row["count"]])
    else:
        writer.writerow(["title", "topic", "starts", "sessions", "completed", "watch_s", "langs"])
        for row in data["lectures"]:
            writer.writerow([row["title"], row["topic"], row["starts"], row["sessions"], row["completed"], row["watch_s"], " ".join(row["langs"])])
    return buf.getvalue()


def seed_demo(db: Session) -> None:
    """Labelled example rows for the demo toggle. Not called unless a test or DEMO_DATA_ENABLED asks."""
    if db.scalar(select(DubSource).where(DubSource.source_key == "example-dub-source")):
        return
    src = DubSource(source_key="example-dub-source", kind="text", mode="text", title="درس تجريبي (مثال)", topic="مثال", transcript_status="ready", mock=True, resolver="example")
    db.add(src)
    db.flush()
    stamp = now() - timedelta(days=1)
    for lang in ("en", "ur"):
        db.add(DubEvent(type="session_start", session_id=f"example-{lang}", lang=lang, created_at=stamp, is_example=True))
        db.add(DubEvent(type="lecture_view", session_id=f"example-{lang}", source_id=src.id, lang=lang, mode="vod", created_at=stamp, is_example=True))
        db.add(DubEvent(type="watch_progress", session_id=f"example-{lang}", source_id=src.id, lang=lang, mode="vod", position_s=70, duration_s=90, watch_s=60, created_at=stamp, is_example=True))
        db.add(DubEvent(type="dub_job", source_id=src.id, lang=lang, status="succeeded", t_first_subtitle_ms=2000, t_first_audio_ms=4000, created_at=stamp, is_example=True))
    samples = [
        ("ما وقت صلاة الجمعة في هذا الدرس؟", "ar"),
        ("ما وقت صلاة الجمعة؟", "ar"),
        ("هل ذُكر الوضوء؟", "ar"),
    ]
    for text, lang in samples:
        db.add(DubQuestion(source_id=src.id, lang=lang, text=text, normalised=norm_question(text), status="unanswered", is_example=True, created_at=stamp))
    db.commit()
