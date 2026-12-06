"""Turn one source into Arabic cues, then into one language's subtitles and audio.

Sessions are isolated: a job belongs to a source, and a live capture is one loop per source,
shared by every listener. Nothing is substituted when a segment is silent.
"""
from __future__ import annotations

import logging
import os
import queue
import re
import threading
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import SessionLocal
from ..models import DubEvent, DubJob, DubRendition, DubSegment, DubSource, now
from . import catalog, media, providers, quran
from .media import MediaError, Resolved
from .providers import ProviderError

log = logging.getLogger("tibyan.dub")

_q: queue.Queue[int] = queue.Queue()
_worker: threading.Thread | None = None
_live: set[int] = set()
_live_lock = threading.Lock()


def sync_mode() -> bool:
    return (os.environ.get("DUB_SYNC") or "").strip().lower() in ("1", "true", "yes")


def schedule(job_id: int) -> None:
    global _worker
    if sync_mode():
        return  # the request runs the job on its own session
    if _worker is None or not _worker.is_alive():
        _worker = threading.Thread(target=_loop, name="dub-worker", daemon=True)
        _worker.start()
    _q.put(job_id)


def _loop() -> None:
    while True:
        job_id = _q.get()
        try:
            with SessionLocal() as db:
                run_job(db, job_id)
        except Exception:
            log.exception("dub job %s crashed", job_id)


def run_job(db: Session, job_id: int) -> None:
    job = db.get(DubJob, job_id)
    if not job or job.status in ("ready", "failed"):
        return
    src = db.get(DubSource, job.source_id)
    if not src:
        return
    job.status = "running"
    job.started_at = job.started_at or now()
    job.stt_provider = providers.stt_provider_name()
    db.commit()
    try:
        if src.kind in ("youtube", "page", "hls", "direct") and src.url and src.transcript_status != "ready":
            resolved = media.resolve_url(src.url)
            src.title = src.title or resolved.title
            src.duration_s = src.duration_s or resolved.duration_s
            src.youtube_id = src.youtube_id or resolved.youtube_id
            src.resolver = resolved.resolver or src.resolver
            src.kind = resolved.kind or src.kind
            if resolved.is_live:
                src.mode = "live"
            elif src.mode == "live":
                src.mode = "vod"
            remember_captions(src, resolved.captions_vtt)
            _remember_direct(src, resolved.direct_url)
            db.commit()
        if src.mode == "live":
            _ensure_live(src.id)
            _render_ready_segments(db, src, job)
            if src.transcript_status == "failed":
                _fail(db, job, src.error_code or "resolve_failed")
                return
            # The shared live loop keeps appending. The player polls for new cues.
            job.status = "ready"
            job.progress = max(job.progress, 10)
            db.commit()
            return
        if src.transcript_status != "ready":
            _transcribe(db, src, job)
        if src.transcript_status != "ready":
            return
        _render_ready_segments(db, src, job)
        job.status = "ready"
        job.progress = 100
        job.finished_at = now()
        job.mock = src.mock
        _log_job(db, job, "succeeded")
        db.commit()
    except (MediaError, ProviderError) as exc:
        _fail(db, job, exc.code)
    except Exception:
        log.exception("dub job %s failed", job_id)
        _fail(db, job, "internal")


def _fail(db: Session, job: DubJob, code: str) -> None:
    src = db.get(DubSource, job.source_id)
    job.status = "failed"
    job.error_code = code
    job.finished_at = now()
    if src and src.transcript_status == "pending":
        src.transcript_status = "failed"
        src.error_code = code
    _log_job(db, job, "failed")
    db.commit()


def _log_job(db: Session, job: DubJob, status: str) -> None:
    db.add(DubEvent(
        type="dub_job", source_id=job.source_id, lang=job.lang, mode=None, status=status,
        error_code=job.error_code, t_first_subtitle_ms=job.t_first_subtitle_ms, t_first_audio_ms=job.t_first_audio_ms,
        is_example=job.is_example,
    ))


def _mark_subtitle(job: DubJob) -> None:
    if job.t_first_subtitle_ms is None and job.started_at:
        delta = datetime.now(timezone.utc) - job.started_at
        job.t_first_subtitle_ms = int(delta.total_seconds() * 1000)


