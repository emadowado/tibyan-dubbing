"""Retrieval over published transcript segments (prompt §2.2, §7.2): SQLite FTS5 (bm25) or Postgres full-text (ts_rank),
both over `transcript_segment.search_text` (Arabic-normalised), with a plain overlap fallback when neither is available.
Only segments visitors may see: published segment, published lecture whose sheikh is published, published track for the
segment's language, and the lecture not switched off for معاجم (maajem_scope_setting).
"""
from dataclasses import dataclass

from sqlalchemy import or_, select, text
from sqlalchemy.orm import Session

from ..models import LanguageTrack, Lecture, MaajemScopeSetting, SegmentExclusion, Sheikh, TranscriptSegment
from .policy import norm

PREFIXES = ("وال", "بال", "كال", "فال", "لل", "ال", "و", "ب", "ف", "ل")
STOP = set("""ما ماذا من في على عن الي الى هل هو هي هذا هذه ذلك تلك التي الذي كيف لماذا متي اين او ثم ان لا لم لن قد كان
مع بين كل اي ايش وش شو يعني اشرح وضح لي لنا درس دروس الدرس الدروس ذكر ورد قال يقول قاله ذكره الشيخ شيخ اكثر عندي سؤال
محاضره المحاضره حكم الحكم اعرض اظهر ابحث عن ممكن لو سمحت بعض شي شيء
what is the a an of in on about to and or how why does do did explain tell me lesson lessons lecture sheikh say said
please are was which more give with for from this that show list find""".split())


def terms(query: str) -> list[str]:
    """Content terms: normalised, light prefix stripping (ال/وال/بال…), stopwords and 1-letter tokens dropped."""
    out: list[str] = []
    for w in norm(query).split():
        if w in STOP:
            continue
        for p in PREFIXES:
            if w.startswith(p) and len(w) - len(p) >= 3:
                w = w[len(p):]
                break
        if len(w) > 1 and w not in STOP and w not in out:
            out.append(w)
    return out[:12]


@dataclass
class Hit:
    id: int
    lecture_id: int
    lecture_title: str
    start_ms: int
    text: str
    language: str


def visible_segments(lecture_id: int | None, include_excluded: bool = False):
    """Segments visitors may see; segments staff excluded from the index («استبعاد من الفهرسة») are skipped unless asked for."""
    pub_track = or_(
        (TranscriptSegment.language_code == "ar") & (LanguageTrack.arabic_transcript_status == "published"),
        (TranscriptSegment.language_code != "ar") & (or_(LanguageTrack.translation_status == "published",
                                                         LanguageTrack.captions_status == "published")),
    )
    q = (select(TranscriptSegment, Lecture.title_ar)
         .join(Lecture, Lecture.id == TranscriptSegment.lecture_id)
         .outerjoin(Sheikh, Lecture.sheikh_id == Sheikh.id)
         .join(LanguageTrack, (LanguageTrack.lecture_id == Lecture.id) & (LanguageTrack.language_code == TranscriptSegment.language_code))
         .outerjoin(MaajemScopeSetting, MaajemScopeSetting.lecture_id == Lecture.id)
         .where(TranscriptSegment.status == "published", Lecture.status == "published",
                or_(Lecture.sheikh_id.is_(None), Sheikh.published.is_(True)), pub_track,
                or_(MaajemScopeSetting.lecture_id.is_(None), MaajemScopeSetting.enabled_for_maajem.is_(True))))
    if lecture_id:
        q = q.where(Lecture.id == lecture_id)
    if not include_excluded:
        q = q.where(TranscriptSegment.id.not_in(select(SegmentExclusion.segment_id)))
    return q


_visible_segments = visible_segments


_fts_ready: set[str] = set()


