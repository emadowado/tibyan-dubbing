"""A-13 «مؤشرات الأداء» and A-14 «مركز الرصد» (admin prompt §6.3, §6.4, §7.2): the old «منظومة مَقَام» dashboards, every
number now a documented aggregate of real rows (view_event, maajem_*, metric_counter, service_health_check, lecture).
Nothing is typed in or random. A widget whose feature was removed with the student/teacher portals returns
`{"retired": true}` (§6.9); a metric with no data source yet returns `None` and the UI shows the empty state.

Each metric carries its definition key (`def`), shown in the UI next to the number, and `example` when any row behind it
is an «مثال» seed. Period / compare use the presidency analytics window (Saudi days).
"""
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .admin_api import iso
from .analytics_api import KSA, Data, Q, languages as lang_rows, pct_rate, ranked
from .auth import Staff, need
from .db import get_db
from .models import (
    Lecture, LectureTopic, MaajemFeedback, MaajemMessage, MaajemQualityReview, MetricCounter, ServiceHealthCheck, Sheikh, Topic, ViewEvent,
)

router = APIRouter(prefix="/api/admin")
RETIRED = {"retired": True}
ACTIVE_WINDOW = timedelta(minutes=15)
# coarse regions for the old «التوزيع الجغرافي» (ISO country → region); only filled when the host sends a country header
GULF = {"SA", "AE", "KW", "QA", "BH", "OM", "YE", "IQ", "JO"}
SOUTH_ASIA = {"PK", "IN", "BD", "AF", "LK", "NP"}
MAGHREB_EGYPT = {"EG", "MA", "DZ", "TN", "LY", "SD", "MR"}


def share(n: int, d: int) -> float | None:
    """0–100 with one decimal, or None without a denominator (the UI shows «لا توجد بيانات», never 0%)."""
    r = pct_rate(n, d)
    return None if r is None else round(min(r, 1) * 100, 1)


def metric(v, d: str, example: bool = False, n: int | None = None) -> dict:
    return {"value": v, "def": d, "example": example, "n": n}


def counters(db: Session, c: Data, *names: str) -> list[MetricCounter]:
    return list(db.scalars(select(MetricCounter).where(MetricCounter.metric.in_(names), MetricCounter.day >= c.w.start.isoformat(),
                                                       MetricCounter.day <= c.w.end.isoformat())))


def total(rows, name: str, dim: str | None = None) -> int:
    return sum(r.value for r in rows if r.metric == name and (dim is None or r.dimension == dim))


def plays(c: Data) -> list[ViewEvent]:
    return [e for e in c.events if e.event == "play"]


def completes(c: Data) -> list[ViewEvent]:
    return [e for e in c.events if e.event == "complete"]


def any_ex(rows) -> bool:
    return any(getattr(r, "is_example", False) for r in rows)


# ------------------------------------------------------------------ shared figures

def active_visitors(db: Session) -> dict:
    """Plays started in the last 15 minutes: the honest stand-in for the old «الزوار النشطين … مباشر»."""
    since = datetime.now(timezone.utc) - ACTIVE_WINDOW
    rows = list(db.scalars(select(ViewEvent).where(ViewEvent.event == "play", ViewEvent.created_at >= since)))
    return metric(len(rows), "active_15m", any_ex(rows))


def quiz_avg(db: Session, c: Data) -> dict:
    rows = counters(db, c, "quiz_score", "quiz_count")
    n = total(rows, "quiz_count")
    return metric(round(total(rows, "quiz_score") / n, 1) if n else None, "quiz_avg", any_ex(rows), n)


def return_rate(db: Session, c: Data) -> dict:
    """Q1 needs a returning-visitor signal that is not collected (Appendix C-1): only «مثال» rows can fill it."""
    rows = counters(db, c, "return_7d")
    if not rows:
        return {"value": None, "days": [], "def": "return_7d", "needs": "C-1", "example": False}
    by_day = defaultdict(int)
    for r in rows:
        by_day[int(r.dimension or 0)] += r.value
    days = [by_day.get(i, 0) for i in range(1, 8)]
    return {"value": days[-1], "days": days, "def": "return_7d", "example": any_ex(rows)}


def countries(db: Session, c: Data) -> list[dict]:
    rows = counters(db, c, "country")
    by = Counter()
    for r in rows:
        by[r.dimension] += r.value
    ex = any_ex(rows)
    return [{"code": k, "count": v, "example": ex} for k, v in by.most_common(10)]


