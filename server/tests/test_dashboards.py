"""Admin dashboards migration (admin prompt §10): role checks on every new endpoint, honest retired/empty states, real
feature switches, the nawazil second-approver rule, reversible index exclusion, human-written recommendations, TOTP."""
import secrets
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

from app import auth, switches
from app.db import get_db
from app.main import app
from app.maajem import retrieval
from app.models import AuditLog, Base, MaajemQuestionLog, MetricCounter, StaffUser, TranscriptSegment, ViewEvent
from app.ops_api import totp
from app.seed import seed

ROLES = auth.ROLES
PW = {r: secrets.token_urlsafe(16) for r in ROLES}


@pytest.fixture(scope="module", autouse=True)
def ddb(tmp_path_factory, client):
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('dash') / 'dash.db'}")
    Base.metadata.create_all(engine)
    S = sessionmaker(bind=engine, expire_on_commit=False)
    with S() as db:
        seed(db)
        for r in ROLES:
            db.add(StaffUser(email=f"{r}@dash.invalid", name=f"D {r}", role=r, status="active", password_hash=auth.hash_password(PW[r])))
        db.add(StaffUser(email="admin2@dash.invalid", name="D admin2", role="admin", status="active", password_hash=auth.hash_password(PW["admin"])))
        db.commit()

    def override():
        with S() as db:
            yield db

    before = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override
    switches._cache["value"] = None
    yield S
    app.dependency_overrides[get_db] = before
    switches._cache["value"] = None


@pytest.fixture(autouse=True)
def fresh_throttle():
    auth.throttle.fails.clear()


def login(email: str, pw: str) -> TestClient:
    c = TestClient(app, base_url="https://testserver")
    r = c.post("/api/admin/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return c


_cache: dict = {}


def as_(role: str) -> TestClient:
    return _cache.setdefault(role, login(f"{role}@dash.invalid", PW[role]))


MATRIX = [  # (method, path, body, capability)
    ("get", "/api/admin/performance", None, "analytics_view"),
    ("get", "/api/admin/control-room", None, "analytics_view"),
    ("get", "/api/admin/feature-switches", None, "health_view"),
    ("patch", "/api/admin/feature-switches/vehicle_mode", {"enabled": True}, "health_edit"),
    ("get", "/api/admin/translation-channels", None, "health_view"),
    ("post", "/api/admin/translation-channels/ar/incident", {"note": "n"}, "health_edit"),
    ("get", "/api/admin/maajem/nawazil", None, "maajem_view"),
    ("patch", "/api/admin/maajem/nawazil/999999", {"action": "submit"}, "maajem_edit"),
    ("get", "/api/admin/knowledge/matrix", None, "maajem_view"),
    ("get", "/api/admin/knowledge/search?q=نص", None, "maajem_view"),
    ("post", "/api/admin/knowledge/exclude", {"segment_ids": [999999]}, "maajem_edit"),
    ("post", "/api/admin/knowledge/link", {"segment_ids": [999998, 999999]}, "maajem_edit"),
    ("get", "/api/admin/analytics/recommendations", None, "analytics_view"),
    ("put", "/api/admin/analytics/recommendations", [], "analytics_edit"),
    ("post", "/api/admin/analytics/report/approve", None, "analytics_edit"),
]


@pytest.mark.parametrize("role", ROLES)
def test_role_matrix(role):
    c = as_(role)
    for method, path, body, cap in MATRIX:
        if method == "put" and role in auth.CAN[cap]:
            continue  # an allowed empty PUT would wipe the example list other tests read
        r = getattr(c, method)(path, **({"json": body} if body is not None else {}))
        allowed = role in auth.CAN[cap]
        assert (r.status_code == 403) is (not allowed), (role, path, r.status_code, r.text)


def test_signed_out_is_401(client):
    for path in ("/api/admin/performance", "/api/admin/control-room", "/api/admin/knowledge/matrix", "/api/admin/feature-switches"):
        assert client.get(path).status_code == 401


def test_performance_is_deterministic_with_retired_and_example_states():
    a, b = as_("admin").get("/api/admin/performance").json(), as_("admin").get("/api/admin/performance").json()
    a.pop("as_of"), b.pop("as_of")
    assert a == b  # no randomness anywhere
    assert a["panels"]["students"] == {"retired": True}
    assert a["return_rate_7d"]["example"] and len(a["return_rate_7d"]["days"]) == 7
    assert a["countries"] and all(c["example"] for c in a["countries"])
    assert a["panels"]["lectures"]["headline"]["value"] is not None and len(a["panels"]["maajem"]["rows"]) == 4


def test_control_room_sections():
    d = as_("presidency_viewer").get("/api/admin/control-room").json()
    assert d["totals"]["homework"] == {"retired": True}
    assert [s["key"] for s in d["sla"]] == ["quiz_correct", "homework_correction", "maajem_citation", "course_completion", "teams_hall", "maajem_satisfaction"]
    assert sum(1 for s in d["sla"] if s.get("retired")) == 3
    assert len(d["flow"]["by_hour"]) == 24 and d["flow"]["peak_hour"] is not None
    assert d["stream"]["teams_halls"] == {"retired": True} and d["stream"]["caption_sync"]["value"] is None


def test_public_config_has_flags_only(client):
    d = client.get("/api/public/config").json()
    assert set(d) == {"switches", "telemetry"} and len(d["switches"]) == 12
    assert d["switches"]["smart_summaries"] is False and d["switches"]["maajem_chat"] is True  # old defaults


def test_maajem_switch_off_makes_maajem_unavailable(client, ddb):
    r = as_("admin").patch("/api/admin/feature-switches/maajem_chat", json={"enabled": False})
    assert r.status_code == 200
    try:
        r = client.post("/api/maajem/chat", json={"query": "السلام عليكم", "ui_language": "ar"})
        assert r.status_code == 503 and r.json()["response_type"] == "unavailable"
    finally:
        as_("admin").patch("/api/admin/feature-switches/maajem_chat", json={"enabled": True})
    with ddb() as db:
        assert db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action == "feature_switch.set")) >= 2
    assert client.post("/api/maajem/chat", json={"query": "السلام عليكم", "ui_language": "ar"}).status_code == 200
    assert as_("admin").patch("/api/admin/feature-switches/nope", json={"enabled": False}).status_code == 404


