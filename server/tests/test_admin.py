"""M7 admin portal: auth, cookie flags, CSRF, lockout, role matrix, publish checklist, audit log, friendly speakers."""
import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app import auth
from app.db import get_db
from app.main import app
from app.models import AuditLog, Base, StaffUser
from app.seed import seed

ROLES = auth.ROLES
PW = {r: secrets.token_urlsafe(16) for r in ROLES}  # generated per run; never a fixed credential


@pytest.fixture(scope="module", autouse=True)
def adb(tmp_path_factory, client):
    """Own database: these tests publish lectures, which must not shift the public-API counts in other modules."""
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('admin') / 'admin.db'}")
    Base.metadata.create_all(engine)
    S = sessionmaker(bind=engine, expire_on_commit=False)
    with S() as db:
        seed(db)

    def override():
        with S() as db:
            yield db

    before = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override
    yield S
    app.dependency_overrides[get_db] = before


def test_status_before_any_admin(client):
    assert client.get("/api/admin/auth/status").json() == {"enabled": False, "demo": True}


@pytest.fixture(scope="module")
def users(adb):
    with adb() as db:
        for r in ROLES:
            db.add(StaffUser(email=f"{r}@test.invalid", name=f"T {r}", role=r, status="active", password_hash=auth.hash_password(PW[r])))
        db.commit()
    return {r: f"{r}@test.invalid" for r in ROLES}


def login(role: str, users) -> TestClient:
    c = TestClient(app, base_url="https://testserver")  # Secure cookie: only sent over https
    r = c.post("/api/admin/auth/login", json={"email": users[role], "password": PW[role]})
    assert r.status_code == 200, r.text
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return c


@pytest.fixture(autouse=True)
def fresh_throttle():
    auth.throttle.fails.clear()


@pytest.fixture(scope="module")
def as_(users):
    cache = {}
    return lambda role: cache.setdefault(role, login(role, users))


def test_login_cookie_flags_and_me(users):
    c = TestClient(app, base_url="https://testserver")
    r = c.post("/api/admin/auth/login", json={"email": users["admin"].upper(), "password": PW["admin"]})
    assert r.status_code == 200
    cookie = r.headers["set-cookie"].lower()
    for flag in ("httponly", "secure", "samesite=lax", "path=/api/admin"):
        assert flag in cookie
    body = r.json()
    assert body["user"]["role"] == "admin" and body["csrf"] and "password" not in r.text.lower()
    assert c.get("/api/admin/auth/me").json()["user"]["email"] == users["admin"]
    assert r.headers.get("cache-control") == "no-store"
    assert c.get("/api/admin/auth/status").json()["enabled"] is True


def test_bad_login_same_answer_for_unknown_email(users):
    c = TestClient(app, base_url="https://testserver")
    a = c.post("/api/admin/auth/login", json={"email": users["editor"], "password": "wrong-password-123"})
    b = c.post("/api/admin/auth/login", json={"email": "nobody@test.invalid", "password": "wrong-password-123"})
    assert a.status_code == b.status_code == 401 and a.json() == b.json()
    assert "set-cookie" not in a.headers


def test_lockout_with_truthful_retry_after(users):
    c = TestClient(app, base_url="https://testserver")
    for _ in range(auth.EMAIL_LIMIT):
        assert c.post("/api/admin/auth/login", json={"email": users["editor"], "password": "nope-nope-nope"}).status_code == 401
    r = c.post("/api/admin/auth/login", json={"email": users["editor"], "password": PW["editor"]})  # right password, still locked
    assert r.status_code == 429
    assert 1 <= int(r.headers["retry-after"]) <= 300 and r.json()["detail"]["retry_after"] == int(r.headers["retry-after"])


def test_signed_out_is_401(client):
    assert client.get("/api/admin/overview").status_code == 401
    assert TestClient(app, base_url="https://testserver").get("/api/admin/lectures").status_code == 401


def test_csrf_required_for_writes(users):
    c = login("editor", users)
    good = c.headers.pop("X-CSRF-Token")
    r = c.post("/api/admin/lectures", json={"title_ar": "بلا رمز"})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "csrf"
    assert c.post("/api/admin/lectures", json={"title_ar": "رمز خاطئ"}, headers={"X-CSRF-Token": "x" * 64}).status_code == 403
    assert c.post("/api/admin/lectures", json={"title_ar": "رمز صحيح"}, headers={"X-CSRF-Token": good}).status_code == 201


