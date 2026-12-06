"""Dubbing pipeline, Quran matcher, privacy log, and staff dashboards."""
import os
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import auth
from app.dubbing import catalog, media, pipeline, providers, quran, stats
from app.dubbing.providers import parse_translation_json
from app.main import app
from app.models import DubQuestion, StaffUser

os.environ["DUB_SYNC"] = "1"
PW = "dub-test-pass-ok"


@pytest.fixture(autouse=True)
def offline_voices(monkeypatch):
    monkeypatch.setattr(catalog, "_fetch_voices", lambda: None)
    catalog._cache = None
    catalog._cache_at = 0
    auth.throttle.fails.clear()


@pytest.fixture
def admin(client, Session):
    with Session() as db:
        if not db.scalar(select(StaffUser).where(StaffUser.email == "dub-admin@test.invalid")):
            db.add(StaffUser(email="dub-admin@test.invalid", name="Dub Admin", role="admin", status="active", password_hash=auth.hash_password(PW)))
            db.commit()
    c = TestClient(app, base_url="https://testserver")
    r = c.post("/api/admin/auth/login", json={"email": "dub-admin@test.invalid", "password": PW})
    assert r.status_code == 200, r.text
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return c


def _wav(path: Path, seconds: float = 0.4) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "w") as fh:
        fh.setnchannels(1)
        fh.setsampwidth(2)
        fh.setframerate(16000)
        fh.writeframes(b"\x00\x00" * int(16000 * seconds))


def test_quran_matcher_cases():
    verses = quran.load()
    assert len(verses) == 6236
    ikhlas = " ".join(v.ar for v in verses if v.surah == 112)
    hit = quran.match(ikhlas)
    assert hit and hit.level == "confident" and hit.ref == "112:1-4"
    assert hit.uthmani == ikhlas
    assert "Pickthall" not in (hit.meaning("en") or "")
    assert "Allah" in (hit.meaning("en") or "")
    assert hit.credit("en")
    bare = quran.normalize(ikhlas)
    assert quran.match(bare).level == "confident"
    one = next(v for v in verses if v.surah == 112 and v.ayah == 1)
    partial = quran.match(one.ar + " ثم استأنف الشيخ الكلام عن الدرس")
    assert partial and partial.level == "confident" and partial.ref == "112:1"
    kursi = next(v.ar for v in verses if v.surah == 2 and v.ayah == 255)
    assert quran.match(kursi).ref == "2:255"
    two = [v.ar for v in verses if v.surah == 2 and v.ayah in (255, 256)]
    assert quran.match(" ".join(two)).ayah_end == 256
    assert quran.match("الله أكبر والله الحمد في هذا المجلس") is None
    # Twenty verses from different surahs, diacritics stripped, must match themselves.
    sample = [v for v in verses if v.ayah == 1 and len(v.words) >= 4][:20]
    assert len(sample) >= 20
    for verse in sample:
        got = quran.match(quran.normalize(verse.ar))
        assert got and got.level == "confident" and got.surah == verse.surah and got.ayah_start == verse.ayah


def test_ssrf_and_hallucination_and_spans():
    with pytest.raises(Exception):
        media.check_url("file:///etc/passwd")
    with pytest.raises(Exception):
        media.check_url("http://127.0.0.1/secret")
    with pytest.raises(Exception):
        media.check_url("http://169.254.169.254/latest")
    assert media.youtube_id("https://youtu.be/abcdefghijk") == "abcdefghijk"
    assert media.youtube_id("https://www.youtube.com/live/abcdefghijk") == "abcdefghijk"
    assert media.is_hallucination("شكراً للمشاهدة")
    assert not media.is_hallucination("الصلاة عماد الدين")
    spans = media.speech_spans([(1.0, 1.4), (30.0, 31.0)], 40)
    assert spans and all(b - a <= 24.1 for a, b in spans)
    vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nالسلام عليكم\n\n00:00:03.200 --> 00:00:05.000\nورحمة الله.\n"
    cues = media.parse_vtt(vtt)
    assert len(cues) == 1 and cues[0][2].startswith("السلام")
    raw = '{"lines":[{"i":1,"t":"b"},{"i":0,"t":"a"}]}'
    assert parse_translation_json(raw, 2) == ["a", "b"]
    assert parse_translation_json('{"lines":[{"i":0,"t":"only"}]}', 2) is None