def lang_share(db: Session, c: Data) -> list[dict]:
    rows = lang_rows(db, c, None)
    tot = sum(r["captions"] + r["dubbing"] for r in rows)
    return [{"code": r["code"], "name": r["name"], "name_en": r["name_en"], "count": r["captions"] + r["dubbing"],
             "share": share(r["captions"] + r["dubbing"], tot), "example": r["example"]} for r in rows[:10]]


def uptime(db: Session, c: Data, service: str) -> dict:
    rows = list(db.scalars(select(ServiceHealthCheck).where(ServiceHealthCheck.service == service, ServiceHealthCheck.checked_at >= c.w.a,
                                                            ServiceHealthCheck.checked_at < c.w.b)))
    return metric(share(sum(r.status in ("up", "configured") for r in rows), len(rows)), "uptime", False, len(rows))


def maajem_quality(db: Session, c: Data) -> dict:
    """«الاستشهاد صحيح» ÷ reviewed answers in the A-07 quality queue (admin prompt §4.5), with the sample size."""
    rows = list(db.execute(select(MaajemQualityReview.verdict).join(MaajemMessage, MaajemMessage.id == MaajemQualityReview.message_id)
                           .where(MaajemMessage.created_at >= c.w.a, MaajemMessage.created_at < c.w.b)).scalars())
    return metric(share(sum(v == "citation_ok" for v in rows), len(rows)), "citation_ok", False, len(rows))


def feedback(db: Session, c: Data) -> list[MaajemFeedback]:
    return list(db.scalars(select(MaajemFeedback).where(MaajemFeedback.created_at >= c.w.a, MaajemFeedback.created_at < c.w.b)))