def _ensure_fts(db: Session) -> bool:
    """External-content FTS5 index over transcript_segment.search_text, kept in sync by triggers. Created on first use."""
    key = str(db.get_bind().url)
    if key in _fts_ready:
        return True
    try:
        exists = db.execute(text("SELECT 1 FROM sqlite_master WHERE name='segment_fts'")).first()
        if not exists:
            db.execute(text("CREATE VIRTUAL TABLE segment_fts USING fts5(search_text, content='transcript_segment', "
                            "content_rowid='id', tokenize='unicode61 remove_diacritics 2')"))
            for stmt in (
                "CREATE TRIGGER segment_fts_ai AFTER INSERT ON transcript_segment BEGIN "
                "INSERT INTO segment_fts(rowid, search_text) VALUES (new.id, new.search_text); END",
                "CREATE TRIGGER segment_fts_ad AFTER DELETE ON transcript_segment BEGIN "
                "INSERT INTO segment_fts(segment_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text); END",
                "CREATE TRIGGER segment_fts_au AFTER UPDATE ON transcript_segment BEGIN "
                "INSERT INTO segment_fts(segment_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text); "
                "INSERT INTO segment_fts(rowid, search_text) VALUES (new.id, new.search_text); END",
            ):
                db.execute(text(stmt))
            db.execute(text("INSERT INTO segment_fts(segment_fts) VALUES ('rebuild')"))
            db.commit()
    except Exception:  # SQLite built without FTS5 → fallback scoring
        db.rollback()
        return False
    _fts_ready.add(key)
    return True


def _variants(t: str) -> list[str]:
    return [t, "ال" + t, "وال" + t, "بال" + t, "لل" + t, "فال" + t, "و" + t, "ب" + t] if not t.isascii() else [t]


def _candidate_ids(db: Session, ts: list[str], limit: int) -> list[int] | None:
    """Ranked segment ids from the database's full-text engine, or None when only the fallback is available."""
    dialect = db.get_bind().dialect.name
    if dialect == "sqlite" and _ensure_fts(db):
        match = " OR ".join(f'"{v}"*' for t in ts for v in _variants(t))
        rows = db.execute(text("SELECT rowid FROM segment_fts WHERE segment_fts MATCH :q ORDER BY bm25(segment_fts) LIMIT :n"),
                          {"q": match, "n": limit}).all()
        return [r[0] for r in rows]
    if dialect == "postgresql":
        # shortcut: 'simple' config + prefix variants, no Arabic stemmer; add a pg_trgm/pgvector index when the corpus grows
        q = " | ".join(f"{v}:*" for t in ts for v in _variants(t))
        rows = db.execute(text("SELECT id FROM transcript_segment WHERE to_tsvector('simple', search_text) @@ to_tsquery('simple', :q) "
                               "ORDER BY ts_rank(to_tsvector('simple', search_text), to_tsquery('simple', :q)) DESC LIMIT :n"),
                          {"q": q, "n": limit}).all()
        return [r[0] for r in rows]
    return None


def search(db: Session, query: str, lecture_id: int | None = None, k: int = 4) -> list[Hit]:
    ts = terms(query)
    if not ts:
        return []
    ids = _candidate_ids(db, ts, 200)
    q = _visible_segments(lecture_id)
    if ids is not None:
        if not ids:
            return []
        rows = db.execute(q.where(TranscriptSegment.id.in_(ids))).all()
        order = {i: n for n, i in enumerate(ids)}
        rows.sort(key=lambda r: order[r[0].id])
    else:  # fallback: count matching terms in the normalised text
        rows = db.execute(q).all()
        scored = [(sum(t in r[0].search_text for t in ts), r) for r in rows]
        rows = [r for s, r in sorted(scored, key=lambda x: -x[0]) if s > 0]
    # one hit per (lecture, start) so a translated twin of the same line doesn't take two slots
    seen, out = set(), []
    for seg, title in rows:
        key = (seg.lecture_id, seg.start_ms)
        if key in seen:
            continue
        seen.add(key)
        out.append(Hit(seg.id, seg.lecture_id, title, seg.start_ms, seg.text, seg.language_code))
        if len(out) >= k:
            break
    return out


def segments_by_ids(db: Session, ids: list[int], lecture_id: int | None = None) -> dict[int, Hit]:
    """Visible segments by id (citation validation and zubda points)."""
    if not ids:
        return {}
    rows = db.execute(_visible_segments(lecture_id).where(TranscriptSegment.id.in_(ids))).all()
    return {s.id: Hit(s.id, s.lecture_id, t, s.start_ms, s.text, s.language_code) for s, t in rows}


def segment_at(db: Session, lecture_id: int, start_ms: int) -> Hit | None:
    """The published Arabic segment covering a timestamp (zubda points carry a time, not always segment ids)."""
    row = db.execute(_visible_segments(lecture_id).where(TranscriptSegment.language_code == "ar", TranscriptSegment.start_ms <= start_ms)
                     .order_by(TranscriptSegment.start_ms.desc()).limit(1)).first()
    return Hit(row[0].id, row[0].lecture_id, row[1], row[0].start_ms, row[0].text, "ar") if row else None
