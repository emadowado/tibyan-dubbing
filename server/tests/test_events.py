"""POST /api/events: anonymous, validated, rate-limited, stored in view_event."""
from sqlalchemy import func, select

from app import events_api
from app.models import ViewEvent


def count(Session, event):
    with Session() as db:
        return db.scalar(select(func.count()).select_from(ViewEvent).where(ViewEvent.event == event, ViewEvent.is_example.is_(False)))


def test_play_and_language_events_stored(client, Session):
    lid = client.get("/api/lectures").json()["items"][0]["id"]
    before = (count(Session, "play"), count(Session, "caption_lang"), count(Session, "dub_lang"))
    assert client.post("/api/events", json={"lecture_id": lid, "type": "play", "device_id": "abcdefgh1234"}).status_code == 204
    assert client.post("/api/events", json={"lecture_id": lid, "type": "caption_select", "lang": "en"}).status_code == 204
    assert client.post("/api/events", json={"lecture_id": lid, "type": "dubbing_select", "lang": "en"}).status_code == 204
    assert (count(Session, "play"), count(Session, "caption_lang"), count(Session, "dub_lang")) == (before[0] + 1, before[1] + 1, before[2] + 1)


def test_validation(client):
    lid = client.get("/api/lectures").json()["items"][0]["id"]
    assert client.post("/api/events", json={"lecture_id": lid, "type": "bogus"}).status_code == 422
    assert client.post("/api/events", json={"lecture_id": lid, "type": "caption_select"}).status_code == 422  # lang required
    assert client.post("/api/events", json={"lecture_id": lid, "type": "caption_select", "lang": "zz"}).status_code == 422
    assert client.post("/api/events", json={"lecture_id": lid, "type": "play", "device_id": "not valid!!"}).status_code == 422
    assert client.post("/api/events", json={"lecture_id": 999999, "type": "play"}).status_code == 404


def test_rate_limited(client, monkeypatch):
    monkeypatch.setattr(events_api.EventLimiter, "limit", staticmethod(lambda: 2))
    lid = client.get("/api/lectures").json()["items"][0]["id"]
    h = {"x-forwarded-for": "203.0.113.9"}
    codes = [client.post("/api/events", json={"lecture_id": lid, "type": "audio_only"}, headers=h).status_code for _ in range(3)]
    assert codes == [204, 204, 429]
