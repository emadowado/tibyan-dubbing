"""Feature switches (old «لوحة الخدمات والتشغيل», admin prompt §7.4) and the visitor-readable config. Kept apart from the
admin modules so the visitor APIs (معاجم, quiz) can read a flag without importing the admin layer."""
import os
import time

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import FeatureSwitch

public = APIRouter(prefix="/api/public")

# key → (old id, Arabic name, English name, default, linked visitor feature or None). Defaults as in the old list.
SWITCHES: dict[str, tuple[str, str, str, bool, str | None]] = {
    "digital_archive": ("s1", "الأرشيف الرقمي", "Digital archive", True, None),
    "live_translation": ("s2", "الترجمة الفورية", "Live translation", True, None),
    "meanings_tafsir": ("s3", "توضيح المعاني (تفسير)", "Meanings (tafsir)", True, None),
    "short_quizzes": ("s4", "الاختبارات القصيرة", "Short quizzes", True, "lecture_quiz"),
    "maajem_chat": ("s5", "معاجم (مساعد المنصة)", "Maajem (platform assistant)", True, "maajem"),
    "vehicle_mode": ("s6", "وضع المركبة", "Vehicle mode", True, None),
    "neuro_safe_mode": ("s7", "وضع الأمان العصبي", "Neuro-safe mode", True, None),
    "dyslexia_mode": ("s8", "عسر القراءة", "Dyslexia mode", False, None),
    "text_to_speech": ("s9", "تحويل النص لصوت", "Text to speech", True, None),
    "cumulative_tracking": ("s10", "التتبع التراكمي", "Cumulative tracking", True, None),
    "smart_summaries": ("s12", "الملخصات الذكية", "Smart summaries", False, None),
    "semantic_keyword_analysis": ("s14", "تحليل الكلمات الدلالية", "Semantic keyword analysis", True, None),
}
_cache: dict = {"at": 0.0, "value": None}


def switch_states(db: Session) -> dict[str, FeatureSwitch | None]:
    rows = {r.key: r for r in db.scalars(select(FeatureSwitch))}
    return {k: rows.get(k) for k in SWITCHES}


def enabled(db: Session, key: str) -> bool:
    """Is a switch on (cached ≤60s per process, the same window the visitor config uses)."""
    return public_config_values(db)["switches"].get(key, True)


def public_config_values(db: Session) -> dict:
    if _cache["value"] is not None and time.monotonic() - _cache["at"] < 60:
        return _cache["value"]
    st = switch_states(db)
    v = {"switches": {k: (st[k].enabled if st[k] else SWITCHES[k][3]) for k in SWITCHES},
         "telemetry": os.environ.get("TIBYAN_TELEMETRY", "").strip().lower() == "true"}
    _cache.update(at=time.monotonic(), value=v)
    return v


@public.get("/config")
def public_config(response: Response, db: Session = Depends(get_db)):
    """Visitor-readable flags only: nothing sensitive (no keys, no URLs, no staff data)."""
    response.headers["Cache-Control"] = "public, max-age=60"
    return public_config_values(db)


