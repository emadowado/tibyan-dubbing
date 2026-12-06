"""URL resolving, captions, silence segmentation, and local audio windows.

Nothing here invents speech. Silence stays silence.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from .ssrf import UnsafeURL, check_url

log = logging.getLogger("tibyan.dub")

_YT = re.compile(
    r"(?:youtube\.com/(?:watch\?(?:[^#]*&)?v=|live/|embed/|shorts/)|youtu\.be/)([A-Za-z0-9_-]{6,})",
    re.I,
)
_MEDIA_EXT = (".mp4", ".webm", ".mp3", ".m4a", ".wav", ".ogg", ".m3u8", ".mpd")
_HALLU = {
    "شكرا للمشاهده", "شكرا لكم على المشاهده", "اشتركوا في القناه", "اشتركوا في القناة",
    "ترجم", "ترجمة", "thanks for watching", "subscribe", "subtitles by",
}
_TS = re.compile(r"(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})")


class MediaError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


@dataclass
class Resolved:
    kind: str
    mode: str
    url: str | None
    title: str | None
    duration_s: float | None
    youtube_id: str | None = None
    resolver: str = ""
    direct_url: str | None = None
    captions_vtt: str | None = None
    is_live: bool = False
    extra: dict = field(default_factory=dict)


def cache_dir() -> Path:
    raw = (os.environ.get("CACHE_DIR") or "").strip()
    if not raw:
        data = (os.environ.get("DATA_DIR") or "").strip() or "data"
        raw = str(Path(data) / "cache")
    path = Path(raw)
    path.mkdir(parents=True, exist_ok=True)
    return path


def source_key_for_url(url: str) -> str:
    vid = youtube_id(url)
    canonical = f"youtube:{vid}" if vid else url.strip()
    return hashlib.sha256(canonical.encode()).hexdigest()


def youtube_id(url: str) -> str | None:
    match = _YT.search(url or "")
    if match:
        return match.group(1)
    parsed = urlparse(url or "")
    if "youtube" in (parsed.hostname or "") or parsed.hostname == "youtu.be":
        q = parse_qs(parsed.query).get("v", [None])[0]
        return q
    return None


def classify_url(url: str) -> str:
    """youtube / hls / direct / page. Raises UnsafeURL before any network."""
    check_url(url)
    if youtube_id(url):
        return "youtube"
    path = urlparse(url).path.lower()
    if path.endswith(".m3u8") or path.endswith(".mpd"):
        return "hls"
    if path.endswith(_MEDIA_EXT):
        return "direct"
    return "page"


def _limit(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name) or default)
    except ValueError:
        return default


def max_vod_s() -> float:
    return _limit("MAX_VOD_MINUTES", 90) * 60


def max_live_s() -> float:
    return _limit("MAX_LIVE_MINUTES", 60) * 60


def max_upload_bytes() -> int:
    return int(_limit("MAX_UPLOAD_MB", 50) * 1024 * 1024)


def _ytdlp_base() -> list[str]:
    # Module entry point, so it works when the venv is not on PATH (local dev and the worker thread).
    cmd = [sys.executable, "-m", "yt_dlp", "--no-playlist", "--no-warnings", "--js-runtimes", "node"]
    cookies = (os.environ.get("YTDLP_COOKIES_FILE") or "").strip()
    b64 = (os.environ.get("YTDLP_COOKIES_B64") or "").strip()
    if not cookies and b64:
        dest = cache_dir() / "ytdlp-cookies.txt"
        try:
            dest.write_bytes(base64.b64decode(b64))
            dest.chmod(0o600)
            cookies = str(dest)
        except Exception:
            log.info("YTDLP_COOKIES_B64 could not be decoded")
    if cookies:
        cmd += ["--cookies", cookies]
    proxy = (os.environ.get("YTDLP_PROXY") or "").strip()
    if proxy:
        cmd += ["--proxy", proxy]
    return cmd


def _run(cmd: list[str], timeout: int) -> subprocess.CompletedProcess:
    # The command may contain a cookies path. Log only the tool and the first flag.
    log.info("run %s", cmd[0])
    try:
        return subprocess.run(cmd, capture_output=True, timeout=timeout, check=False)
    except FileNotFoundError:
        raise MediaError("tool_missing") from None
    except subprocess.TimeoutExpired:
        raise MediaError("timeout") from None


def _tool(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise MediaError("tool_missing")
    return path


def parse_vtt(text: str) -> list[tuple[int, int, str]]:
    """Return (start_ms, end_ms, text) cues. Empty cues are dropped."""
    text = text.replace("\r\n", "\n").replace("\ufeff", "")
    cues: list[tuple[int, int, str]] = []
    for block in re.split(r"\n\s*\n", text):
        lines = [ln.strip() for ln in block.split("\n") if ln.strip()]
        stamp = next((ln for ln in lines if "-->" in ln), None)
        if not stamp:
            continue
        left, right = stamp.split("-->", 1)
        start, end = _ms(left), _ms(right.split()[0])
        body = [ln for ln in lines if "-->" not in ln and not ln.isdigit() and not ln.startswith("WEBVTT") and not ln.startswith("NOTE")]
        spoken = re.sub(r"<[^>]+>", "", " ".join(body))
        spoken = re.sub(r"\s+", " ", spoken).strip()
        if spoken and end > start:
            cues.append((start, end, spoken))
    return _merge_cues(cues)


def _ms(stamp: str) -> int:
    match = _TS.search(stamp.strip())
    if not match:
        return 0
    hours = int(match.group(1) or 0)
    return ((hours * 3600 + int(match.group(2)) * 60 + int(match.group(3))) * 1000) + int(match.group(4))


def _merge_cues(cues: list[tuple[int, int, str]]) -> list[tuple[int, int, str]]:
    """Join caption fragments into sentence-sized cues, capped at 20s."""
    merged: list[tuple[int, int, str]] = []
    for start, end, text in cues:
        if merged:
            ps, pe, pt = merged[-1]
            gap = start - pe
            if gap < 400 and (end - ps) <= 20_000 and not re.search(r"[.!?؟۔]$", pt):
                merged[-1] = (ps, end, f"{pt} {text}".strip())
                continue
        merged.append((start, end, text))
    return merged


def is_hallucination(text: str) -> bool:
    norm = re.sub(r"[\u0610-\u061A\u064B-\u065F\u0670\u0640]", "", (text or ""))
    norm = re.sub(r"\s+", " ", norm.strip().lower())
    norm = norm.translate(str.maketrans("أإآىة", "ااايه"))
    if not norm or norm in _HALLU:
        return True
    words = norm.split()
    if len(words) >= 4 and len(set(words)) == 1:
        return True
    if any(phrase in norm for phrase in _HALLU if len(phrase) > 8):
        return True
    return False


def speech_spans(silences: list[tuple[float, float]], duration: float, lo: float = 8.0, hi: float = 24.0) -> list[tuple[float, float]]:
    """Speech regions between silence markers, split to hi seconds and merged up toward lo."""
    cursor = 0.0
    raw: list[tuple[float, float]] = []
    for start, end in sorted(silences):
        if start > cursor + 0.35:
            raw.append((cursor, min(start, duration)))
        cursor = max(cursor, end)
    if duration > cursor + 0.35:
        raw.append((cursor, duration))
    pieces: list[tuple[float, float]] = []
    for start, end in raw:
        span = end - start
        if span < 0.45:
            continue
        if span <= hi:
            pieces.append((start, end))
            continue
        t = start
        while t < end - 0.4:
            pieces.append((t, min(end, t + hi)))
            t += hi
    merged: list[tuple[float, float]] = []
    for start, end in pieces:
        if merged and (end - merged[-1][0]) <= hi and (start - merged[-1][1]) < 0.4 and (merged[-1][1] - merged[-1][0]) < lo:
            merged[-1] = (merged[-1][0], end)
        else:
            merged.append((start, end))
    return merged


def silence_regions(path: Path) -> tuple[list[tuple[float, float]], float]:
    """ffmpeg silencedetect. Returns (silences, duration)."""
    ff = _tool("ffmpeg")
    probe = probe_duration(path)
    proc = _run([ff, "-hide_banner", "-i", str(path), "-af", "silencedetect=noise=-35dB:d=0.45", "-f", "null", "-"], 120)
    text = proc.stderr.decode("utf-8", "replace")
    starts = [float(x) for x in re.findall(r"silence_start:\s*([0-9.]+)", text)]
    ends = [float(x) for x in re.findall(r"silence_end:\s*([0-9.]+)", text)]
    silences = []
    for i, start in enumerate(starts):
        end = ends[i] if i < len(ends) else probe
        silences.append((start, end))
    return silences, probe


def probe_duration(path: Path | str) -> float:
    ff = shutil.which("ffprobe")
    if not ff:
        return 0.0
    proc = subprocess.run(
        [ff, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, timeout=30, check=False,
    )
    try:
        return max(0.0, float(proc.stdout.decode().strip() or 0))
    except ValueError:
        return 0.0


def ffmpeg_slice(src: str, dest: Path, start: float, seconds: float) -> None:
    ff = _tool("ffmpeg")
    dest.parent.mkdir(parents=True, exist_ok=True)
    proc = _run([
        ff, "-hide_banner", "-loglevel", "error", "-y",
        "-ss", f"{max(0.0, start):.3f}", "-t", f"{seconds:.3f}",
        "-i", src, "-ac", "1", "-ar", "16000", "-vn", str(dest),
    ], 180)
    if proc.returncode != 0 or not dest.exists() or dest.stat().st_size < 800:
        raise MediaError("decode_failed")


def resolve_url(url: str) -> Resolved:
    kind = classify_url(url)
    if kind == "direct":
        return Resolved(kind="direct", mode="vod", url=url, title=Path(urlparse(url).path).name or url, duration_s=None, resolver="direct")
    if kind == "hls":
        return Resolved(kind="hls", mode="vod", url=url, title=Path(urlparse(url).path).name or url, duration_s=None, resolver="hls")
    return _resolve_ytdlp(url, kind)


def _resolve_ytdlp(url: str, kind: str) -> Resolved:
    try:
        import yt_dlp  # noqa: F401
    except ImportError:
        raise MediaError("tool_missing") from None
    proc = _run(_ytdlp_base() + ["-J", "--skip-download", url], 90)
    stderr = proc.stderr.decode("utf-8", "replace")
    if proc.returncode != 0 or not proc.stdout.strip():
        low = stderr.lower()
        if "sign in" in low or "not a bot" in low or "confirm you're not a bot" in low:
            raise MediaError("youtube_blocked")
        if "private" in low or "unavailable" in low or "geo" in low:
            raise MediaError("video_unavailable")
        raise MediaError("resolve_failed")
    try:
        info = json.loads(proc.stdout.decode("utf-8", "replace"))
    except json.JSONDecodeError:
        raise MediaError("resolve_failed") from None
    if info.get("_type") == "playlist":
        raise MediaError("playlist")
    live = bool(info.get("is_live")) or info.get("live_status") == "is_live"
    duration = info.get("duration")
    if not live and duration and float(duration) > max_vod_s():
        raise MediaError("too_long")
    vid = info.get("id") if kind == "youtube" or youtube_id(url) else youtube_id(url)
    captions = _pick_caption(info)
    direct = None
    # A direct media URL lets ffmpeg slice. Skip it when Arabic captions already cover a non-live video and no STT key is set.
    from .providers import groq_key
    need_audio = live or not captions or bool(groq_key())
    if need_audio:
        g = _run(_ytdlp_base() + ["-g", "-f", "bestaudio/best", url], 60)
        if g.returncode == 0:
            direct = g.stdout.decode().strip().splitlines()[0] if g.stdout.strip() else None
            if direct:
                try:
                    check_url(direct)
                except UnsafeURL:
                    direct = None
    title = (info.get("title") or "").strip() or None
    return Resolved(
        kind="youtube" if vid else kind,
        mode="live" if live else "vod",
        url=url,
        title=title,
        duration_s=float(duration) if duration else None,
        youtube_id=vid,
        resolver="yt-dlp",
        direct_url=direct,
        captions_vtt=captions,
        is_live=live,
    )


def _pick_caption(info: dict) -> str | None:
    """Download an Arabic VTT if the metadata lists one. Returns the VTT text or None."""
    subs = {}
    subs.update(info.get("subtitles") or {})
    subs.update(info.get("automatic_captions") or {})
    key = next((k for k in subs if k == "ar" or k.startswith("ar-") or k.startswith("ar_")), None)
    if not key:
        return None
    tracks = subs.get(key) or []
    vtt = next((t for t in tracks if t.get("ext") == "vtt"), None) or (tracks[0] if tracks else None)
    if not vtt or not vtt.get("url"):
        return None
    try:
        check_url(vtt["url"])
    except UnsafeURL:
        return None
    import httpx
    try:
        resp = httpx.get(vtt["url"], timeout=20, follow_redirects=True)
    except httpx.HTTPError:
        return None
    if resp.status_code != 200 or not resp.text.strip():
        return None
    try:
        check_url(str(resp.url))
    except UnsafeURL:
        return None
    body = resp.text
    if "-->" not in body and vtt.get("ext") == "json3":
        return None
    return body


def cleanup_cache(ttl_hours: float | None = None) -> int:
    try:
        ttl = float(os.environ.get("CACHE_TTL_HOURS") or 72) if ttl_hours is None else ttl_hours
    except ValueError:
        ttl = 72
    root = cache_dir()
    import time
    cutoff = time.time() - ttl * 3600
    removed = 0
    for path in root.rglob("*"):
        try:
            if path.is_file() and path.stat().st_mtime < cutoff and path.name != "ytdlp-cookies.txt":
                path.unlink()
                removed += 1
        except OSError:
            continue
    return removed
