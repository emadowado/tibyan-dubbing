"""POST /api/events (prompt §9.2, admin prompt §7.3): anonymous events for the analytics. Nothing personal is stored:
the device id is a random client-made string used only as part of the rate-limit key; no IP is kept.

play / caption_select / dubbing_select / audio_only are stored as view_event rows (lecture, event, language) as before.
The dashboards' extra signals (complete, zubda_open, clip_open, quiz_result, and a coarse country only when the host
sends one) are taken only when TIBYAN_TELEMETRY=true; complete is a view_event row (per lecture), the rest are aggregated
counters (day, hour, metric, dimension) with no lecture or device attached.
"""
import os
import re
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .api import get_visible
from .db import get_db
from .maajem.api import RateLimiter, client_key
from .models import Language, MetricCounter, ViewEvent

router = APIRouter(prefix="/api")

STORED = {"play": "play", "audio_only": "audio_only", "caption_select": "caption_lang", "dubbing_select": "dub_lang", "complete": "complete"}
TELEMETRY_ONLY = {"complete", "zubda_open", "clip_open", "quiz_result"}
COUNTRY_HEADERS = ("cf-ipcountry", "x-vercel-ip-country", "x-country-code")  # set by a CDN/host in front, never derived from the IP here


class EventLimiter(RateLimiter):
    @staticmethod
    def limit() -> int:
        return 300  # per hour per device+network; a normal listener sends a handful


limiter = EventLimiter()


class EventIn(BaseModel):
    lecture_id: int
    type: Literal["play", "caption_select", "dubbing_select", "audio_only", "complete", "zubda_open", "clip_open", "quiz_result"]
    lang: str | None = None
    device_id: str | None = None
    score: int | None = Field(None, ge=0, le=100)  # quiz_result: percent correct


def telemetry() -> bool:
    return os.environ.get("TIBYAN_TELEMETRY", "").strip().lower() == "true"


def bump(db: Session, metric: str, dimension: str = "", value: int = 1) -> None:
    t = datetime.now(timezone.utc)
    key = dict(day=t.date().isoformat(), hour=t.hour, metric=metric, dimension=dimension, is_example=False)
    row = db.scalar(select(MetricCounter).filter_by(**key))
    if row:
        row.value += value
    else:
        db.add(MetricCounter(**key, value=value))


@router.post("/events", status_code=204)
def post_event(body: EventIn, request: Request, db: Session = Depends(get_db)):
    if body.device_id is not None and not re.fullmatch(r"[A-Za-z0-9_-]{8,64}", body.device_id):
        raise HTTPException(422, "Invalid device id")
    if body.type in TELEMETRY_ONLY and not telemetry():
        return Response(status_code=204)  # accepted and dropped: the flag is off
    retry, _ = limiter.check(f"{client_key(request)}|{body.device_id or ''}")
    if retry:
        return Response(status_code=429, headers={"Retry-After": str(retry)})
    get_visible(db, body.lecture_id)  # 404 for unknown / unpublished lectures
    needs_lang = body.type in ("caption_select", "dubbing_select")
    if needs_lang and not (body.lang and db.scalar(select(Language.code).where(Language.code == body.lang))):
        raise HTTPException(422, "Unknown language")
    if body.type == "quiz_result" and body.score is None:
        raise HTTPException(422, "score required")
    if body.type in STORED:
        db.add(ViewEvent(lecture_id=body.lecture_id, event=STORED[body.type], language_code=body.lang if needs_lang else None))
    elif body.type == "quiz_result":
        bump(db, "quiz_score", value=body.score)
        bump(db, "quiz_count")
    else:
        bump(db, body.type)
    if telemetry() and body.type == "play":
        country = next((request.headers[h] for h in COUNTRY_HEADERS if h in request.headers), "")
        if re.fullmatch(r"[A-Z]{2}", country) and country not in ("XX", "T1"):
            bump(db, "country", country)
    db.commit()
    return Response(status_code=204)
