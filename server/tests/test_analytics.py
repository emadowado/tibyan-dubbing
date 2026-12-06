"""M8 Presidency analytics: KPI math on a small fixture, filters, comparison, role access, CSV, notes, no recommendations."""
import secrets
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import auth
from app.db import get_db
from app.main import app
from app.models import (
    AttendanceRecord, Base, Lecture, MaajemConversation, MaajemMessage, MaajemQuestionLog, Place, Sheikh, StaffUser, Topic, ViewEvent,
)

PW = secrets.token_urlsafe(16)
P = {"period": "custom", "start": "2026-03-01", "end": "2026-03-10"}  # prior window: 2026-02-19 .. 2026-02-28


def at(day: str, hour: int = 12) -> datetime:  # Saudi time → UTC
    return datetime.fromisoformat(f"{day}T{hour:02d}:00:00+03:00").astimezone(timezone.utc)


@pytest.fixture(scope="module")
def S(tmp_path_factory, client):
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('an') / 'an.db'}")
    Base.metadata.create_all(engine)
    S = sessionmaker(bind=engine, expire_on_commit=False)
    with S() as db:
        s1, s2 = Sheikh(name_ar="شيخ ١"), Sheikh(name_ar="شيخ ٢")
        p1, p2 = Place(mosque="makkah", name="الحرم"), Place(mosque="madinah", name="النبوي")
        t1, t2 = Topic(slug="t1", name_ar="فقه"), Topic(slug="t2", name_ar="عقيدة")
        db.add_all([s1, s2, p1, p2, t1, t2])
        db.flush()

        def lec(n, sh, pl, tp, day, status="published"):
            l = Lecture(slug=f"l{n}", title_ar=f"محاضرة {n}", search_text="x", sheikh_id=sh.id, place_id=pl.id, scheduled_at=at(day), status=status)
            l.topics = [tp]
            db.add(l)
            return l

        l1, l2, l3, l4 = lec(1, s1, p1, t1, "2026-03-02"), lec(2, s2, p2, t2, "2026-03-05"), lec(3, s1, p1, t1, "2026-03-06", "draft"), lec(4, s1, p1, t1, "2026-02-25")
        db.flush()
        for l, src, v, day in [(l1, "onsite", 100, "2026-03-02"), (l1, "online", 50, "2026-03-03"), (l2, "online", 30, "2026-03-05"),
                               (l2, "unknown", 20, "2026-03-06"), (l4, "onsite", 40, "2026-02-25")]:
            db.add(AttendanceRecord(lecture_id=l.id, source=src, value=v, period_start=at(day, 8), period_end=at(day, 20)))
        for l, ev, code in [(l1, "caption_lang", "ar"), (l1, "caption_lang", "ar"), (l1, "caption_lang", "en"), (l2, "dub_lang", "en")]:
            db.add(ViewEvent(lecture_id=l.id, event=ev, language_code=code, created_at=at("2026-03-03")))
        db.add(ViewEvent(lecture_id=l1.id, event="play", created_at=at("2026-03-03", 20)))  # Tuesday 20:00

        def ask(text, answered, day, topic, lang="ar"):
            c = MaajemConversation(id=secrets.token_hex(8))
            db.add(c)
            db.flush()
            db.add(MaajemMessage(conversation_id=c.id, role="user", text=text, language=lang, created_at=at(day)))
            db.flush()
            a = MaajemMessage(conversation_id=c.id, role="assistant", text="x", language=lang, created_at=at(day) + timedelta(seconds=2))
            db.add(a)
            db.flush()
            db.add(MaajemQuestionLog(message_id=a.id, normalised_question=text.lower(), topic_id=topic.id, answered=answered))

        for _ in range(3):
            ask("سؤال أول", True, "2026-03-03", t1)
        for _ in range(2):
            ask("=SUM(1)+1", False, "2026-03-04", t2, "en")
        ask("سؤال أول", True, "2026-02-25", t1)
        for r in ("editor", "translation_reviewer", "maajem_supervisor", "presidency_viewer", "admin"):
            db.add(StaffUser(email=f"{r}@test.invalid", name=r, role=r, status="active", password_hash=auth.hash_password(PW)))
        db.commit()

    def override():
        with S() as db:
            yield db

    before = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override
    yield S
    app.dependency_overrides[get_db] = before


def as_(role) -> TestClient:
    c = TestClient(app, base_url="https://testserver")
    r = c.post("/api/admin/auth/login", json={"email": f"{role}@test.invalid", "password": PW})
    assert r.status_code == 200, r.text
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return c


@pytest.fixture(scope="module")
def pv(S):
    return as_("presidency_viewer")


@pytest.fixture(autouse=True)
def fresh_throttle():
    auth.throttle.fails.clear()


def get(c, extra=None, path=""):
    r = c.get(f"/api/admin/analytics{path}", params={**P, **(extra or {})})
    assert r.status_code == 200, r.text
    return r.json()


def test_kpi_math_and_sources(pv):
    d = get(pv, {"compare": True})
    k = d["kpis"]
    assert d["errors"] == [] and d["range"]["days"] == 10 and d["range"]["prior_start"] == "2026-02-19"
    assert (k["lectures"]["value"], k["lectures"]["prior"]) == (2, 1)  # the draft lecture never counts
    assert (k["attendance"]["value"], k["attendance"]["prior"]) == (200, 40)
    assert k["attendance"]["source"] == "mixed" and k["attendance"]["by_source"] == {"onsite": 100, "online": 80, "unknown": 20}
    assert (k["questions"]["value"], k["questions"]["prior"]) == (5, 1)
    assert k["answer_rate"]["value"] == 0.6 and k["answer_rate"]["answered"] == 3
    assert k["languages"]["value"] == 2
    assert k["attendance"]["fresh"] and not d["example"] and not d["empty"] and d["partial"] == []


