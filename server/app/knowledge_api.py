"""A-15 «خريطة المعرفة» and A-16 «البحث الدلالي» (admin prompt §6.6, §7.5): the old random 20×40 «مصفوفة المتجهات» and
«البحث الدلالي التفاعلي», rebuilt over the real index معاجم retrieves from: published transcript segments. This build has
no embeddings, so similarity is TF-IDF over Arabic-normalised terms (server-side, no service, no key). Labels describe
retrieval coverage only; nothing here is a ruling or an authority.

«حذف البيانات» became «استبعاد من الفهرسة»: a reversible, audited row in segment_exclusion that retrieval skips. The
transcript itself is never touched.
shortcut: vectors are computed per request over all published segments (fine for thousands); cache or index past ~50k.
"""
import math
from collections import Counter, defaultdict

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .admin_api import iso
from .auth import Staff, audit, need
from .db import get_db
from .maajem.retrieval import terms, visible_segments
from .models import KnowledgeLink, LectureTopic, SegmentExclusion, Topic

router = APIRouter(prefix="/api/admin/knowledge")
BUCKETS = 40
# the old matrix's rows (topics of the Haramain lessons), kept as rows next to the admin topic list
OLD_TOPICS = ["المواقيت", "الإحرام", "محظورات الإحرام", "الفديات", "الطواف", "السعي", "المشاعر المقدسة", "رمي الجمرات",
              "الحلق والتقصير", "نوازل معاصرة", "فضائل الحرمين", "القواعد الكلية"]


def corpus(db: Session, include_excluded: bool = True):
    """Published Arabic segments in lecture-date order, with their lecture's topics and exclusion state."""
    rows = db.execute(visible_segments(None, include_excluded=include_excluded)).all()
    rows = [(s, t) for s, t in rows if s.language_code == "ar"]
    lec_ids = {s.lecture_id for s, _ in rows}
    topics = defaultdict(set)
    for lid, tid in db.execute(select(LectureTopic.lecture_id, LectureTopic.topic_id).where(LectureTopic.lecture_id.in_(lec_ids))):
        topics[lid].add(tid)
    excluded = {r.segment_id: r for r in db.scalars(select(SegmentExclusion))}
    return rows, topics, excluded


def tokens(text_: str) -> list[str]:
    return terms(text_ or "")


# ------------------------------------------------------------------ A-15

@router.get("/matrix")
def matrix(staff: Staff = Depends(need("maajem_view")), db: Session = Depends(get_db)):
    """Rows = topics; columns = 40 equal buckets of published segments ordered by lecture date. Cell = share (0–100) of the
    bucket's indexed segments whose lecture carries the topic. Excluded segments are not indexed, so not counted."""
    rows, topics, excluded = corpus(db)
    segs = sorted(((s, t) for s, t in rows if s.id not in excluded), key=lambda r: (r[0].lecture_id, r[0].start_ms))
    n = len(segs)
    size = max(1, math.ceil(n / BUCKETS)) if n else 1
    cols = [segs[i * size:(i + 1) * size] for i in range(BUCKETS)]
    names = list(db.scalars(select(Topic).order_by(Topic.order)))
    row_defs = [(t.id, t.name_ar, t.name_translations.get("en")) for t in names]
    known = {t.name_ar for t in names}
    row_defs += [(None, name, None) for name in OLD_TOPICS if name not in known]
    values = []
    for tid, _, _ in row_defs:
        values.append([round(100 * sum(1 for s, _ in col if tid in topics[s.lecture_id]) / len(col)) if col and tid else None for col in cols])
    bucket_meta = [{"from": col[0][1], "to": col[-1][1], "segments": len(col)} if col else None for col in cols]
    return {"rows": [{"topic_id": tid, "name": ar, "name_en": en} for tid, ar, en in row_defs], "values": values, "buckets": bucket_meta,
            "segments": n, "excluded": len(excluded), "def": "topic_share_per_bucket", "example": any(s.is_example for s, _ in segs)}


# ------------------------------------------------------------------ A-16

def vectors(docs: list[list[str]]) -> tuple[list[dict[str, float]], dict[str, float]]:
    df = Counter(t for d in docs for t in set(d))
    n = len(docs) or 1
    idf = {t: math.log((1 + n) / (1 + c)) + 1 for t, c in df.items()}
    out = []
    for d in docs:
        tf = Counter(d)
        v = {t: (c / len(d)) * idf[t] for t, c in tf.items()} if d else {}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1
        out.append({t: x / norm for t, x in v.items()})
    return out, idf


def cos(a: dict[str, float], b: dict[str, float]) -> float:
    if len(a) > len(b):
        a, b = b, a
    return sum(x * b.get(t, 0) for t, x in a.items())


def hit(s, title: str, score: float, excluded) -> dict:
    return {"id": s.id, "lecture_id": s.lecture_id, "lecture": title, "start_ms": s.start_ms, "text": s.text, "score": round(score * 100),
            "excluded": s.id in excluded, "excluded_at": iso(excluded[s.id].excluded_at) if s.id in excluded else None, "example": s.is_example}