def _transcribe(db: Session, src: DubSource, job: DubJob) -> None:
    if src.kind == "text":
        _from_text(db, src, job, src.url or "")
        return
    resolved = _resolved_from_source(src)
    use_mock = job.allow_mock or providers._env("STT_PROVIDER", "auto").lower() == "mock"
    if use_mock and not (resolved and resolved.captions_vtt) and not providers.groq_key():
        _from_mock(db, src, job)
        return
    segments: list[dict] = []
    origin = "stt"
    if providers.groq_key() and providers.stt_provider_name() == "groq" and src.mode != "text":
        try:
            segments, seconds, model = _whisper_source(db, src, job, resolved)
            job.audio_seconds = seconds
            job.stt_provider = model
            origin = "stt"
        except ProviderError as exc:
            if exc.code == "stt_quota":
                raise
            log.info("whisper unavailable (%s); captions next if any", exc.code)
            segments = []
        except MediaError as exc:
            if resolved and resolved.captions_vtt:
                log.info("audio decode failed (%s); using captions", exc.code)
                segments = []
            else:
                raise
    if not segments and resolved and resolved.captions_vtt:
        segments = [{"start_ms": a, "end_ms": b, "text": t} for a, b, t in media.parse_vtt(resolved.captions_vtt)]
        origin = "captions"
        job.stt_provider = "captions"
    if not segments and use_mock:
        _from_mock(db, src, job)
        return
    if not segments:
        # Whisper ran and found nothing, or there was nothing to run.
        if providers.groq_key() and job.stt_provider not in (None, "captions", "mock"):
            raise ProviderError("no_speech")
        raise ProviderError("stt_unavailable")
    kept = [s for s in segments if not media.is_hallucination(s["text"])]
    if not kept:
        raise ProviderError("no_speech")
    _store_segments(db, src, job, kept, origin)
    src.transcript_status = "ready"
    src.mock = False
    job.progress = 40
    _mark_subtitle(job)
    db.commit()


def _from_text(db: Session, src: DubSource, job: DubJob, text: str) -> None:
    if (not text) and src.media_path:
        text = Path(src.media_path).read_text(encoding="utf-8")
    parts = [p.strip() for p in re.split(r"(?<=[.!?؟۔])\s+|\n+", text or "") if p.strip()]
    if not parts:
        raise ProviderError("no_speech")
    cursor = 0
    rows = []
    for part in parts:
        dur = min(20_000, max(2_000, int(len(part) / 12 * 1000)))
        rows.append({"start_ms": cursor, "end_ms": cursor + dur, "text": part})
        cursor += dur
    _store_segments(db, src, job, rows, "text")
    src.transcript_status = "ready"
    src.duration_s = cursor / 1000
    job.stt_provider = "text"
    job.progress = 40
    _mark_subtitle(job)
    db.commit()


def _from_mock(db: Session, src: DubSource, job: DubJob) -> None:
    _store_segments(db, src, job, [{"start_ms": 0, "end_ms": 6000, "text": providers.MOCK_AR}], "mock")
    src.transcript_status = "ready"
    src.mock = True
    job.mock = True
    job.stt_provider = "mock"
    job.progress = 40
    _mark_subtitle(job)
    db.commit()


def _store_segments(db: Session, src: DubSource, job: DubJob, rows: list[dict], origin: str) -> None:
    for i, row in enumerate(rows):
        text = row["text"].strip()
        hit = quran.match(text)
        kind = "speech"
        ar = text
        heard = None
        ref = surah = credit = None
        verified = False
        duck = True
        if hit and hit.level == "confident":
            kind, ar, heard = "quran", hit.uthmani, text
            ref, surah, verified, duck = hit.ref, hit.surah_name, True, False
            credit = "uthmani"
        elif hit and hit.level == "partial":
            kind, verified, duck = "quran", False, False
            ref, surah = hit.ref, hit.surah_name
        elif any(token in text for token in ("قال رسول الله", "صلى الله عليه وسلم", "عليه الصلاة والسلام")):
            kind = "hadith"
        db.add(DubSegment(
            source_id=src.id, idx=i, start_ms=row["start_ms"], end_ms=max(row["end_ms"], row["start_ms"] + 400),
            ar_text=ar, heard_text=heard, kind=kind, quran_ref=ref, quran_surah=surah, quran_verified=verified,
            translation_credit=credit, origin=origin, duck=duck,
        ))
    job.stt_provider = job.stt_provider or origin