def test_nawazil_source_required_and_second_approver(ddb):
    rows = as_("maajem_supervisor").get("/api/admin/maajem/nawazil").json()["rows"]
    q = next(r for r in rows if "الأساور" in r["question"])
    assert q["example"] and q["stage"] == "new"
    sup = as_("maajem_supervisor")
    url = f"/api/admin/maajem/nawazil/{q['id']}"
    assert sup.patch(url, json={"action": "draft", "body": "جوابفريدمميز رد بشري (مثال)"}).json()["detail"]["code"] == "source_required"
    r = sup.patch(url, json={"action": "draft", "body": "جوابفريدمميز رد بشري (مثال)", "source_ref": "جهة رسمية (مثال)"})
    assert r.status_code == 200 and r.json()["status"] == "draft" and r.json()["author"] == "D maajem_supervisor"
    assert sup.patch(url, json={"action": "submit"}).json()["status"] == "pending"
    r = sup.patch(url, json={"action": "approve"})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "self_approval"
    assert as_("editor").patch(url, json={"action": "approve"}).status_code == 403  # role
    r = as_("admin").patch(url, json={"action": "approve", "note": "تمت المراجعة"})
    assert r.status_code == 200 and r.json()["status"] == "approved" and r.json()["approver"] == "D admin"
    with ddb() as db:  # an approved reply is an internal record: the question stays unanswered, nothing reaches retrieval
        assert db.get(MaajemQuestionLog, q["id"]).answered is False
        assert not any("جوابفريدمميز" in h.text for h in retrieval.search(db, "جوابفريدمميز", k=50))


def test_exclusion_is_reversible_and_skipped_by_retrieval(ddb):
    with ddb() as db:
        hits = retrieval.search(db, "نص توضيحي", k=1)
        assert hits
        sid = hits[0].id
    c = as_("maajem_supervisor")
    assert c.post("/api/admin/knowledge/exclude", json={"segment_ids": [sid], "reason": "اختبار"}).json() == {"changed": 1}
    with ddb() as db:
        assert sid not in [h.id for h in retrieval.search(db, "نص توضيحي", k=200)]
        assert db.get(TranscriptSegment, sid) is not None  # the transcript is never deleted
    found = c.get("/api/admin/knowledge/search", params={"q": "نص توضيحي"}).json()["results"]
    assert any(r["id"] == sid and r["excluded"] for r in found)
    assert c.post("/api/admin/knowledge/exclude?undo=true", json={"segment_ids": [sid]}).json() == {"changed": 1}
    with ddb() as db:
        assert sid in [h.id for h in retrieval.search(db, "نص توضيحي", k=200)]


