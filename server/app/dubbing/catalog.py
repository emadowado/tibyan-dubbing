"""Target languages and edge-tts voice preferences.

The voice map is built from edge_tts.list_voices() when the network allows,
and falls back to the preference list so /api/dub/languages still answers offline.
"""
from __future__ import annotations

import asyncio
import logging
import threading
import time

log = logging.getLogger("tibyan.dub")

RTL = frozenset({"ar", "ur", "fa", "ps", "sd", "ug", "ckb", "ku", "he", "yi", "prs"})

# code, native, arabic name, tier (1 dub+subs required, 2 dub where a voice exists, 3 subs only)
_LANGS: list[tuple[str, str, str, int]] = [
    ("en", "English", "الإنجليزية", 1),
    ("ur", "اردو", "الأردية", 1),
    ("id", "Bahasa Indonesia", "الإندونيسية", 1),
    ("tr", "Türkçe", "التركية", 1),
    ("fa", "فارسی", "الفارسية", 1),
    ("bn", "বাংলা", "البنغالية", 1),
    ("hi", "हिन्दी", "الهندية", 1),
    ("ms", "Bahasa Melayu", "الملايوية", 1),
    ("fr", "Français", "الفرنسية", 1),
    ("ru", "Русский", "الروسية", 1),
    ("fil", "Filipino", "الفلبينية", 1),
    ("sw", "Kiswahili", "السواحيلية", 2),
    ("ps", "پښتو", "البشتوية", 2),
    ("ta", "தமிழ்", "التاميلية", 2),
    ("ml", "മലയാളം", "الماليالامية", 2),
    ("th", "ไทย", "التايلندية", 2),
    ("vi", "Tiếng Việt", "الفيتنامية", 2),
    ("zh", "中文", "الصينية", 2),
    ("ko", "한국어", "الكورية", 2),
    ("ja", "日本語", "اليابانية", 2),
    ("de", "Deutsch", "الألمانية", 2),
    ("es", "Español", "الإسبانية", 2),
    ("pt", "Português", "البرتغالية", 2),
    ("it", "Italiano", "الإيطالية", 2),
    ("az", "Azərbaycan", "الأذربيجانية", 2),
    ("uz", "Oʻzbek", "الأوزبكية", 2),
    ("kk", "Қазақ", "الكازاخية", 2),
    ("so", "Soomaali", "الصومالية", 2),
    ("am", "አማርኛ", "الأمهرية", 2),
    ("ne", "नेपाली", "النيبالية", 2),
    ("si", "සිංහල", "السنهالية", 2),
    ("my", "မြန်မာ", "البورمية", 2),
    ("km", "ខ្មែរ", "الخميرية", 2),
    ("ar", "العربية", "العربية", 2),
    ("ha", "Hausa", "الهوسا", 3),
    ("yo", "Yorùbá", "اليوربا", 3),
    ("ig", "Igbo", "الإيغبو", 3),
    ("wo", "Wolof", "الولوفية", 3),
    ("ku", "Kurdî", "الكردية", 3),
    ("ckb", "کوردیی ناوەندی", "الكردية السورانية", 3),
    ("ug", "ئۇيغۇرچە", "الأويغورية", 3),
    ("sd", "سنڌي", "السندية", 3),
    ("tg", "Тоҷикӣ", "الطاجيكية", 3),
    ("bo", "བོད་སྐད", "التبتية", 3),
    ("he", "עברית", "العبرية", 3),
    ("nl", "Nederlands", "الهولندية", 3),
    ("pl", "Polski", "البولندية", 3),
    ("uk", "Українська", "الأوكرانية", 3),
    ("ro", "Română", "الرومانية", 3),
    ("el", "Ελληνικά", "اليونانية", 3),
    ("sv", "Svenska", "السويدية", 3),
]

# Ordered male-voice preferences. Resolved against list_voices(); missing ids are skipped.
PREFER: dict[str, list[str]] = {
    "en": ["en-US-AndrewMultilingualNeural", "en-GB-ThomasNeural", "en-US-GuyNeural"],
    "ur": ["ur-PK-AsadNeural"],
    "id": ["id-ID-ArdiNeural"],
    "tr": ["tr-TR-AhmetNeural"],
    "fa": ["fa-IR-FaridNeural"],
    "bn": ["bn-BD-PradeepNeural"],
    "hi": ["hi-IN-MadhurNeural"],
    "ms": ["ms-MY-OsmanNeural"],
    "fr": ["fr-FR-RemyMultilingualNeural", "fr-FR-YvesNeural", "fr-FR-HenriNeural"],
    "ru": ["ru-RU-DmitryNeural"],
    "fil": ["fil-PH-AngeloNeural"],
    "sw": ["sw-TZ-DaudiNeural"],
    "ps": ["ps-AF-GulNawazNeural"],
    "ta": ["ta-IN-ValluvarNeural"],
    "ml": ["ml-IN-MidhunNeural"],
    "th": ["th-TH-NiwatNeural"],
    "vi": ["vi-VN-NamMinhNeural"],
    "zh": ["zh-CN-YunxiNeural", "zh-CN-YunjianNeural"],
    "ko": ["ko-KR-InJoonNeural"],
    "ja": ["ja-JP-KeitaNeural"],
    "de": ["de-DE-ConradNeural", "de-DE-KillianNeural"],
    "es": ["es-ES-AlvaroNeural"],
    "pt": ["pt-BR-AntonioNeural"],
    "it": ["it-IT-DiegoNeural"],
    "az": ["az-AZ-BabekNeural"],
    "uz": ["uz-UZ-SardorNeural"],
    "kk": ["kk-KZ-DauletNeural"],
    "so": ["so-SO-MuuseNeural"],
    "am": ["am-ET-AmehaNeural"],
    "ne": ["ne-NP-SagarNeural"],
    "si": ["si-LK-SameeraNeural"],
    "my": ["my-MM-ThihaNeural"],
    "km": ["km-KH-PisethNeural"],
    "ar": ["ar-SA-HamedNeural", "ar-EG-ShakirNeural"],
}

