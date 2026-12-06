"""Match recited Arabic against the bundled Uthmani text.

A confident hit returns the exact stored verse (unmodified) plus a published
translation of the meaning. A weak or ambiguous hit is labelled unverified and
must not be machine-translated as if it were the Quran.
"""
from __future__ import annotations

import gzip
import json
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path

_DIAC = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u06E5\u06E6]")
_DROP = re.compile(r"[^\u0621-\u064A\s]")

CREDITS = {
    "en": "ترجمة معاني القرآن الكريم — محمد مارمادوك بيكثال",
    "ur": "ترجمة معاني القرآن الكريم — فتح محمد جالندھری",
    "id": "ترجمة معاني القرآن الكريم — وزارة الشؤون الدينية الإندونيسية",
}
CREDIT_LANGS = frozenset(CREDITS)


def normalize(text: str) -> str:
    text = _DIAC.sub("", text or "")
    text = text.translate(str.maketrans({
        "ٱ": "ا", "أ": "ا", "إ": "ا", "آ": "ا", "ٲ": "ا", "ٳ": "ا",
        "ى": "ي", "ئ": "ي", "ؤ": "و", "ة": "ه", "ٰ": "", "ٱ": "ا",
    }))
    text = _DROP.sub(" ", text)
    return re.sub(r"\s+", " ", text).strip()


@dataclass
class Verse:
    idx: int
    surah: int
    ayah: int
    ar: str
    norm: str
    words: list[str]
    en: str
    ur: str
    idn: str


@dataclass
class QuranHit:
    level: str  # confident / partial
    surah: int
    surah_name: str
    ayah_start: int
    ayah_end: int
    uthmani: str
    meanings: dict[str, str] = field(default_factory=dict)

    @property
    def ref(self) -> str:
        if self.ayah_start == self.ayah_end:
            return f"{self.surah}:{self.ayah_start}"
        return f"{self.surah}:{self.ayah_start}-{self.ayah_end}"

    def credit(self, lang: str) -> str | None:
        return CREDITS.get(lang)

    def meaning(self, lang: str) -> str | None:
        return self.meanings.get(lang) or None


_lock = threading.Lock()
_verses: list[Verse] | None = None
_names: list[str] | None = None


def data_path() -> Path:
    import os
    override = (os.environ.get("QURAN_DATA_PATH") or "").strip()
    if override:
        return Path(override)
    return Path(__file__).resolve().parent / "data" / "quran.json.gz"


def load() -> list[Verse]:
    global _verses, _names
    if _verses is not None:
        return _verses
    with _lock:
        if _verses is not None:
            return _verses
        path = data_path()
        opener = gzip.open if str(path).endswith(".gz") else open
        with opener(path, "rt", encoding="utf-8") as fh:
            payload = json.load(fh)
        _names = list(payload["surahs"])
        verses: list[Verse] = []
        for i, row in enumerate(payload["verses"]):
            ar = row[2]
            norm = normalize(ar)
            verses.append(Verse(i, int(row[0]), int(row[1]), ar, norm, norm.split(), row[3], row[4], row[5]))
        _verses = verses
        return _verses


def _ordered(verse_words: list[str], query_words: list[str]) -> float:
    if not verse_words or not query_words:
        return 0.0
    i = 0
    for word in query_words:
        if i < len(verse_words) and word == verse_words[i]:
            i += 1
    return i / len(verse_words)


def _join(verses: list[Verse], names: list[str]) -> QuranHit:
    meanings = {"en": " ".join(v.en for v in verses), "ur": " ".join(v.ur for v in verses), "id": " ".join(v.idn for v in verses)}
    return QuranHit(
        level="confident",
        surah=verses[0].surah,
        surah_name=names[verses[0].surah - 1],
        ayah_start=verses[0].ayah,
        ayah_end=verses[-1].ayah,
        uthmani=" ".join(v.ar for v in verses),
        meanings=meanings,
    )


def match(text: str) -> QuranHit | None:
    """Return a confident or partial hit, or None when the words are not a verse."""
    verses = load()
    names = _names or []
    query = normalize(text)
    words = query.split()
    if len(words) < 3 and len(query) < 12:
        return None
    scored: list[tuple[float, Verse]] = []
    for verse in verses:
        if len(verse.words) < 2:
            if verse.norm and verse.norm in query and len(verse.norm) >= 12:
                scored.append((1.0, verse))
            continue
        cov = 1.0 if verse.norm and verse.norm in query else _ordered(verse.words, words)
        if cov >= 0.62:
            scored.append((cov, verse))
    if not scored:
        return None
    scored.sort(key=lambda item: (-item[0], item[1].idx))
    best_cov, best = scored[0]
    # Contiguous verses that are each essentially fully present, in order.
    strong = [v for cov, v in scored if cov >= 0.84]
    strong.sort(key=lambda v: v.idx)
    run: list[Verse] = []
    for verse in strong:
        if verse.surah != best.surah:
            continue
        if not run:
            run = [verse]
            continue
        prev = run[-1]
        if verse.idx == prev.idx + 1 and verse.ayah == prev.ayah + 1:
            run.append(verse)
        elif verse.idx > prev.idx + 1 and best in run:
            break
    if best not in run:
        run = [best] if best_cov >= 0.84 else []
    # Ambiguous: several non-contiguous verses score as high as the best.
    rivals = [v for cov, v in scored if cov >= best_cov - 0.02 and v.idx != best.idx and abs(v.idx - best.idx) > 1]
    ambiguous = bool(rivals) and best_cov < 0.98
    if run and best_cov >= 0.84 and not ambiguous and (len(best.words) >= 3 or best.norm in query):
        # Keep only the contiguous run that contains the best verse.
        if best not in run:
            run = [best]
        else:
            i = run.index(best)
            start = i
            while start > 0 and run[start].idx == run[start - 1].idx + 1:
                start -= 1
            end = i
            while end + 1 < len(run) and run[end + 1].idx == run[end].idx + 1:
                end += 1
            run = run[start:end + 1]
        return _join(run, names)
    if best_cov >= 0.62:
        hit = _join([best], names)
        hit.level = "partial"
        hit.meanings = {}  # do not present a guessed meaning for an unverified verse
        return hit
    return None