# capability per endpoint class (app.auth.CAN); body is valid or irrelevant (403 is decided before the body)
MATRIX = [
    ("get", "/api/admin/overview", None, "overview"),
    ("get", "/api/admin/lectures", None, "content_view"),
    ("post", "/api/admin/lectures", {"title_ar": "مصفوفة"}, "content_edit"),
    ("post", "/api/admin/lectures/999999/publish", None, "publish"),
    ("get", "/api/admin/language-tracks", None, "languages"),
    ("post", "/api/admin/language-tracks/999999/en/approve", None, "languages"),
    ("get", "/api/admin/maajem/unanswered", None, "maajem_view"),
    ("patch", "/api/admin/maajem/reports/999999", {"status": "resolved"}, "maajem_edit"),
    ("get", "/api/admin/staff", None, "staff"),
    ("post", "/api/admin/staff", {"email": "x@test.invalid", "name": "x", "role": "editor"}, "staff"),
    ("get", "/api/admin/health", None, "health_view"),
    ("post", "/api/admin/health/database/note", {"note": "n"}, "health_edit"),
]


@pytest.mark.parametrize("role", ROLES)
def test_role_matrix(role, as_):
    c = as_(role)
    for method, path, body, cap in MATRIX:
        if path == "/api/admin/staff" and method == "post":
            body = {**body, "email": f"x-{role}@test.invalid"}
        r = getattr(c, method)(path, **({"json": body} if body is not None else {}))
        allowed = role in auth.CAN[cap]
        assert (r.status_code == 403) is (not allowed), (role, path, r.status_code, r.text)
        if not allowed:
            assert r.json()["detail"] == {"code": "forbidden", "message": "غير مصرّح"}


def test_publish_requires_checklist_then_visitor_sees_it(as_, client, adb):
    ed, rev, adm = as_("editor"), as_("translation_reviewer"), as_("admin")
    lid = ed.post("/api/admin/lectures", json={"title_ar": "محاضرة اختبار النشر", "duration_seconds": 60}).json()["id"]
    r = adm.post(f"/api/admin/lectures/{lid}/publish")
    assert r.status_code == 409 and not any(c["ok"] for c in r.json()["detail"]["checklist"] if c["key"] != "no_example")
    assert ed.post(f"/api/admin/lectures/{lid}/publish").status_code == 403  # editors never publish

    assert ed.put(f"/api/admin/lectures/{lid}/media", json=[{"type": "video", "source": "url", "url": "javascript:alert(1)"}]).status_code == 422
    assert ed.put(f"/api/admin/lectures/{lid}/media", json=[{"type": "video", "source": "url", "url": "https://media.test.invalid/a.mp4"}]).status_code == 200
    segs = [{"start_ms": 0, "end_ms": 5000, "speaker_label": "spk:0", "text": "مقطع أول"},
            {"start_ms": 5000, "end_ms": 9000, "speaker_label": "spk_2", "text": "قال الله تعالى في كتابه"}]
    out = ed.put(f"/api/admin/lectures/{lid}/transcript", json=segs).json()
    assert [s["speaker_label"] for s in out] == ["الشيخ", "السائل"]  # never spk:0
    assert [s["contains_quran_flag"] for s in out] == [False, True] and out[1]["text"] == "قال الله تعالى في كتابه"
    pts = [{"text": f"نقطة {i}", "start_ms": i * 1000} for i in range(3)]
    assert ed.put(f"/api/admin/lectures/{lid}/zubda", json={"status": "reviewed", "points": pts[:2]}).status_code == 422
    assert ed.put(f"/api/admin/lectures/{lid}/zubda", json={"status": "reviewed", "points": [*pts[:2], {"text": "خارج", "start_ms": 120_000}]}).status_code == 422
    assert ed.put(f"/api/admin/lectures/{lid}/zubda", json={"status": "published", "points": pts}).status_code == 403
    assert ed.put(f"/api/admin/lectures/{lid}/zubda", json={"status": "reviewed", "points": pts}).status_code == 200
    assert ed.post(f"/api/admin/lectures/{lid}/submit-review").json()["status"] == "in_review"

    left = [c["key"] for c in adm.post(f"/api/admin/lectures/{lid}/publish").json()["detail"]["checklist"] if not c["ok"]]
    assert left == ["captions_ar"]
    queue = rev.get("/api/admin/language-tracks", params={"lecture_id": lid}).json()
    assert [(x["code"], x["overall"]) for x in queue] == [("ar", "in_review")]  # one row per lecture × language
    assert rev.post(f"/api/admin/language-tracks/{lid}/ar/approve").json()["overall"] == "approved"

    assert client.get(f"/api/lectures/{lid}").status_code == 404  # not yet visible
    assert adm.post(f"/api/admin/lectures/{lid}/publish").json()["status"] == "published"
    pub = client.get(f"/api/lectures/{lid}").json()
    assert pub["zubda_published"] and [x["code"] for x in pub["language_tracks"]] == ["ar"]
    assert len(client.get(f"/api/lectures/{lid}/transcript").json()["segments"]) == 2

    with adb() as db:
        acts = db.execute(select(AuditLog.action, AuditLog.actor_id).where(AuditLog.entity == "lecture", AuditLog.entity_id == str(lid))).all()
    names = [a for a, _ in acts]
    for a in ("lecture.create", "lecture.media", "lecture.transcript", "lecture.zubda", "lecture.submit_review", "track.approve", "lecture.publish"):
        assert a in names
    assert all(actor for _, actor in acts)