def _whisper_source(db: Session, src: DubSource, job: DubJob, resolved: Resolved | None) -> tuple[list[dict], float, str]:
    audio = src.media_path or (resolved.direct_url if resolved else None) or (resolved.url if resolved and resolved.kind in ("direct", "hls") else None)
    if not audio:
        raise MediaError("resolve_failed")
    duration = src.duration_s or (resolved.duration_s if resolved else None) or media.probe_duration(audio) or 0
    if duration and duration > media.max_vod_s():
        raise MediaError("too_long")
    if not duration:
        duration = min(media.max_vod_s(), 15 * 60)
    used = _stt_used_today(db)
    if used >= providers.budget_limit():
        raise ProviderError("stt_quota")
    out: list[dict] = []
    seconds = 0.0
    model = providers._env("STT_MODEL", "whisper-large-v3")
    root = media.cache_dir() / "slices" / src.source_key[:16]
    t = 0.0
    while t < duration - 0.4:
        length = min(24.0, duration - t)
        if used + seconds + length > providers.budget_limit():
            if not out:
                raise ProviderError("stt_quota")
            break
        window = root / f"w{int(t)}.wav"
        media.ffmpeg_slice(audio, window, t, length)
        silences, dur = media.silence_regions(window)
        spans = media.speech_spans(silences, dur or length)
        for a, b in spans:
            piece = root / f"s{int((t + a) * 1000)}.wav"
            media.ffmpeg_slice(str(window), piece, a, max(0.5, b - a))
            seconds += b - a
            segs, model = providers.transcribe_file(piece, offset_ms=int((t + a) * 1000))
            out.extend(segs)
        t += length
        job.progress = min(35, int(35 * t / duration))
        db.commit()
    return out, seconds, model


def _stt_used_today(db: Session) -> float:
    start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    rows = db.scalars(select(DubJob.audio_seconds).where(DubJob.created_at >= start, DubJob.stt_provider.notin_(("captions", "text", "mock", None))))
    return float(sum(rows))