def test_matrix_and_clusters():
    c = as_("admin")
    m = c.get("/api/admin/knowledge/matrix").json()
    assert len(m["values"]) == len(m["rows"]) >= 12 and all(len(r) == 40 for r in m["values"])
    assert all(v is None or 0 <= v <= 100 for r in m["values"] for v in r)
    ids = [r["id"] for r in c.get("/api/admin/knowledge/search", params={"q": "نص الدرس"}).json()["results"]][:30]
    cl = c.post("/api/admin/knowledge/cluster", json={"segment_ids": ids, "k": 4}).json()
    assert sum(x["size"] for x in cl["clusters"]) == len(ids) and all(x["terms"] for x in cl["clusters"])
    assert c.post("/api/admin/knowledge/link", json={"segment_ids": ids[:3]}).json() == {"links": 3}


def test_recommendations_are_human_written(client):
    c = as_("presidency_viewer")
    rows = c.get("/api/admin/analytics/recommendations").json()
    assert len(rows) == 10 and all(r["example"] for r in rows)
    assert not any("بجواز" in r["body"] for r in rows)  # Appendix B-4: no ruling stated
    body = [{"id": r["id"], "title": r["title"], "body": r["body"]} for r in rows[1:]][::-1] + [{"title": "توصية", "body": "نص كتبه الموظف"}]
    out = c.put("/api/admin/analytics/recommendations", json=body).json()
    assert len(out) == 10 and out[-1]["author"] == "D presidency_viewer" and not out[-1]["example"]
    assert all(r.path.find("generate") < 0 for r in app.routes)  # no generation endpoint anywhere
    v = c.post("/api/admin/analytics/report/approve").json()["approval"]
    assert v["version"] >= 1 and v["approved_by"] == "D presidency_viewer"  # the role matrix test approved earlier too


def test_totp_second_step(ddb):
    c = login("admin2@dash.invalid", PW["admin"])
    secret = c.post("/api/admin/auth/totp/enroll").json()["secret"]
    assert c.post("/api/admin/auth/totp/confirm", json={"code": "000000" if totp(secret) != "000000" else "111111"}).status_code == 422
    assert c.post("/api/admin/auth/totp/confirm", json={"code": totp(secret)}).json() == {"enabled": True}
    fresh = TestClient(app, base_url="https://testserver")
    r = fresh.post("/api/admin/auth/login", json={"email": "admin2@dash.invalid", "password": PW["admin"]}).json()
    assert r["totp_required"] and "csrf" not in r and not fresh.cookies.get(auth.COOKIE)
    bad = fresh.post("/api/admin/auth/totp/verify", json={"ticket": r["ticket"], "code": "123456" if totp(secret) != "123456" else "654321"})
    assert bad.status_code == 401
    ok = fresh.post("/api/admin/auth/totp/verify", json={"ticket": r["ticket"], "code": totp(secret)})
    assert ok.status_code == 200 and ok.json()["user"]["email"] == "admin2@dash.invalid"
    forged = r["ticket"].rsplit(".", 1)[0] + ".00"
    assert fresh.post("/api/admin/auth/totp/verify", json={"ticket": forged, "code": totp(secret)}).status_code == 401


def test_totp_matches_rfc6238_vector():
    # RFC 6238 appendix B, SHA-1 seed "12345678901234567890", T=59 → 94287082 (8 digits; we use the last 6)
    import base64
    assert totp(base64.b32encode(b"12345678901234567890").decode(), 59) == "287082"


def test_telemetry_flag(client, ddb, monkeypatch):
    lid = client.get("/api/lectures").json()["items"][0]["id"]
    with ddb() as db:
        before = db.scalar(select(func.count()).select_from(MetricCounter).where(MetricCounter.is_example.is_(False)))
    assert client.post("/api/events", json={"lecture_id": lid, "type": "zubda_open"}).status_code == 204
    with ddb() as db:  # flag off: accepted, dropped
        assert db.scalar(select(func.count()).select_from(MetricCounter).where(MetricCounter.is_example.is_(False))) == before
    monkeypatch.setenv("TIBYAN_TELEMETRY", "true")
    assert client.post("/api/events", json={"lecture_id": lid, "type": "quiz_result", "score": 80}).status_code == 204
    assert client.post("/api/events", json={"lecture_id": lid, "type": "complete"}).status_code == 204
    assert client.post("/api/events", json={"lecture_id": lid, "type": "play"}, headers={"CF-IPCountry": "SA"}).status_code == 204
    with ddb() as db:
        mine = {(r.metric, r.dimension): r.value for r in db.scalars(select(MetricCounter).where(MetricCounter.is_example.is_(False)))}
        assert mine[("quiz_score", "")] == 80 and mine[("quiz_count", "")] == 1 and mine[("country", "SA")] == 1
        assert db.scalar(select(func.count()).select_from(ViewEvent).where(ViewEvent.event == "complete", ViewEvent.is_example.is_(False))) == 1