def latency(db: Session, c: Data) -> dict:
    v = sorted(x for x in db.scalars(select(MaajemMessage.latency_ms).where(MaajemMessage.role == "assistant", MaajemMessage.latency_ms.is_not(None),
                                                                           MaajemMessage.created_at >= c.w.a, MaajemMessage.created_at < c.w.b)))
    return metric(v[len(v) // 2] if v else None, "median_latency_ms", False, len(v))


def broadcast_hours(c: Data) -> dict:
    secs = sum(l.duration_seconds or 0 for l in c.lectures)
    return metric(round(secs / 3600, 1) if c.lectures else None, "lecture_hours", any(l.is_example for l in c.lectures), len(c.lectures))


# ------------------------------------------------------------------ A-13

def panels(db: Session, c: Data) -> dict:
    p, done = plays(c), completes(c)
    qs = c.questions
    answered = sum(1 for q, _, _ in qs if q.answered)
    fb = feedback(db, c)
    reports = sum(f.kind == "report" for f in fb)
    q_ex = any(q.is_example for q, _, _ in qs)
    when = dict(db.execute(select(Lecture.id, Lecture.scheduled_at).where(Lecture.id.in_({e.lecture_id for e in p}))).all())
    old = [e for e in p if when.get(e.lecture_id) and when[e.lecture_id] < e.created_at - timedelta(days=7)]  # «مشاهدات الأرشيف»: lecture older than 7 days
    scoped = sum(1 for q, _, _ in qs if q.linked_lecture_id)
    mc = counters(db, c, "zubda_open", "clip_open")
    caps = [e for e in c.lang_events if e.event == "caption_lang"]
    dubs = [e for e in c.lang_events if e.event == "dub_lang"]
    ex_p = any_ex(p)
    return {
        "lectures": {
            "headline": metric(share(len(done), len(p)), "completion", ex_p, len(p)),
            "rows": [
                {"key": "scheduled_completion", **metric(share(len(done), len(p)), "completion", ex_p, len(p))},
                {"key": "qa_interaction", **metric(share(scoped, len(qs)), "lecture_linked_questions", q_ex, len(qs))},
                {"key": "stream_stability", **uptime(db, c, "media")},
                {"key": "archive_views", **metric(share(len(old), len(p)), "archive_share", ex_p, len(p))},
            ],
            "footer": {"key": "broadcast_hours", **broadcast_hours(c)},
        },
        "students": RETIRED,
        "maajem": {
            "headline": metric(share(answered, len(qs)), "answered_share", q_ex, len(qs)),
            "rows": [
                {"key": "citation_ok", **maajem_quality(db, c)},
                {"key": "answered_share", **metric(share(answered, len(qs)), "answered_share", q_ex, len(qs))},
                {"key": "helpful", **metric(share(sum(f.kind == "helpful" for f in fb), sum(f.kind in ("helpful", "not_helpful") for f in fb)), "helpful_share", False,
                                            sum(f.kind in ("helpful", "not_helpful") for f in fb))},
                {"key": "reports", **metric(share(reports, answered), "report_share", False, answered)},
            ],
            "footer": {"key": "questions", **metric(len(qs) if qs else None, "questions", q_ex)},
        },
        "visitors": {
            "headline": metric(share(total(mc, "zubda_open") + total(mc, "clip_open"), len(p)), "zubda_clip_per_play", any_ex(mc) or ex_p, len(p)),
            "rows": [
                {"key": "zubda_open", **metric(share(total(mc, "zubda_open"), len(p)), "per_play", any_ex(mc), len(p))},
                {"key": "clip_open", **metric(share(total(mc, "clip_open"), len(p)), "per_play", any_ex(mc), len(p))},
                {"key": "english_captions", **metric(share(sum(e.language_code == "en" for e in caps), len(caps)), "caption_share", any_ex(caps), len(caps))},
                {"key": "urdu_dubbing", **metric(share(sum(e.language_code == "ur" for e in dubs), len(dubs)), "dubbing_share", any_ex(dubs), len(dubs))},
            ],
            "footer": {"key": "active_visitors", **active_visitors(db)},
        },
    }


@router.get("/performance")
def performance(q: Q = Depends(), staff: Staff = Depends(need("analytics_view")), db: Session = Depends(get_db)):
    c = Data(db, q.win, q.flt)
    return {
        "range": {"start": q.win.start.isoformat(), "end": q.win.end.isoformat(), "days": q.win.days},
        "return_rate_7d": return_rate(db, c),
        "active_visitors": active_visitors(db),
        "quiz_avg": quiz_avg(db, c),
        "languages": lang_share(db, c),
        "countries": countries(db, c),
        "panels": panels(db, c),
        "as_of": iso(datetime.now(timezone.utc)),
    }


# ------------------------------------------------------------------ A-14

def by_topic(db: Session, c: Data) -> list[dict]:
    ids = [l.id for l in c.lectures]
    cnt = Counter(tid for (tid,) in db.execute(select(LectureTopic.topic_id).where(LectureTopic.lecture_id.in_(ids))))
    names = {t.id: t for t in db.scalars(select(Topic))}
    top = cnt.most_common()
    rows = [{"name": names[t].name_ar, "name_en": names[t].name_translations.get("en"), "count": n} for t, n in top[:5]]
    if len(top) > 5:
        rows.append({"name": "أخرى", "name_en": "Other", "count": sum(n for _, n in top[5:])})
    return rows


def hours_by_sheikh(db: Session, c: Data) -> list[dict]:
    """Full-listen hours = completions × lecture length (a lower bound: partial listening is not counted)."""
    lec = {l.id: l for l in db.scalars(select(Lecture).where(Lecture.id.in_({e.lecture_id for e in completes(c)})))}
    hours = defaultdict(float)
    for e in completes(c):
        l = lec.get(e.lecture_id)
        if l and l.sheikh_id:
            hours[l.sheikh_id] += (l.duration_seconds or 0) / 3600
    names = {s.id: s for s in db.scalars(select(Sheikh).where(Sheikh.id.in_(hours)))}
    return [{"name": names[i].name_ar, "name_en": (names[i].name_translations or {}).get("en"), "hours": round(h, 1)}
            for i, h in sorted(hours.items(), key=lambda x: -x[1])[:6]]


def top_by_completion(db: Session, c: Data) -> list[dict]:
    p, d = Counter(e.lecture_id for e in plays(c)), Counter(e.lecture_id for e in completes(c))
    lec = {l.id: l for l in db.scalars(select(Lecture).where(Lecture.id.in_(p)))}
    rows = [{"id": i, "title": lec[i].title_ar, "title_en": lec[i].title_translations.get("en"), "plays": n, "completion": share(d[i], n),
             "example": lec[i].is_example} for i, n in p.items() if i in lec and n >= 1]
    return sorted(rows, key=lambda r: (-(r["completion"] or 0), -r["plays"]))[:5]


def hourly(rows, ts) -> list[int]:
    out = [0] * 24
    for r in rows:
        out[ts(r).astimezone(KSA).hour] += 1
    return out


def flow(db: Session, c: Data) -> dict:
    p = plays(c)
    by_hour = hourly(p, lambda e: e.created_at)
    inter = hourly([e for e in c.lang_events], lambda e: e.created_at)
    qh = hourly(c.questions, lambda r: r[1])
    engagement = [a + b for a, b in zip(inter, qh)]
    peak = max(range(24), key=lambda h: by_hour[h]) if any(by_hour) else None
    regions = Counter()
    for r in countries(db, c):
        regions["gulf" if r["code"] in GULF else "south_asia" if r["code"] in SOUTH_ASIA else "maghreb_egypt" if r["code"] in MAGHREB_EGYPT else "world"] += r["count"]
    n = sum(regions.values())
    return {"by_hour": by_hour, "peak_hour": peak, "peak": by_hour[peak] if peak is not None else None,
            "engagement_by_hour": engagement, "example": any_ex(p),
            "regions": [{"key": k, "share": share(v, n)} for k, v in regions.most_common()] if n else [],
            "country_count": len(countries(db, c)) or None}


def sla(db: Session, c: Data) -> list[dict]:
    fb = feedback(db, c)
    rated = [f for f in fb if f.kind in ("helpful", "not_helpful")]
    q = quiz_avg(db, c)
    return [
        {"key": "quiz_correct", **q},
        {"key": "homework_correction", **RETIRED},
        {"key": "maajem_citation", **maajem_quality(db, c)},
        {"key": "course_completion", **RETIRED},
        {"key": "teams_hall", **RETIRED},
        {"key": "maajem_satisfaction", **metric(share(sum(f.kind == "helpful" for f in rated), len(rated)), "helpful_share", False, len(rated))},
    ]


def stream(db: Session) -> dict:
    last = db.scalars(select(ServiceHealthCheck).where(ServiceHealthCheck.service == "media").order_by(ServiceHealthCheck.checked_at.desc()).limit(1)).first()
    return {"latency_ms": metric(last.response_ms if last else None, "media_check_ms"), "checked_at": iso(last.checked_at) if last else None,
            "caption_sync": metric(None, "not_measured"), "teams_halls": RETIRED}


def maajem_panel(db: Session, c: Data) -> dict:
    qs = c.questions
    answered = sum(1 for q, _, _ in qs if q.answered)
    langs = Counter((lang or "ar") for _, _, lang in qs)
    n = sum(langs.values())
    topics = {t.id: t for t in db.scalars(select(Topic))}
    return {"latency": latency(db, c), "answered_share": metric(share(answered, len(qs)), "answered_share", any(q.is_example for q, _, _ in qs), len(qs)),
            "answered": answered, "top_questions": ranked(db, c, None, False, topics)[:8],
            "languages": [{"code": k, "share": share(v, n)} for k, v in langs.most_common(4)]}


@router.get("/control-room")
def control_room(q: Q = Depends(), staff: Staff = Depends(need("analytics_view")), db: Session = Depends(get_db)):
    c = Data(db, q.win, q.flt)
    done = [l for l in c.lectures if l.scheduled_at and l.scheduled_at <= datetime.now(timezone.utc)]
    p = plays(c)
    mp = maajem_panel(db, c)
    return {
        "range": {"start": q.win.start.isoformat(), "end": q.win.end.isoformat(), "days": q.win.days},
        "totals": {
            "plays": metric(len(p), "plays", any_ex(p)),
            "lectures_done": metric(len(done), "lectures_done", any(l.is_example for l in done)),
            "homework": RETIRED,
            "maajem_answered": metric(mp["answered"], "answered", mp["answered_share"]["example"]),
        },
        "lectures": {"by_topic": by_topic(db, c), "hours_by_sheikh": hours_by_sheikh(db, c), "top_by_completion": top_by_completion(db, c),
                     "example": any(l.is_example for l in c.lectures)},
        "flow": flow(db, c),
        "sla": sla(db, c),
        "stream": stream(db),
        "students": RETIRED,
        "maajem": mp,
        "languages": lang_share(db, c),
        "as_of": iso(datetime.now(timezone.utc)),
    }