def _render_ready_segments(db: Session, src: DubSource, job: DubJob) -> None:
    segments = list(db.scalars(select(DubSegment).where(DubSegment.source_id == src.id).order_by(DubSegment.idx)))
    if not segments and src.mode == "live":
        return
    pending = []
    for seg in segments:
        existing = db.scalar(select(DubRendition).where(DubRendition.segment_id == seg.id, DubRendition.lang == job.lang))
        if existing:
            continue
        pending.append(seg)
    # Unverified and verified Quran are never machine-translated. Arabic needs no translation pass.
    to_translate = [] if job.lang == "ar" else [s for s in pending if s.kind != "quran"]
    translated: dict[int, str] = {}
    provider = providers.mt_provider_name()
    lower = provider != "groq"
    if to_translate:
        texts, provider, lower = providers.translate_lines([s.ar_text for s in to_translate], job.lang)
        if len(texts) != len(to_translate):
            raise ProviderError("translation_failed")
        translated = {s.id: t for s, t in zip(to_translate, texts)}
        job.mt_provider = provider
        job.lower_confidence = job.lower_confidence or lower or provider == "deep-translator" or provider == "mock"
    voice = catalog.pick_voice(job.lang) if job.lang != "ar" else None
    job.voice_id = voice
    job.tts_provider = providers.tts_provider_name()
    root = media.cache_dir() / "audio" / str(job.id)
    for i, seg in enumerate(pending):
        if seg.kind == "quran" and seg.quran_verified:
            hit = quran.match(seg.heard_text or seg.ar_text)
            meaning = hit.meaning(job.lang) if hit else None
            text = meaning or ""
            credit = hit.credit(job.lang) if hit and meaning else None
            if credit:
                seg.translation_credit = credit
            rend = DubRendition(segment_id=seg.id, job_id=job.id, lang=job.lang, text=text, mt=False, lower_confidence=False, provider="quran", tts="none")
        elif seg.kind == "quran":
            rend = DubRendition(segment_id=seg.id, job_id=job.id, lang=job.lang, text="", mt=False, lower_confidence=False, provider="unverified", tts="none")
        else:
            text = seg.ar_text if job.lang == "ar" else translated.get(seg.id, "")
            rend = DubRendition(
                segment_id=seg.id, job_id=job.id, lang=job.lang, text=text, mt=bool(text),
                lower_confidence=lower or provider == "deep-translator", provider=provider, tts="none",
            )
            if text and seg.duck and job.lang != "ar":
                if provider == "mock" or not voice:
                    rend.tts = "browser"
                    job.tts_provider = "browser"
                else:
                    dest = root / f"{seg.id}.mp3"
                    try:
                        providers.synthesize(text, job.lang, voice, dest)
                        rend.audio_rel = str(dest.relative_to(media.cache_dir()))
                        rend.tts = "server"
                        if job.t_first_audio_ms is None and job.started_at:
                            job.t_first_audio_ms = int((datetime.now(timezone.utc) - job.started_at).total_seconds() * 1000)
                    except ProviderError:
                        rend.tts = "browser"
                        job.tts_provider = "browser"
        db.add(rend)
        if job.t_first_subtitle_ms is None:
            _mark_subtitle(job)
        job.progress = min(99, 40 + int(55 * (i + 1) / max(1, len(pending))))
        db.commit()
    job.mt_provider = job.mt_provider or provider
    if src.mock:
        job.mock = True


def _resolved_from_source(src: DubSource) -> Resolved | None:
    if not src.url or src.kind in ("upload", "text"):
        return Resolved(kind=src.kind, mode=src.mode, url=src.url, title=src.title, duration_s=src.duration_s, resolver=src.resolver or "upload", youtube_id=src.youtube_id)
    # Captions were stored beside the source on the first resolve.
    vtt_path = media.cache_dir() / "subs" / f"{src.source_key}.vtt"
    captions = vtt_path.read_text(encoding="utf-8") if vtt_path.exists() else None
    return Resolved(
        kind=src.kind, mode=src.mode, url=src.url, title=src.title, duration_s=src.duration_s,
        youtube_id=src.youtube_id, resolver=src.resolver or "", captions_vtt=captions,
        direct_url=_read_direct(src), is_live=src.mode == "live",
    )


def remember_captions(src: DubSource, vtt: str | None) -> None:
    if not vtt:
        return
    path = media.cache_dir() / "subs" / f"{src.source_key}.vtt"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(vtt, encoding="utf-8")


def _remember_direct(src: DubSource, url: str | None) -> None:
    if not url:
        return
    path = media.cache_dir() / "direct" / f"{src.source_key}.txt"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(url, encoding="utf-8")


def _read_direct(src: DubSource) -> str | None:
    path = media.cache_dir() / "direct" / f"{src.source_key}.txt"
    if path.exists():
        return path.read_text(encoding="utf-8").strip() or None
    return None


def _ensure_live(source_id: int) -> None:
    if sync_mode():
        return
    with _live_lock:
        if source_id in _live:
            return
        _live.add(source_id)
    threading.Thread(target=_live_loop, args=(source_id,), name=f"dub-live-{source_id}", daemon=True).start()


