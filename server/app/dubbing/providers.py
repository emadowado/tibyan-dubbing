"""Speech-to-text, translation, and speech synthesis.

Groq is used only when GROQ_API_KEY is set. It is read at call time and never logged.
Without a key, translation uses deep-translator and speech uses edge-tts.
The mock providers return a fixed labelled sample, never a made-up lecture.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
from pathlib import Path

import httpx

log = logging.getLogger("tibyan.dub")

GROQ = "https://api.groq.com/openai/v1"
WHISPER_PROMPT = "محاضرة دينية من الحرمين الشريفين. الصلاة الزكاة الحج العمرة الطواف السعي السنة الفتوى."
MOCK_AR = "هذا نص تجريبي لأن التعرف على الكلام غير مفعّل. ليس هذا نص الدرس ولا كلام الشيخ."
MOCK_MT = "Example translation — the translator is off. This is not the lecture."

_GOOGLE = {
    "fil": "tl", "zh": "zh-CN", "he": "iw", "prs": "fa", "nb": "no",
}
# MyMemory wants region codes, not the short ISO codes Google accepts.
_MYMEMORY = {
    "ar": "ar-SA", "en": "en-GB", "ur": "ur-PK", "id": "id-ID", "tr": "tr-TR", "fa": "fa-IR",
    "bn": "bn-IN", "hi": "hi-IN", "ms": "ms-MY", "fr": "fr-FR", "ru": "ru-RU", "fil": "fil-PH",
    "sw": "sw-KE", "ps": "ps-PK", "ta": "ta-IN", "ml": "ml-IN", "th": "th-TH", "vi": "vi-VN",
    "zh": "zh-CN", "ko": "ko-KR", "ja": "ja-JP", "de": "de-DE", "es": "es-ES", "pt": "pt-PT",
    "it": "it-IT", "az": "az-AZ", "uz": "uz-UZ", "kk": "kk-KZ", "so": "so-SO", "am": "am-ET",
    "ne": "ne-NP", "si": "si-LK", "my": "my-MM", "km": "km-KH", "ha": "ha-NE", "yo": "yo-NG",
    "ig": "ig-NG", "nl": "nl-NL", "pl": "pl-PL", "uk": "uk-UA", "el": "el-GR", "sv": "sv-SE",
}


class ProviderError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def groq_key() -> str:
    return _env("GROQ_API_KEY")


def stt_provider_name() -> str:
    mode = _env("STT_PROVIDER", "auto").lower() or "auto"
    if mode == "mock":
        return "mock"
    if groq_key() and mode in ("auto", "groq"):
        return "groq"
    if mode == "groq":
        return "off"
    return "captions"


def mt_provider_name() -> str:
    mode = _env("TRANSLATION_PROVIDER", "auto").lower() or "auto"
    if mode == "mock":
        return "mock"
    if mode == "deep-translator":
        return "deep-translator"
    if groq_key():
        return "groq"
    return "deep-translator"


def tts_provider_name() -> str:
    mode = _env("TTS_PROVIDER", "edge-tts").lower() or "edge-tts"
    if mode in ("browser", "mock", "edge-tts"):
        return mode
    return "edge-tts"


def budget_limit() -> float:
    try:
        return float(_env("DAILY_STT_BUDGET_SECONDS", "25000"))
    except ValueError:
        return 25000.0


def transcribe_file(path: Path, offset_ms: int = 0) -> tuple[list[dict], str]:
    """Groq Whisper. Returns (segments, model). Raises ProviderError."""
    if not groq_key():
        raise ProviderError("stt_unavailable")
    model = _env("STT_MODEL", "whisper-large-v3") or "whisper-large-v3"
    fallback = "whisper-large-v3-turbo" if model != "whisper-large-v3-turbo" else "whisper-large-v3"
    last: ProviderError | None = None
    for name in (model, fallback):
        try:
            return _whisper(path, name, offset_ms), name
        except ProviderError as exc:
            last = exc
            if exc.code == "stt_quota":
                raise
            log.info("stt model %s failed (%s)", name, exc.code)
    raise last or ProviderError("stt_failed")


def _whisper(path: Path, model: str, offset_ms: int) -> list[dict]:
    headers = {"Authorization": f"Bearer {groq_key()}"}
    data = {"model": model, "language": "ar", "response_format": "verbose_json", "prompt": WHISPER_PROMPT, "temperature": "0"}
    try:
        with path.open("rb") as fh, httpx.Client(timeout=120) as client:
            resp = client.post(f"{GROQ}/audio/transcriptions", headers=headers, data=data, files={"file": (path.name, fh, "audio/wav")})
    except httpx.HTTPError:
        raise ProviderError("stt_failed") from None
    if resp.status_code == 429:
        raise ProviderError("stt_quota")
    if resp.status_code in (401, 403):
        raise ProviderError("stt_unavailable")
    if resp.status_code >= 500:
        raise ProviderError("stt_failed")
    if resp.status_code >= 400:
        raise ProviderError("stt_failed")
    body = resp.json()
    out = []
    for seg in body.get("segments") or []:
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        start = int(float(seg.get("start") or 0) * 1000) + offset_ms
        end = int(float(seg.get("end") or 0) * 1000) + offset_ms
        if end <= start:
            end = start + 1000
        out.append({"start_ms": start, "end_ms": end, "text": text})
    return out


def translate_lines(lines: list[str], lang: str) -> tuple[list[str], str, bool]:
    """Return (translations, provider, lower_confidence). Never invents extra sentences."""
    if not lines:
        return [], mt_provider_name(), False
    mode = _env("TRANSLATION_PROVIDER", "auto").lower() or "auto"
    if mode == "mock" or _env("STT_PROVIDER").lower() == "mock" and mode == "mock":
        return [MOCK_MT for _ in lines], "mock", True
    if mode == "mock":
        return [MOCK_MT for _ in lines], "mock", True
    errors: list[str] = []
    if mode in ("auto", "groq") and groq_key():
        try:
            return _groq_translate(lines, lang), "groq", False
        except ProviderError as exc:
            errors.append(exc.code)
            log.info("groq translation failed (%s)", exc.code)
            if mode == "groq":
                pass
    fallback = _env("TRANSLATION_FALLBACK", "deep-translator").lower() or "deep-translator"
    if mode == "deep-translator" or fallback in ("deep-translator", "auto", ""):
        try:
            return _deep_translate(lines, lang), "deep-translator", True
        except ProviderError as exc:
            errors.append(exc.code)
    if mode == "mock" or "mock" == fallback:
        return [MOCK_MT for _ in lines], "mock", True
    raise ProviderError(errors[-1] if errors else "translation_failed")


def _groq_translate(lines: list[str], lang: str) -> list[str]:
    model = _env("TRANSLATION_MODEL", "qwen/qwen3.8-27b") or "qwen/qwen3.8-27b"
    numbered = "\n".join(f"{i}. {text}" for i, text in enumerate(lines))
    system = (
        "You translate a sheikh's spoken Arabic into the requested language. "
        "Return JSON {\"lines\":[{\"i\":0,\"t\":\"...\"}]} with exactly one item per input line, same order. "
        "Do not add, explain, or omit content. Keep Allah as Allah. "
        "Keep صلى الله عليه وسلم and رضي الله عنه in the target language's respectful form. "
        "Do not add a hadith grade, a verse number, or a ruling that was not spoken. "
        "Do not translate a Quran verse; those lines are not sent to you."
    )
    payload = {
        "model": model,
        "temperature": 0.15,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": f"Target language code: {lang}\n\n{numbered}"},
        ],
    }
    try:
        resp = httpx.post(
            f"{GROQ}/chat/completions",
            headers={"Authorization": f"Bearer {groq_key()}"},
            json=payload,
            timeout=90,
        )
    except httpx.HTTPError:
        raise ProviderError("translation_failed") from None
    if resp.status_code == 429:
        raise ProviderError("translation_quota")
    if resp.status_code >= 400:
        raise ProviderError("translation_failed")
    content = resp.json()["choices"][0]["message"].get("content") or ""
    parsed = parse_translation_json(content, len(lines))
    if parsed is None:
        raise ProviderError("translation_failed")
    return [_gloss(text, lang, src) for text, src in zip(parsed, lines)]


def parse_translation_json(raw: str, count: int) -> list[str] | None:
    raw = re.sub(r"<think>.*?</think>", "", raw or "", flags=re.S).strip()
    start, end = raw.find("{"), raw.rfind("}")
    if start < 0 or end <= start:
        return None
    import json
    try:
        data = json.loads(raw[start:end + 1])
    except json.JSONDecodeError:
        return None
    rows = data.get("lines")
    if not isinstance(rows, list) or len(rows) != count:
        return None
    by_i: dict[int, str] = {}
    for row in rows:
        if not isinstance(row, dict) or "i" not in row or "t" not in row:
            return None
        try:
            by_i[int(row["i"])] = str(row["t"]).strip()
        except (TypeError, ValueError):
            return None
    if set(by_i) != set(range(count)):
        return None
    return [by_i[i] for i in range(count)]


def _gloss(text: str, lang: str, source: str) -> str:
    if lang == "en" and "الله" in source:
        text = re.sub(r"\bGod\b", "Allah", text)
    return text


def _deep_translate(lines: list[str], lang: str) -> list[str]:
    google_target = _GOOGLE.get(lang, lang)
    memory_source = _MYMEMORY["ar"]
    memory_target = _MYMEMORY.get(lang)
    try:
        from deep_translator import GoogleTranslator, MyMemoryTranslator
    except Exception:
        raise ProviderError("translation_failed") from None
    out: list[str] = []
    for line in lines:
        text = line.strip()
        if not text:
            out.append("")
            continue
        piece = text[:450]
        translated = ""
        for attempt in range(4):
            try:
                translated = GoogleTranslator(source="ar", target=google_target).translate(piece) or ""
            except Exception:
                translated = ""
            if not translated and memory_target:
                try:
                    translated = MyMemoryTranslator(source=memory_source, target=memory_target).translate(piece) or ""
                except Exception:
                    translated = ""
            if translated:
                break
            import time
            time.sleep(1.5 * (attempt + 1))
        if not translated:
            raise ProviderError("translation_failed")
        out.append(translated)
    return [_gloss(text, lang, src) for text, src in zip(out, lines)]


def synthesize(text: str, lang: str, voice: str | None, dest: Path) -> str:
    """Write speech audio. Returns 'server'. Raises ProviderError so the caller can use the browser."""
    mode = tts_provider_name()
    if mode in ("browser", "mock") or not text.strip() or not voice:
        raise ProviderError("tts_browser")
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        import edge_tts
        asyncio.run(edge_tts.Communicate(text, voice).save(str(dest)))
    except Exception as exc:
        log.info("edge-tts failed (%s)", type(exc).__name__)
        raise ProviderError("tts_failed") from None
    if not dest.exists() or dest.stat().st_size < 200:
        raise ProviderError("tts_failed")
    return "server"


def health_providers() -> dict:
    """No secrets. Safe for /api/health."""
    key = bool(groq_key())
    return {
        "stt": {"provider": stt_provider_name(), "configured": key or stt_provider_name() == "captions", "model": _env("STT_MODEL", "whisper-large-v3")},
        "translation": {"provider": mt_provider_name(), "configured": True, "model": _env("TRANSLATION_MODEL", "qwen/qwen3.8-27b") if key else "deep-translator"},
        "tts": {"provider": tts_provider_name(), "configured": tts_provider_name() == "edge-tts"},
        "groq_key": key,
    }