@router.get("/search")
def search(q: str = Query(min_length=1, max_length=200), limit: int = Query(800, ge=1, le=800),
           staff: Staff = Depends(need("maajem_view")), db: Session = Depends(get_db)):
    """Top segments by TF-IDF cosine to the query (excluded ones included and flagged, so they can be restored)."""
    qt = tokens(q)
    if not qt:
        return {"query": q, "terms": [], "results": []}
    rows, _, excluded = corpus(db)
    vecs, idf = vectors([tokens(s.search_text) for s, _ in rows])
    qv = {t: idf.get(t, 0) for t in qt}
    norm = math.sqrt(sum(x * x for x in qv.values())) or 1
    qv = {t: x / norm for t, x in qv.items()}
    scored = sorted(((cos(qv, v), s, t) for v, (s, t) in zip(vecs, rows)), key=lambda x: -x[0])
    return {"query": q, "terms": qt, "results": [hit(s, t, sc, excluded) for sc, s, t in scored[:limit] if sc > 0]}


class IdsIn(BaseModel):
    segment_ids: list[int] = Field(min_length=1, max_length=800)
    reason: str | None = Field(None, max_length=500)


def check_ids(db: Session, ids: list[int]) -> list[int]:
    rows, _, _ = corpus(db)
    known = {s.id for s, _ in rows}
    bad = [i for i in ids if i not in known]
    if bad:
        raise HTTPException(422, {"code": "unknown_segment", "ids": bad[:10]})
    return list(dict.fromkeys(ids))


@router.post("/link")
def link(body: IdsIn, staff: Staff = Depends(need("maajem_edit")), db: Session = Depends(get_db)):
    """«ربط المتجهات»: related-segment links between every selected pair (stored for later «دروس ذات صلة»; not shown to visitors yet)."""
    ids = sorted(check_ids(db, body.segment_ids))
    if len(ids) < 2:
        raise HTTPException(422, {"code": "need_two"})
    if len(ids) > 40:
        raise HTTPException(422, {"code": "too_many"})
    have = {(a, b) for a, b in db.execute(select(KnowledgeLink.a_segment_id, KnowledgeLink.b_segment_id).where(KnowledgeLink.a_segment_id.in_(ids)))}
    added = 0
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            if (a, b) not in have:
                db.add(KnowledgeLink(a_segment_id=a, b_segment_id=b, created_by=staff.id))
                added += 1
    audit(db, staff, "knowledge.link", "transcript_segment", None, {"ids": ids, "links": added})
    db.commit()
    return {"links": added}


@router.post("/exclude")
def exclude(body: IdsIn, undo: bool = False, staff: Staff = Depends(need("maajem_edit")), db: Session = Depends(get_db)):
    """«استبعاد من الفهرسة» (undo=true: «إرجاع»). Reversible; معاجم retrieval skips excluded segments; transcripts stay."""
    ids = check_ids(db, body.segment_ids)
    if undo:
        n = db.execute(delete(SegmentExclusion).where(SegmentExclusion.segment_id.in_(ids))).rowcount
    else:
        have = set(db.scalars(select(SegmentExclusion.segment_id).where(SegmentExclusion.segment_id.in_(ids))))
        for i in ids:
            if i not in have:
                db.add(SegmentExclusion(segment_id=i, excluded_by=staff.id, reason=(body.reason or "").strip() or None))
        n = len(set(ids) - have)
    audit(db, staff, "knowledge.restore" if undo else "knowledge.exclude", "transcript_segment", None, {"ids": ids, "reason": body.reason})
    db.commit()
    return {"changed": n}


class ClusterIn(BaseModel):
    segment_ids: list[int] = Field(min_length=1, max_length=800)
    k: int = Field(12, ge=4, le=24)


def kmeans(vecs: list[dict[str, float]], k: int, rounds: int = 12) -> list[int]:
    """Deterministic k-means on sparse unit vectors: farthest-point seeding from the first vector, then Lloyd rounds."""
    k = min(k, len(vecs))
    centres = [vecs[0]]
    while len(centres) < k:
        centres.append(max(vecs, key=lambda v: -max(cos(v, c) for c in centres)))
    assign = [0] * len(vecs)
    for _ in range(rounds):
        assign = [max(range(k), key=lambda j: cos(v, centres[j])) for v in vecs]
        for j in range(k):
            members = [vecs[i] for i, a in enumerate(assign) if a == j]
            if members:
                acc = defaultdict(float)
                for m in members:
                    for t, x in m.items():
                        acc[t] += x
                norm = math.sqrt(sum(x * x for x in acc.values())) or 1
                centres[j] = {t: x / norm for t, x in acc.items()}
    return assign


@router.post("/cluster")
def cluster(body: ClusterIn, staff: Staff = Depends(need("maajem_view")), db: Session = Depends(get_db)):
    """«تقسيم المتجهات»: group the chosen segments by shared vocabulary. Each cluster shows its top terms, size, and (under
    «التفاصيل التقنية») the centroid's four largest weights."""
    rows, _, excluded = corpus(db)
    by_id = {s.id: (s, t) for s, t in rows}
    ids = [i for i in dict.fromkeys(body.segment_ids) if i in by_id]
    if not ids:
        raise HTTPException(422, {"code": "unknown_segment"})
    docs = [tokens(by_id[i][0].search_text) for i in ids]
    vecs, _ = vectors(docs)
    assign = kmeans(vecs, body.k)
    out = []
    for j in sorted(set(assign)):
        members = [i for i, a in zip(ids, assign) if a == j]
        weight = Counter()
        for i, a in zip(range(len(ids)), assign):
            if a == j:
                weight.update(vecs[i])
        top = weight.most_common(4)
        out.append({"id": j, "terms": [t for t, _ in top], "vector": [round(x / len(members), 3) for _, x in top], "size": len(members),
                    "segments": [hit(by_id[i][0], by_id[i][1], 0, excluded) for i in members[:9]]})
    return {"clusters": sorted(out, key=lambda c: -c["size"]), "method": "tfidf_kmeans"}