_PREFIX = {
    "en": "en-", "ur": "ur-", "id": "id-", "tr": "tr-", "fa": "fa-", "bn": "bn-", "hi": "hi-",
    "ms": "ms-", "fr": "fr-", "ru": "ru-", "fil": "fil-", "sw": "sw-", "ps": "ps-", "ta": "ta-",
    "ml": "ml-", "th": "th-", "vi": "vi-", "zh": "zh-CN", "ko": "ko-", "ja": "ja-", "de": "de-",
    "es": "es-ES", "pt": "pt-", "it": "it-", "az": "az-", "uz": "uz-", "kk": "kk-", "so": "so-",
    "am": "am-", "ne": "ne-", "si": "si-", "my": "my-", "km": "km-", "ar": "ar-SA",
}

_cache: dict | None = None
_cache_at = 0.0
_lock = threading.Lock()


def known(code: str) -> bool:
    return any(row[0] == code for row in _LANGS)


def meta(code: str) -> dict | None:
    for row in _LANGS:
        if row[0] == code:
            return {"code": row[0], "native": row[1], "ar": row[2], "tier": row[3], "rtl": row[0] in RTL}
    return None


def _fetch_voices() -> list[dict] | None:
    try:
        import edge_tts

        async def _load():
            return await asyncio.wait_for(edge_tts.list_voices(), timeout=8)

        return list(asyncio.run(_load()))
    except Exception as exc:  # offline, blocked, or the unofficial client broke
        log.info("edge-tts voice list unavailable (%s)", type(exc).__name__)
        return None


def voice_map(force: bool = False) -> dict[str, dict]:
    """code -> {voice, dub, source} where source is 'listed' or 'preference'."""
    global _cache, _cache_at
    with _lock:
        if _cache is not None and not force and time.time() - _cache_at < 6 * 3600:
            return _cache
        listed = _fetch_voices()
        by_name = {}
        males_by_prefix: dict[str, list[str]] = {}
        if listed:
            for voice in listed:
                name = voice.get("ShortName") or ""
                by_name[name] = voice
                if (voice.get("Gender") or "").lower() == "male":
                    males_by_prefix.setdefault(name.split("-")[0] + "-", []).append(name)
        out: dict[str, dict] = {}
        for code, _native, _ar, tier in _LANGS:
            chosen = None
            source = "none"
            for pref in PREFER.get(code, []):
                if not listed or pref in by_name:
                    # Without a live list, trust only ids we intend to try; synthesis falls back if one is gone.
                    if listed and pref not in by_name:
                        continue
                    chosen = pref
                    source = "listed" if listed else "preference"
                    break
            if listed and not chosen:
                prefix = _PREFIX.get(code, code + "-")
                males = [n for n in by_name if n.startswith(prefix) and (by_name[n].get("Gender") or "").lower() == "male"]
                any_locale = [n for n in by_name if n.startswith(prefix)]
                pool = males or any_locale
                if pool:
                    chosen = sorted(pool)[0]
                    source = "listed"
            dub = bool(chosen) and tier < 3 and code != "ar"
            # Arabic dubbing of a lecture that is already Arabic is not offered (subtitles only).
            if code == "ar":
                dub = False
                chosen = None
            if tier == 3:
                dub = False
                chosen = None
            out[code] = {"voice": chosen, "dub": dub, "source": source if chosen else "none"}
        _cache = out
        _cache_at = time.time()
        return out


def languages() -> list[dict]:
    voices = voice_map()
    rows = []
    for code, native, arabic, tier in _LANGS:
        voice = voices.get(code, {})
        rows.append({
            "code": code,
            "native": native,
            "ar": arabic,
            "tier": tier,
            "rtl": code in RTL,
            "dub": bool(voice.get("dub")),
            "voice": voice.get("voice"),
            "voice_source": voice.get("source") or "none",
        })
    return rows


def pick_voice(code: str) -> str | None:
    return (voice_map().get(code) or {}).get("voice")
