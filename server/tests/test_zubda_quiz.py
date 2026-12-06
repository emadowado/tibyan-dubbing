from types import SimpleNamespace as NS

from app.api import quiz_questions, ts_ok, zubda_points
from app.db import get_db
from app.main import app
from app.models import Quiz, Zubda

LEC = NS(duration_seconds=90)


def first_id(client):
    return client.get("/api/home").json()["latest"][0]["id"]


def test_zubda_published_only_with_cache_headers(client):
    i = first_id(client)
    r = client.get(f"/api/lectures/{i}/zubda")
    d = r.json()
    assert 3 <= len(d["points"]) <= 7 and d["is_example"] and d["terms"] and "reviewer" in d
    assert all(0 <= p["start_ms"] <= 90_000 for p in d["points"])
    assert "max-age" in r.headers["cache-control"] and r.headers["etag"]
    assert client.get(f"/api/lectures/{i}/zubda", headers={"If-None-Match": r.headers["etag"]}).status_code == 304
    other = i + 1  # no zubda and no quiz seeded
    assert client.get(f"/api/lectures/{other}/zubda").status_code == 404
    assert client.get(f"/api/lectures/{other}/quiz").status_code == 404
    assert client.get(f"/api/lectures/{other}").json()["zubda_published"] is False


def test_unpublished_zubda_and_quiz_hidden(client):
    i = first_id(client)
    db = next(app.dependency_overrides[get_db]())
    z = db.query(Zubda).filter_by(lecture_id=i).one()
    qz = db.query(Quiz).filter_by(lecture_id=i).one()
    try:
        qz.status = "reviewed"
        db.commit()
        assert client.get(f"/api/lectures/{i}/quiz").status_code == 404
        qz.status, z.status = "published", "draft"
        db.commit()
        assert client.get(f"/api/lectures/{i}/zubda").status_code == 404
        assert client.get(f"/api/lectures/{i}/quiz").status_code == 404  # quiz is tied to a published zubda
        assert client.get(f"/api/lectures/{i}").json()["quiz_published"] is False
    finally:
        z.status = qz.status = "published"
        db.commit()
        db.close()


def test_points_need_timestamp_inside_lecture():
    pts = [NS(text="a", start_ms=0), NS(text="b", start_ms=90_000), NS(text="c", start_ms=90_001), NS(text="d", start_ms=-1), NS(text="e", start_ms=None)]
    assert [p.text for p in zubda_points(NS(points=pts), LEC)] == ["a", "b"]
    assert ts_ok(5, NS(duration_seconds=None)) and not ts_ok(None, LEC)


def test_quiz_shape(client):
    d = client.get(f"/api/lectures/{first_id(client)}/quiz").json()
    assert d["is_example"] and 3 <= len(d["questions"]) <= 5
    for q in d["questions"]:
        assert len(q["options"]) >= 2 and sum(o["is_correct"] for o in q["options"]) == 1 and 0 <= q["source_start_ms"] <= 90_000
    bad = NS(questions=[NS(options=[NS(is_correct=True)], source_start_ms=0), NS(options=[NS(is_correct=True), NS(is_correct=True)], source_start_ms=0)])
    assert quiz_questions(bad, LEC) == []