def test_text_job_labels_quran_and_cache(client, monkeypatch, tmp_path):
    calls = {"tr": 0, "tts": 0}

    def tr(lines, lang):
        calls["tr"] += 1
        assert all("قل هو الله" not in ln for ln in lines)
        return [f"({lang}) {ln}" for ln in lines], "test", False

    def synth(text, lang, voice, dest: Path):
        calls["tts"] += 1
        _wav(dest)
        return "server"

    monkeypatch.setattr(providers, "translate_lines", tr)
    monkeypatch.setattr(providers, "synthesize", synth)
    monkeypatch.setenv("CACHE_DIR", str(tmp_path))
    verses = quran.load()
    ikhlas = " ".join(v.ar for v in verses if v.surah == 112)
    speech = "الصلاة عماد الدين وهي الركن الثاني."
    r = client.post("/api/dub/jobs", json={"text": f"{ikhlas}\n{speech}", "lang": "en"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "ready"
    assert body["labels"]["mt_ar"]
    kinds = [c["kind"] for c in body["cues"]]
    assert "quran" in kinds and "speech" in kinds
    quran_cue = next(c for c in body["cues"] if c["kind"] == "quran")
    assert quran_cue["quran"]["verified"] is True and quran_cue["quran"]["ref"] == "112:1-4"
    assert quran_cue["audio_url"] is None and quran_cue["duck"] is False
    assert "Allah" in quran_cue["text"]
    speech_cue = next(c for c in body["cues"] if c["kind"] == "speech")
    assert speech_cue["text"].startswith("(en)") and speech_cue["mt"] is True
    assert speech_cue["audio_url"]
    audio = client.get(speech_cue["audio_url"])
    assert audio.status_code == 200 and len(audio.content) > 100
    again = client.post("/api/dub/jobs", json={"text": f"{ikhlas}\n{speech}", "lang": "en"})
    assert again.json()["id"] == body["id"]
    assert calls["tr"] == 1 and calls["tts"] == 1
    ur = client.post("/api/dub/jobs", json={"text": f"{ikhlas}\n{speech}", "lang": "ur"})
    assert ur.status_code == 200 and ur.json()["rtl"] is True
    assert calls["tr"] == 2  # new language reuses the transcript
    bad = client.post("/api/dub/jobs", json={"url": "http://127.0.0.1/video.mp4", "lang": "en"})
    assert bad.status_code == 400 and bad.json()["detail"]["code"] == "blocked_url"
    file_url = client.post("/api/dub/jobs", json={"url": "file:///tmp/a.mp4", "lang": "en"})
    assert file_url.status_code == 400


def test_mock_is_labelled_and_real_text_is_kept(client, monkeypatch, tmp_path):
    monkeypatch.setenv("CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(providers, "groq_key", lambda: "")
    monkeypatch.setattr(providers, "translate_lines", lambda lines, lang: ([f"({lang}) {ln}" for ln in lines], "test", False))
    monkeypatch.setattr(providers, "synthesize", lambda text, lang, voice, dest: (_wav(dest), "server")[1])
    r = client.post("/api/dub/jobs", json={"text": "نص قصير للتجربة.", "lang": "en", "mock": False})
    assert r.status_code == 200, r.text
    assert r.json()["mock"] is False
    assert "ليس هذا نص الدرس" not in r.json()["cues"][0]["ar"]
    job = client.post("/api/dub/jobs", json={"url": "https://example.com/lecture-audio.mp3", "lang": "fr", "mock": True})
    assert job.status_code == 200, job.text
    data = job.json()
    assert data["mock"] is True and data["cues"][0]["origin"] == "mock"
    assert "ليس هذا نص الدرس" in data["cues"][0]["ar"]
    assert "Example" not in data["cues"][0]["ar"]


def test_health_has_no_secrets(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    text = r.text.lower()
    assert "gsk_" not in text and "password" not in text and "bearer" not in text
    body = r.json()
    assert body["status"] == "ok"
    assert "stt_budget" in body and "remaining_s" in body["stt_budget"]
    assert body["quran_verses"] == 6236


def test_questions_dashboard_auth_filters_csv_and_demo(client, admin, Session, monkeypatch):
    assert client.get("/api/admin/dubbing").status_code == 401
    q1 = client.post("/api/dub/questions", json={"text": "ما حكم تأخير الصلاة؟", "lang": "ar"})
    q2 = client.post("/api/dub/questions", json={"text": "ما حكم تأخير الصلاة", "lang": "ar"})
    q3 = client.post("/api/dub/questions", json={"text": "هل ذُكر الوضوء في الدرس؟", "lang": "ar"})
    assert q1.json()["received"] is True and set(q1.json()) == {"id", "received"}
    dash = admin.get("/api/admin/dubbing?period=today")
    assert dash.status_code == 200
    body = dash.json()
    assert body["demo"] is False
    assert body["questions"]["asked"] >= 3
    assert body["questions"]["unanswered"] >= 3
    assert body["questions"]["most_asked"]
    top = body["questions"]["most_asked"][0]
    assert top["count"] >= 2
    ans = admin.post(f"/api/admin/dubbing/questions/{q1.json()['id']}/answer", json={"answer": "يُراجع نص الدرس.", "citation": "الدرس نفسه"})
    assert ans.status_code == 200
    listed = admin.get("/api/admin/dubbing/questions?status=unanswered").json()["rows"]
    assert all(row["id"] != q1.json()["id"] for row in listed)
    answered = admin.get("/api/admin/dubbing/questions?status=answered").json()["rows"]
    assert any(row["answer"] == "يُراجع نص الدرس." and row["citation"] == "الدرس نفسه" for row in answered)
    # Date range that excludes today hides the questions.
    old = admin.get("/api/admin/dubbing?period=custom&start=2020-01-01&end=2020-01-02")
    assert old.json()["questions"]["asked"] == 0
    assert old.json()["empty"] is True
    csv = admin.get("/api/admin/dubbing/export.csv?kind=questions&period=today")
    assert csv.status_code == 200 and "ما حكم" in csv.text
    assert "password" not in csv.text.lower() and "@" not in csv.text
    # Demo toggle: off hides example rows; on shows them only when the env allows it.
    with Session() as db:
        stats.seed_demo(db)
    hidden = admin.get("/api/admin/dubbing?period=30d&demo=1").json()
    assert hidden["demo"] is False
    assert all("تجريبي" not in (row.get("title") or "") for row in hidden["lectures"])
    monkeypatch.setenv("DEMO_DATA_ENABLED", "true")
    shown = admin.get("/api/admin/dubbing?period=30d&demo=1").json()
    assert shown["demo"] is True and shown["demo_available"] is True
    assert any(row["example"] for row in shown["lectures"])
    off = admin.get("/api/admin/dubbing?period=30d&demo=0").json()
    assert off["demo"] is False
    assert all("درس تجريبي" not in (row.get("title") or "") for row in off["lectures"])
    # A mocked failure degrades that language's health.
    from app.models import DubEvent
    with Session() as db:
        db.add(DubEvent(type="dub_job", lang="en", status="failed", error_code="stt_quota"))
        db.add(DubEvent(type="dub_job", lang="en", status="failed", error_code="tts_failed"))
        db.commit()
    health = admin.get("/api/admin/dubbing?period=today&lang=en").json()
    row = next(h for h in health["health"] if h["lang"] == "en")
    assert row["status"] in ("degraded", "down")
    assert row["fail"] >= 2
    no_csrf = TestClient(app, base_url="https://testserver")
    no_csrf.cookies.update(admin.cookies)
    assert no_csrf.post("/api/admin/dubbing/questions/1/answer", json={"answer": "x"}).status_code == 403
