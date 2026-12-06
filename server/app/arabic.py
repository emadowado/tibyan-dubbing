"""Arabic search normalisation, same rules as web/src/lib/arabic.ts (spec C-05)."""
import re

_MARKS = re.compile("[ً-ٰٟۖ-ۭـ]")  # tashkeel, Quranic marks, tatweel
_TABLE = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ة": "ه", "ى": "ي"})


def normalize_arabic(s: str) -> str:
    return _MARKS.sub("", s or "").translate(_TABLE).strip().lower()
