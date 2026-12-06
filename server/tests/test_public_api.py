from datetime import datetime, timedelta, timezone


def test_home_has_next_hero_and_example_flags(client):
    r = client.get("/api/home").json()
    assert r["hero"]["kind"] == "next"  # seed has no live stream URL
    assert r["latest"] and all(x["is_example"] for x in r["latest"])
    assert all(x["scheduled_at"] <= datetime.now(timezone.utc).isoformat() for x in r["latest"])
    assert len(r["topics"]) == 6 and len(r["clips"]) == 2


def test_lectures_hide_drafts_and_paginate(client):
    r = client.get("/api/lectures", params={"page_size": 4}).json()
    assert r["total"] == 9  # 10 seeded, 1 draft
    assert len(r["items"]) == 4
    assert r["items"][0]["scheduled_at"] >= r["items"][1]["scheduled_at"]
    assert client.get("/api/lectures", params={"page": 3, "page_size": 4}).json()["items"].__len__() == 1


def test_lecture_filters_and_arabic_search(client):
    assert client.get("/api/lectures", params={"topic": "fiqh"}).json()["total"] == 1  # the second fiqh one is a draft
    assert client.get("/api/lectures", params={"place": "madinah"}).json()["total"] == 4
    # «فِقه» with tashkeel and «محاضره» with ه still match
    assert client.get("/api/lectures", params={"q": "مُحاضره في فِقه"}).json()["total"] == 1
    en = client.get("/api/lectures", params={"lang": "en"}).json()
    assert en["total"] == 3 and all("en" in x["languages"] for x in en["items"])
    assert client.get("/api/lectures", params={"lang": "ur"}).json()["total"] == 0  # in review → hidden


def test_lecture_detail_transcript_captions(client):
    first = client.get("/api/home").json()["latest"][0]  # lecture 1: zubda, ar+en, ur in review
    d = client.get(f"/api/lectures/{first['id']}").json()
    assert {m["type"] for m in d["media"]} == {"video", "audio"} and d["poster_url"].endswith(".jpg")
    assert d["is_example"] and d["zubda_published"] and d["duration_seconds"] == 90
    assert d["dubbing"] == [{"code": "en", "url": "/examples/example-dub-en.m4a", "offset_ms": 0}]
    assert {x["code"] for x in d["language_tracks"]} == {"ar", "en"}  # ur not published
    t = client.get(f"/api/lectures/{d['id']}/transcript", params={"lang": "en"}).json()
    assert len(t["segments"]) == 15 and t["segments"][-1]["end_ms"] <= 90_000  # aligned to the 90s example media
    v = client.get(f"/api/lectures/{d['id']}/captions/en.vtt")
    assert v.headers["content-type"].startswith("text/vtt") and v.text.startswith("WEBVTT\n\n00:00:00.000 --> ")
    assert client.get(f"/api/lectures/{d['id']}/transcript", params={"lang": "ur"}).status_code == 404
    assert client.get(f"/api/lectures/{d['id']}/zubda").json()["points"]
    assert client.get(f"/api/lectures/{d['id']}/quiz").json()["questions"]


def test_draft_lecture_is_404(client):
    ids = {x["id"] for x in client.get("/api/lectures", params={"page_size": 100}).json()["items"]}
    draft = next(i for i in range(1, 12) if i not in ids)
    assert client.get(f"/api/lectures/{draft}").status_code == 404


def test_schedule_and_ics(client):
    # midnight yesterday: the seed puts yesterday's lecture at 13:00 or 17:00, so the window must not depend on the hour
    start = (datetime.now(timezone.utc) - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    s = client.get("/api/schedule", params={"from": start.isoformat(), "to": (start + timedelta(days=7)).isoformat()}).json()
    assert len(s) == 4 and s == sorted(s, key=lambda x: x["starts_at"])
    ics = client.get(f"/api/schedule/{s[-1]['lecture']['id']}.ics")
    assert ics.status_code == 200 and "BEGIN:VEVENT" in ics.text and "(مثال)" in ics.text


def test_sheikhs_search_languages_clips(client):
    sh = client.get("/api/sheikhs").json()
    assert len(sh) == 4 and all(x["is_example"] and "(مثال)" in x["name_ar"] for x in sh)
    assert client.get(f"/api/sheikhs/{sh[0]['id']}").json()["lectures"]
    g = client.get("/api/search", params={"q": "الشيخ"}).json()
    assert len(g["sheikhs"]) == 4
    langs = client.get("/api/languages").json()
    assert [x["code"] for x in langs["ui"]] == ["ar", "en", "ur", "id", "tr", "fr"]
    assert {x["code"] for x in langs["captions"]} == {"ar", "en"} and [x["code"] for x in langs["dubbing"]] == ["en"]
    clip = client.get("/api/home").json()["clips"][0]
    assert client.get(f"/api/clips/{clip['id']}").json()["is_example"]
    assert client.get("/api/clips/9999").status_code == 404
    assert client.get("/api/nope").status_code == 404


def test_media_only_on_two_lectures_and_unpublished_dubbing_hidden(client):
    items = client.get("/api/lectures", params={"page_size": 100}).json()["items"]
    details = [client.get(f"/api/lectures/{x['id']}").json() for x in items]
    with_media = [d for d in details if d["media"]]
    assert len(with_media) == 2  # the rest show the poster state
    audio_only = next(d for d in with_media if not d["dubbing"])
    assert [m["type"] for m in audio_only["media"]] == ["audio"] and audio_only["dubbing"] == []
    assert all(d["dubbing"] == [] for d in details if d not in with_media)
    assert all(c.get("end_ms", c["start_ms"]) <= 90_000 for d in with_media for c in d["chapters"] + d["clips"])


def test_schedule_filters_and_ics_variants(client):
    start = (datetime.now(timezone.utc) - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    win = {"from": start.isoformat(), "to": (start + timedelta(days=7)).isoformat()}
    allv = client.get("/api/schedule", params=win).json()
    sh = allv[0]["lecture"]["sheikh"]["id"]
    mine = client.get("/api/schedule", params={**win, "sheikh": sh}).json()
    assert mine and all(x["lecture"]["sheikh"]["id"] == sh for x in mine)
    assert all(x["lecture"]["place"]["mosque"] == "madinah" for x in client.get("/api/schedule", params={**win, "place": "madinah"}).json())
    assert all("en" in x["lecture"]["languages"] for x in client.get("/api/schedule", params={**win, "lang": "en"}).json())
    one = client.get(f"/api/schedule/slot/{allv[0]['id']}.ics")
    assert one.status_code == 200 and one.text.count("BEGIN:VEVENT") == 1
    assert client.get("/api/schedule/slot/99999.ics").status_code == 404
    whole = client.get("/api/schedule.ics", params=win)
    assert whole.text.startswith("BEGIN:VCALENDAR") and whole.text.count("BEGIN:VEVENT") == len(allv)


def test_security_headers_and_head(client):
    r = client.get("/api/health")
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert "referrer-policy" in r.headers
    assert client.head("/api/health").status_code == 200