def test_example_lecture_cannot_be_published(as_):
    adm = as_("admin")
    lid = adm.post("/api/admin/lectures", json={"title_ar": "مثال", "is_example": True}).json()["id"]
    r = adm.post(f"/api/admin/lectures/{lid}/publish")
    assert r.status_code == 409 and {"key": "no_example", "ok": False} in r.json()["detail"]["checklist"]


def test_youtube_id_not_reused_across_lectures(as_):
    ed = as_("editor")
    a, b = (ed.post("/api/admin/lectures", json={"title_ar": f"يوتيوب {i}"}).json()["id"] for i in (1, 2))
    m = [{"type": "video", "source": "youtube", "url": "https://www.youtube.com/watch?v=abcdefghijk"}]
    assert ed.put(f"/api/admin/lectures/{a}/media", json=m).status_code == 200
    assert ed.put(f"/api/admin/lectures/{b}/media", json=m).status_code == 409


def test_staff_create_disable_and_logout_revoke(as_, users):
    adm = as_("admin")
    r = adm.post("/api/admin/staff", json={"email": "new.editor@test.invalid", "name": "محرر جديد", "role": "editor"})
    assert r.status_code == 201
    tmp, uid = r.json()["temporary_password"], r.json()["id"]
    c = TestClient(app, base_url="https://testserver")
    assert c.post("/api/admin/auth/login", json={"email": "new.editor@test.invalid", "password": tmp}).status_code == 200
    assert c.get("/api/admin/auth/me").status_code == 200
    assert adm.patch(f"/api/admin/staff/{uid}", json={"status": "disabled"}).status_code == 200
    assert c.get("/api/admin/auth/me").status_code == 401  # sessions revoked server-side
    me = adm.get("/api/admin/auth/me").json()["user"]["id"]
    assert adm.patch(f"/api/admin/staff/{me}", json={"role": "editor"}).status_code == 409

    v = login("presidency_viewer", users)
    old = v.cookies.get(auth.COOKIE)
    assert v.post("/api/admin/auth/logout").status_code == 204
    again = TestClient(app, base_url="https://testserver", cookies={auth.COOKIE: old})
    assert again.get("/api/admin/auth/me").status_code == 401


def test_transcript_import_vtt(as_):
    ed = as_("editor")
    lid = ed.post("/api/admin/lectures", json={"title_ar": "استيراد"}).json()["id"]
    vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.500\n<v spk:1>مرحباً</v>\n\n00:03.500 --> 00:06.000\nسطر ثانٍ\n"
    r = ed.post(f"/api/admin/lectures/{lid}/transcript/import", files={"file": ("a.vtt", vtt.encode(), "text/vtt")})
    assert r.status_code == 200, r.text
    assert [(s["start_ms"], s["end_ms"], s["speaker_label"]) for s in r.json()] == [(1000, 3500, "المترجم"), (3500, 6000, None)]
    txt = "00:00 أول\nتكملة\n00:10 ثانٍ\n"
    r = ed.post(f"/api/admin/lectures/{lid}/transcript/import", files={"file": ("a.txt", txt.encode(), "text/plain")})
    assert [s["text"] for s in r.json()] == ["أول تكملة", "ثانٍ"]
    assert ed.post(f"/api/admin/lectures/{lid}/transcript/import", files={"file": ("a.exe", b"x", "x")}).status_code == 415