def test_rankings(pv):
    d = get(pv, {"compare": True})
    assert [(r["id"], r["attendance"], r["prior"]) for r in d["top_lectures"]] == [(1, 150, 0), (2, 50, 0)]
    assert d["top_lectures"][0]["sources"] == ["online", "onsite"]
    assert [(r["name"], r["attendance"]) for r in d["top_topics"]] == [("فقه", 150), ("عقيدة", 50)]
    assert [(r["question"], r["count"], r["prior"]) for r in d["top_questions"]] == [("سؤال أول", 3, 1), ("=SUM(1)+1", 2, 0)]
    assert [(r["question"], r["count"]) for r in d["unanswered"]] == [("=SUM(1)+1", 2)]
    langs = {r["code"]: (r["captions"], r["dubbing"]) for r in d["languages"]}
    assert langs == {"ar": (2, 0), "en": (1, 1)}
    pts = {p["date"]: p for p in d["trend"]["points"]}
    assert pts["2026-03-02"]["attendance"] == 100 and sum(p["attendance"] for p in pts.values()) == 200
    assert pts["2026-03-04"]["unanswered"] == 2 and d["heatmap"]["values"][2][5] == 1  # Tuesday, 20:00-24:00


def test_no_comparison_means_no_prior(pv):
    d = get(pv)
    assert d["kpis"]["lectures"]["prior"] is None and d["top_lectures"][0]["prior"] is None and d["range"]["prior_start"] is None


def test_filters(pv):
    assert get(pv, {"place": "makkah"})["kpis"]["attendance"]["value"] == 150
    assert get(pv, {"sheikh": 2})["kpis"]["attendance"]["value"] == 50
    d = get(pv, {"topic": 2})
    assert d["kpis"]["attendance"]["value"] == 50 and d["kpis"]["questions"]["value"] == 2
    d = get(pv, {"lang": "en"})
    assert [r["code"] for r in d["languages"]] == ["en"] and d["kpis"]["questions"]["value"] == 2
    assert get(pv, {"start": "2026-06-01", "end": "2026-06-02"})["empty"] is True


def test_partial_when_no_onsite(pv):
    d = get(pv, {"place": "madinah"})  # only online + unknown attendance
    assert d["partial"] == ["onsite_attendance"]


def test_presets_and_bad_range(pv):
    r = pv.get("/api/admin/analytics", params={"period": "7d", "compare": True})
    assert r.status_code == 200 and r.json()["range"]["days"] == 7
    assert pv.get("/api/admin/analytics", params={"period": "custom"}).status_code == 400
    assert pv.get("/api/admin/analytics", params={"period": "custom", "start": "2026-03-10", "end": "2026-03-01"}).status_code == 400


def test_no_recommendations_anywhere(pv):
    def keys(x):
        if isinstance(x, dict):
            for k, v in x.items():
                yield k
                yield from keys(v)
        elif isinstance(x, list):
            for v in x:
                yield from keys(v)

    for path in ("", "/report"):
        assert not [k for k in keys(get(pv, path=path)) if "recommend" in k.lower() or "suggest" in k.lower()]
    assert get(pv, path="/report")["recipient"] is None  # Appendix C #7


@pytest.mark.parametrize("role", ["editor", "translation_reviewer", "maajem_supervisor", "presidency_viewer", "admin"])
def test_every_role_may_view(role, S):
    assert as_(role).get("/api/admin/analytics", params=P).status_code == 200


def test_signed_out_is_401(S):
    assert TestClient(app).get("/api/admin/analytics", params=P).status_code == 401


def test_notes_roles_and_roundtrip(S):
    w = {"start": P["start"], "end": P["end"]}
    for role in ("editor", "translation_reviewer", "maajem_supervisor"):
        assert as_(role).put("/api/admin/analytics/notes", json={**w, "text": "x"}).status_code == 403
    c = as_("presidency_viewer")
    assert c.get("/api/admin/analytics/notes", params=w).json()["text"] == ""
    assert c.put("/api/admin/analytics/notes", json={**w, "text": "  ملاحظة المحلل  "}).json()["text"] == "ملاحظة المحلل"
    assert c.put("/api/admin/analytics/notes", json={**w, "text": "تعديل"}).json()["text"] == "تعديل"
    assert get(c, path="/report")["notes"]["text"] == "تعديل"
    assert c.put("/api/admin/analytics/notes", json={**w, "text": ""}).json()["text"] == ""
    bad = TestClient(app, base_url="https://testserver")
    bad.cookies.update(c.cookies)  # session without the CSRF header
    assert bad.put("/api/admin/analytics/notes", json={**w, "text": "x"}).status_code == 403


def test_csv_export(pv):
    r = pv.get("/api/admin/analytics/export.csv", params={**P, "section": "lectures"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    lines = r.text.lstrip("﻿").splitlines()
    assert lines[0] == "#,المحاضرة,الشيخ,المكان,التاريخ,الحضور,الفترة السابقة,المصدر,مثال"
    assert lines[1].startswith("1,محاضرة 1,") and len(lines) == 3
    u = pv.get("/api/admin/analytics/export.csv", params={**P, "section": "unanswered"}).text
    assert "'=SUM(1)+1" in u  # formula injection neutralised
    for s in ("kpis", "topics", "questions", "languages", "trend"):
        assert pv.get("/api/admin/analytics/export.csv", params={**P, "section": s}).status_code == 200