def _live_loop(source_id: int) -> None:
    """One capture loop per live source. Listeners share it."""
    started = datetime.now(timezone.utc)
    try:
        with SessionLocal() as db:
            src = db.get(DubSource, source_id)
            if not src or not src.url:
                return
            try:
                resolved = media.resolve_url(src.url)
            except (MediaError, Exception) as exc:
                code = exc.code if isinstance(exc, MediaError) else "resolve_failed"
                src.transcript_status = "failed"
                src.error_code = code
                db.commit()
                return
            if not resolved.direct_url:
                src.transcript_status = "failed"
                src.error_code = "youtube_blocked" if src.kind == "youtube" else "resolve_failed"
                db.commit()
                return
            src.resolver = resolved.resolver
            src.title = src.title or resolved.title
            db.commit()
            audio = resolved.direct_url
            elapsed = 0.0
            last_text = ""
            idx = db.scalar(select(DubSegment.idx).where(DubSegment.source_id == src.id).order_by(DubSegment.idx.desc())) or -1
            while elapsed < media.max_live_s():
                window = media.cache_dir() / "live" / str(source_id) / f"{int(elapsed)}.wav"
                try:
                    media.ffmpeg_slice(audio, window, 0, 12)
                except MediaError:
                    break
                silences, dur = media.silence_regions(window)
                spans = media.speech_spans(silences, dur or 12, lo=4, hi=12)
                fresh: list[dict] = []
                if providers.groq_key():
                    for a, b in spans:
                        piece = window.with_suffix(f".{int(a)}.wav")
                        try:
                            media.ffmpeg_slice(str(window), piece, a, max(0.5, b - a))
                            segs, _model = providers.transcribe_file(piece, offset_ms=int(elapsed * 1000))
                        except (MediaError, ProviderError):
                            continue
                        for seg in segs:
                            if media.is_hallucination(seg["text"]) or _similar(seg["text"], last_text):
                                continue
                            last_text = seg["text"]
                            fresh.append(seg)
                elif resolved.captions_vtt and elapsed < 1:
                    fresh = [{"start_ms": a, "end_ms": b, "text": t} for a, b, t in media.parse_vtt(resolved.captions_vtt)]
                if fresh:
                    job = db.scalar(select(DubJob).where(DubJob.source_id == src.id))
                    rows = []
                    for seg in fresh:
                        idx += 1
                        rows.append(seg)
                    # store with sequential idx via a local helper that doesn't reset idx
                    _append_segments(db, src, rows, "stt" if providers.groq_key() else "captions", idx - len(rows) + 1)
                    src.transcript_status = "ready"
                    db.commit()
                    for lang_job in db.scalars(select(DubJob).where(DubJob.source_id == src.id)):
                        _render_ready_segments(db, src, lang_job)
                        lang_job.progress = min(95, lang_job.progress + 5)
                        db.commit()
                elapsed = (datetime.now(timezone.utc) - started).total_seconds()
                if not fresh and not providers.groq_key() and not resolved.captions_vtt:
                    src.transcript_status = "failed"
                    src.error_code = "stt_unavailable"
                    db.commit()
                    break
    finally:
        with _live_lock:
            _live.discard(source_id)


def _append_segments(db: Session, src: DubSource, rows: list[dict], origin: str, start_idx: int) -> None:
    for offset, row in enumerate(rows):
        text = row["text"].strip()
        if db.scalar(select(DubSegment.id).where(DubSegment.source_id == src.id, DubSegment.idx == start_idx + offset)):
            continue
        hit = quran.match(text)
        kind, ar, heard, verified, duck = "speech", text, None, False, True
        ref = surah = None
        if hit and hit.level == "confident":
            kind, ar, heard, verified, duck = "quran", hit.uthmani, text, True, False
            ref, surah = hit.ref, hit.surah_name
        elif hit:
            kind, duck = "quran", False
            ref, surah = hit.ref, hit.surah_name
        db.add(DubSegment(
            source_id=src.id, idx=start_idx + offset, start_ms=row["start_ms"], end_ms=row["end_ms"],
            ar_text=ar, heard_text=heard, kind=kind, quran_ref=ref, quran_surah=surah,
            quran_verified=verified, origin=origin, duck=duck,
        ))


def _similar(a: str, b: str) -> bool:
    aw, bw = set(quran.normalize(a).split()), set(quran.normalize(b).split())
    if not aw or not bw:
        return False
    return len(aw & bw) / max(len(aw), len(bw)) >= 0.8


def stt_remaining(db: Session) -> dict:
    used = _stt_used_today(db)
    limit = providers.budget_limit()
    return {"limit_s": limit, "used_s": round(used, 1), "remaining_s": round(max(0.0, limit - used), 1)}
