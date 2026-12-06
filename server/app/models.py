"""Data model (prompt §9.1). All entities are defined now; later milestones only add columns if needed."""
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, TypeDecorator, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class UTCDateTime(TypeDecorator):
    """Timezone-aware UTC on every backend (SQLite drops tzinfo, so re-attach it on read)."""
    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return value.astimezone(timezone.utc) if value is not None and value.tzinfo else value

    def process_result_value(self, value, dialect):
        return value.replace(tzinfo=timezone.utc) if value is not None and value.tzinfo is None else value


def now() -> datetime:
    return datetime.now(timezone.utc)


def pk() -> Mapped[int]:
    return mapped_column(Integer, primary_key=True)


def fk(target: str, nullable: bool = False, ondelete: str = "CASCADE") -> Mapped:
    return mapped_column(ForeignKey(target, ondelete=ondelete), nullable=nullable, index=True)


Str = lambda n=255, nullable=False, **kw: mapped_column(String(n), nullable=nullable, **kw)  # noqa: E731
Txt = lambda nullable=True: mapped_column(Text, nullable=nullable)  # noqa: E731
Flag = lambda default=False: mapped_column(Boolean, nullable=False, default=default)  # noqa: E731
When = lambda nullable=False, **kw: mapped_column(UTCDateTime(), nullable=nullable, **kw)  # noqa: E731
Created = lambda: mapped_column(UTCDateTime(), nullable=False, default=now)  # noqa: E731

# Track / content status vocabularies (kept as strings; validated at the API layer).
TRACK_STATUSES = ("not_available", "machine_draft", "in_review", "approved", "published")
LECTURE_STATUSES = ("draft", "in_review", "published", "archived")


# ---------- Content ----------

class Sheikh(Base):
    __tablename__ = "sheikh"
    id: Mapped[int] = pk()
    name_ar: Mapped[str] = Str()
    name_translations: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    role_line: Mapped[str | None] = Str(nullable=True)
    bio: Mapped[str | None] = Txt()
    bio_source: Mapped[str | None] = Str(nullable=True)
    photo_url: Mapped[str | None] = Str(1024, nullable=True)
    is_example: Mapped[bool] = Flag()
    published: Mapped[bool] = Flag(True)


class Topic(Base):
    __tablename__ = "topic"
    id: Mapped[int] = pk()
    slug: Mapped[str] = Str(64, unique=True)
    name_ar: Mapped[str] = Str()
    name_translations: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class Place(Base):
    __tablename__ = "place"
    id: Mapped[int] = pk()
    mosque: Mapped[str] = Str(16)  # makkah / madinah / remote
    name: Mapped[str] = Str()
    floor: Mapped[str | None] = Str(nullable=True)
    nearest_gate: Mapped[str | None] = Str(nullable=True)
    directions_text: Mapped[str | None] = Txt()
    has_real_plan: Mapped[bool] = Flag()
    is_example: Mapped[bool] = Flag()


class LectureTopic(Base):
    __tablename__ = "lecture_topic"
    lecture_id: Mapped[int] = mapped_column(ForeignKey("lecture.id", ondelete="CASCADE"), primary_key=True)
    topic_id: Mapped[int] = mapped_column(ForeignKey("topic.id", ondelete="CASCADE"), primary_key=True)


class Lecture(Base):
    __tablename__ = "lecture"
    id: Mapped[int] = pk()
    slug: Mapped[str] = Str(128, unique=True)
    title_ar: Mapped[str] = Str(512)
    title_translations: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    # Arabic-normalised title + description + sheikh name, for search (app.arabic.normalize_arabic)
    search_text: Mapped[str] = Txt(nullable=False)
    sheikh_id: Mapped[int | None] = fk("sheikh.id", nullable=True, ondelete="SET NULL")
    place_id: Mapped[int | None] = fk("place.id", nullable=True, ondelete="SET NULL")
    scheduled_at: Mapped[datetime | None] = When(nullable=True, index=True)  # UTC
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    kind: Mapped[str] = Str(16, default="recorded")  # live / recorded
    live_stream_url: Mapped[str | None] = Str(1024, nullable=True)
    status: Mapped[str] = Str(16, default="draft", index=True)
    description: Mapped[str | None] = Txt()
    tags: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    is_example: Mapped[bool] = Flag()
    created_by: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    created_at: Mapped[datetime] = Created()
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=now, onupdate=now)

    sheikh: Mapped[Sheikh | None] = relationship(lazy="joined")
    place: Mapped[Place | None] = relationship(lazy="joined")
    topics: Mapped[list[Topic]] = relationship(secondary="lecture_topic", lazy="selectin", order_by="Topic.order")
    media: Mapped[list["MediaAsset"]] = relationship(lazy="selectin", cascade="all, delete-orphan")
    tracks: Mapped[list["LanguageTrack"]] = relationship(lazy="selectin", cascade="all, delete-orphan")


class MediaAsset(Base):
    __tablename__ = "media_asset"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    type: Mapped[str] = Str(16)  # video / audio / poster
    source: Mapped[str] = Str(16)  # url / youtube / hls / storage
    url: Mapped[str | None] = Str(1024, nullable=True)
    youtube_id: Mapped[str | None] = Str(32, nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)


class Language(Base):
    __tablename__ = "language"
    code: Mapped[str] = mapped_column(String(16), primary_key=True)
    native_name: Mapped[str] = Str(64)
    english_name: Mapped[str] = Str(64)
    direction: Mapped[str] = Str(3, default="ltr")
    font: Mapped[str | None] = Str(64, nullable=True)
    enabled: Mapped[bool] = Flag(True)
    order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    usage: Mapped[list] = mapped_column(JSON, nullable=False, default=list)  # subset of ui / captions / dubbing


class LanguageTrack(Base):
    __tablename__ = "language_track"
    __table_args__ = (UniqueConstraint("lecture_id", "language_code"),)  # one row per lecture × language
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    language_code: Mapped[str] = mapped_column(ForeignKey("language.code"), nullable=False)
    arabic_transcript_status: Mapped[str] = Str(16, default="not_available")
    captions_status: Mapped[str] = Str(16, default="not_available")
    translation_status: Mapped[str] = Str(16, default="not_available")
    dubbing_status: Mapped[str] = Str(16, default="not_available")
    reviewer_id: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_example: Mapped[bool] = Flag()


class TranscriptSegment(Base):
    __tablename__ = "transcript_segment"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    language_code: Mapped[str] = mapped_column(ForeignKey("language.code"), nullable=False, index=True)
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    end_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    speaker_label: Mapped[str | None] = Str(64, nullable=True)  # friendly: «الشيخ» / «المترجم» / «السائل»
    text: Mapped[str] = Txt(nullable=False)
    search_text: Mapped[str] = Txt(nullable=False)  # normalised, for معاجم retrieval
    status: Mapped[str] = Str(16, default="machine_draft")
    contains_quran_flag: Mapped[bool] = Flag()
    is_example: Mapped[bool] = Flag()


class DubbingAudio(Base):
    __tablename__ = "dubbing_audio"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    language_code: Mapped[str] = mapped_column(ForeignKey("language.code"), nullable=False)
    url: Mapped[str] = Str(1024)
    offset_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = Str(16, default="machine_draft")


class Chapter(Base):
    __tablename__ = "chapter"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = Str(512)
    order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_example: Mapped[bool] = Flag()


class Clip(Base):
    __tablename__ = "clip"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    end_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = Str(512)
    published: Mapped[bool] = Flag()
    is_example: Mapped[bool] = Flag()
    created_at: Mapped[datetime] = Created()
    lecture: Mapped[Lecture] = relationship(lazy="joined")


class Zubda(Base):
    __tablename__ = "zubda"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = mapped_column(ForeignKey("lecture.id", ondelete="CASCADE"), unique=True, nullable=False)
    status: Mapped[str] = Str(16, default="draft")  # draft / reviewed / published
    generated_at: Mapped[datetime | None] = When(nullable=True)
    reviewed_by: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    is_example: Mapped[bool] = Flag()
    key_terms: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    reviewer: Mapped["StaffUser | None"] = relationship(lazy="joined")
    points: Mapped[list["ZubdaPoint"]] = relationship(lazy="selectin", order_by="ZubdaPoint.order", cascade="all, delete-orphan")


class ZubdaPoint(Base):
    __tablename__ = "zubda_point"
    id: Mapped[int] = pk()
    zubda_id: Mapped[int] = fk("zubda.id")
    order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    text: Mapped[str] = Txt(nullable=False)
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    supporting_segment_ids: Mapped[list] = mapped_column(JSON, nullable=False, default=list)


class Quiz(Base):
    __tablename__ = "quiz"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = mapped_column(ForeignKey("lecture.id", ondelete="CASCADE"), unique=True, nullable=False)
    status: Mapped[str] = Str(16, default="draft")
    is_example: Mapped[bool] = Flag()
    questions: Mapped[list["QuizQuestion"]] = relationship(lazy="selectin", order_by="QuizQuestion.order", cascade="all, delete-orphan")


class QuizQuestion(Base):
    __tablename__ = "quiz_question"
    id: Mapped[int] = pk()
    quiz_id: Mapped[int] = fk("quiz.id")
    order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    text: Mapped[str] = Txt(nullable=False)
    source_start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    options: Mapped[list["QuizOption"]] = relationship(lazy="selectin", order_by="QuizOption.order", cascade="all, delete-orphan")


class QuizOption(Base):
    __tablename__ = "quiz_option"
    id: Mapped[int] = pk()
    question_id: Mapped[int] = fk("quiz_question.id")
    order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    text: Mapped[str] = Txt(nullable=False)
    is_correct: Mapped[bool] = Flag()


class QuranReference(Base):
    __tablename__ = "quran_reference"
    id: Mapped[int] = pk()
    surah_number: Mapped[int] = mapped_column(Integer, nullable=False)
    surah_name: Mapped[str] = Str(64)
    ayah_number: Mapped[int] = mapped_column(Integer, nullable=False)
    text_uthmani: Mapped[str] = Txt(nullable=False)  # stored exactly as fetched, never edited
    source_name: Mapped[str] = Str()
    source_url: Mapped[str] = Str(1024)
    fetched_at: Mapped[datetime] = When()
    verified_by: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")


class ScheduleSlot(Base):
    __tablename__ = "schedule_slot"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    starts_at: Mapped[datetime] = When(index=True)  # UTC
    ends_at: Mapped[datetime] = When()
    lecture: Mapped[Lecture] = relationship(lazy="joined")


# ---------- Staff / audit ----------

class StaffUser(Base):
    __tablename__ = "staff_user"
    id: Mapped[int] = pk()
    email: Mapped[str] = Str(320, unique=True)
    password_hash: Mapped[str] = Str()
    name: Mapped[str] = Str()
    role: Mapped[str] = Str(32)  # editor / translation_reviewer / maajem_supervisor / presidency_viewer / admin
    status: Mapped[str] = Str(16, default="active")
    last_active_at: Mapped[datetime | None] = When(nullable=True)


class StaffSession(Base):
    __tablename__ = "staff_session"
    id: Mapped[int] = pk()
    user_id: Mapped[int] = fk("staff_user.id")
    token_hash: Mapped[str] = Str(128, unique=True)
    expires_at: Mapped[datetime] = When()


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = pk()
    actor_id: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    action: Mapped[str] = Str(64)
    entity: Mapped[str] = Str(64)
    entity_id: Mapped[str | None] = Str(64, nullable=True)
    diff: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = Created()


# ---------- معاجم ----------

class MaajemConversation(Base):
    __tablename__ = "maajem_conversation"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # anonymous random id
    scope_type: Mapped[str] = Str(16, default="all")  # all / lecture
    scope_lecture_id: Mapped[int | None] = fk("lecture.id", nullable=True, ondelete="SET NULL")
    created_at: Mapped[datetime] = Created()
    # anonymous random id kept in the visitor's localStorage (no account, no personal data): device history list
    device_id: Mapped[str | None] = Str(64, nullable=True, index=True)
    title: Mapped[str | None] = Str(200, nullable=True)  # first question; renamable from the device


class MaajemMessage(Base):
    __tablename__ = "maajem_message"
    id: Mapped[int] = pk()
    conversation_id: Mapped[str] = fk("maajem_conversation.id")
    role: Mapped[str] = Str(16)  # user / assistant
    text: Mapped[str] = Txt(nullable=False)
    language: Mapped[str | None] = Str(16, nullable=True)
    response_type: Mapped[str | None] = Str(32, nullable=True)
    created_at: Mapped[datetime] = Created()
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)


class MaajemCitation(Base):
    __tablename__ = "maajem_citation"
    id: Mapped[int] = pk()
    message_id: Mapped[int] = fk("maajem_message.id")
    lecture_id: Mapped[int] = fk("lecture.id")
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    segment_ids: Mapped[list] = mapped_column(JSON, nullable=False, default=list)


class MaajemQuestionLog(Base):
    __tablename__ = "maajem_question_log"
    id: Mapped[int] = pk()
    message_id: Mapped[int] = fk("maajem_message.id")
    normalised_question: Mapped[str] = Txt(nullable=False)
    topic_id: Mapped[int | None] = fk("topic.id", nullable=True, ondelete="SET NULL")
    answered: Mapped[bool] = Flag()
    unanswered_status: Mapped[str | None] = Str(16, nullable=True)  # needs_content / linked / ignored
    linked_lecture_id: Mapped[int | None] = fk("lecture.id", nullable=True, ondelete="SET NULL")
    added_to_report: Mapped[bool] = Flag()
    is_example: Mapped[bool] = Flag()


class MaajemFeedback(Base):
    __tablename__ = "maajem_feedback"
    id: Mapped[int] = pk()
    message_id: Mapped[int] = fk("maajem_message.id")
    kind: Mapped[str] = Str(16)  # helpful / not_helpful / report
    reason: Mapped[str | None] = Str(64, nullable=True)
    text: Mapped[str | None] = Txt()
    status: Mapped[str] = Str(16, default="new")  # new / in_review / resolved
    reference_number: Mapped[str | None] = Str(32, nullable=True, unique=True)
    created_at: Mapped[datetime] = Created()


class MaajemQualityReview(Base):
    __tablename__ = "maajem_quality_review"
    id: Mapped[int] = pk()
    message_id: Mapped[int] = fk("maajem_message.id")
    reviewer_id: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    verdict: Mapped[str] = Str(16)  # citation_ok / citation_wrong / unsupported
    notes: Mapped[str | None] = Txt()


class MaajemScopeSetting(Base):
    __tablename__ = "maajem_scope_setting"
    lecture_id: Mapped[int] = mapped_column(ForeignKey("lecture.id", ondelete="CASCADE"), primary_key=True)
    enabled_for_maajem: Mapped[bool] = Flag(True)


# ---------- Analytics / ops ----------

class ViewEvent(Base):
    __tablename__ = "view_event"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    event: Mapped[str] = Str(16)  # play / complete / caption_lang / dub_lang
    language_code: Mapped[str | None] = Str(16, nullable=True)
    created_at: Mapped[datetime] = Created()  # anonymous: no personal identifiers
    is_example: Mapped[bool] = Flag()


class AttendanceRecord(Base):
    __tablename__ = "attendance_record"
    id: Mapped[int] = pk()
    lecture_id: Mapped[int] = fk("lecture.id")
    source: Mapped[str] = Str(16)  # attendance_source: online / onsite / unknown / example
    value: Mapped[int] = mapped_column(Integer, nullable=False)
    period_start: Mapped[datetime] = When()
    period_end: Mapped[datetime] = When()
    is_example: Mapped[bool] = Flag()


class AnalystNote(Base):
    __tablename__ = "analyst_note"
    id: Mapped[int] = pk()
    period: Mapped[str] = Str(32)
    text: Mapped[str] = Txt(nullable=False)
    author_id: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    created_at: Mapped[datetime] = Created()


class ServiceHealthCheck(Base):
    __tablename__ = "service_health_check"
    id: Mapped[int] = pk()
    service: Mapped[str] = Str(64)
    status: Mapped[str] = Str(16)
    response_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    checked_at: Mapped[datetime] = Created()
    note: Mapped[str | None] = Txt()


# ---------- Admin dashboards migration (admin prompt §7.2) ----------

class FeatureSwitch(Base):
    """The 12 old «لوحة الخدمات» switches as real flags (read by the visitor site via /api/public/config)."""
    __tablename__ = "feature_switch"
    key: Mapped[str] = mapped_column(String(48), primary_key=True)
    enabled: Mapped[bool] = Flag(True)
    updated_by: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    updated_at: Mapped[datetime | None] = When(nullable=True)


class NawazilReply(Base):
    """Human-authored scholarly reply to a pending visitor question: source required, approved by a second person,
    internal record only (never fed to معاجم retrieval until the Presidency's process is confirmed, admin prompt §4.3)."""
    __tablename__ = "nawazil_reply"
    id: Mapped[int] = pk()
    question_id: Mapped[int] = fk("maajem_question_log.id")
    body: Mapped[str] = Txt(nullable=False)
    source_ref: Mapped[str] = Txt(nullable=False)  # official body reference text, or the lecture title + time
    source_lecture_id: Mapped[int | None] = fk("lecture.id", nullable=True, ondelete="SET NULL")
    source_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    author_id: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    status: Mapped[str] = Str(16, default="draft")  # draft / pending / approved / returned
    approver_id: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    approver_note: Mapped[str | None] = Txt()
    approved_at: Mapped[datetime | None] = When(nullable=True)
    created_at: Mapped[datetime] = Created()
    updated_at: Mapped[datetime | None] = When(nullable=True)
    is_example: Mapped[bool] = Flag()


class Recommendation(Base):
    """«التوصيات المرفوعة للرئاسة»: human-written only (no generation endpoint exists)."""
    __tablename__ = "recommendation"
    id: Mapped[int] = pk()
    order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    title: Mapped[str] = Str(200)
    body: Mapped[str] = Txt(nullable=False)
    author_id: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    author_name: Mapped[str | None] = Str(200, nullable=True)  # kept if the account is removed
    created_at: Mapped[datetime] = Created()
    updated_at: Mapped[datetime | None] = When(nullable=True)
    is_example: Mapped[bool] = Flag()


class ReportVersion(Base):
    """An approved presidency report: who approved which period, with the figures as they were."""
    __tablename__ = "report_version"
    id: Mapped[int] = pk()
    period: Mapped[str] = Str(32)  # start..end
    status: Mapped[str] = Str(16, default="approved")
    approved_by: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    approved_at: Mapped[datetime] = Created()
    snapshot_json: Mapped[dict] = mapped_column(JSON, nullable=False)


class KnowledgeLink(Base):
    __tablename__ = "knowledge_link"
    id: Mapped[int] = pk()
    a_segment_id: Mapped[int] = fk("transcript_segment.id")
    b_segment_id: Mapped[int] = fk("transcript_segment.id")
    created_by: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    created_at: Mapped[datetime] = Created()
    __table_args__ = (UniqueConstraint("a_segment_id", "b_segment_id"),)


class SegmentExclusion(Base):
    """«استبعاد من الفهرسة»: معاجم retrieval skips the segment; the transcript itself is never touched. Reversible."""
    __tablename__ = "segment_exclusion"
    segment_id: Mapped[int] = mapped_column(ForeignKey("transcript_segment.id", ondelete="CASCADE"), primary_key=True)
    excluded_by: Mapped[int | None] = fk("staff_user.id", nullable=True, ondelete="SET NULL")
    excluded_at: Mapped[datetime] = Created()
    reason: Mapped[str | None] = Txt()


class StaffTotp(Base):
    __tablename__ = "staff_totp"
    staff_id: Mapped[int] = mapped_column(ForeignKey("staff_user.id", ondelete="CASCADE"), primary_key=True)
    secret_enc: Mapped[str] = Str(255)
    enabled_at: Mapped[datetime | None] = When(nullable=True)  # None while enrolling (not yet confirmed)


# ---------- Live translation & dubbing (external links, not catalogue lectures) ----------

class DubSource(Base):
    """One ingested lecture link, upload, or pasted text. Shared by every language and every listener."""
    __tablename__ = "dub_source"
    id: Mapped[int] = pk()
    source_key: Mapped[str] = Str(64, unique=True)  # sha256 of the canonical input
    kind: Mapped[str] = Str(16)  # youtube / direct / hls / upload / text
    mode: Mapped[str] = Str(16, default="vod")  # vod / live / text
    url: Mapped[str | None] = Str(2048, nullable=True)
    title: Mapped[str | None] = Str(512, nullable=True)
    duration_s: Mapped[float | None] = mapped_column(nullable=True)
    topic: Mapped[str | None] = Str(200, nullable=True)  # staff-set; otherwise dashboards use the title
    resolver: Mapped[str | None] = Str(32, nullable=True)
    transcript_status: Mapped[str] = Str(16, default="pending")  # pending / ready / failed
    mock: Mapped[bool] = Flag()  # transcript is the labelled sample, not the lecture
    error_code: Mapped[str | None] = Str(32, nullable=True)
    youtube_id: Mapped[str | None] = Str(32, nullable=True)
    media_path: Mapped[str | None] = Str(1024, nullable=True)  # local upload or downloaded audio, under CACHE_DIR
    created_at: Mapped[datetime] = Created()


class DubSegment(Base):
    """Arabic cue, produced once per source (captions, speech-to-text, pasted text, or a labelled mock)."""
    __tablename__ = "dub_segment"
    id: Mapped[int] = pk()
    source_id: Mapped[int] = fk("dub_source.id")
    idx: Mapped[int] = mapped_column(Integer, nullable=False)
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    end_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    ar_text: Mapped[str] = Txt(nullable=False)
    heard_text: Mapped[str | None] = Txt()  # speech-to-text before a verified Quran replacement
    kind: Mapped[str] = Str(16, default="speech")  # speech / quran / hadith / unclear
    quran_ref: Mapped[str | None] = Str(32, nullable=True)
    quran_surah: Mapped[str | None] = Str(64, nullable=True)
    quran_verified: Mapped[bool] = Flag()
    translation_credit: Mapped[str | None] = Txt()
    origin: Mapped[str] = Str(16, default="stt")  # stt / captions / text / mock
    duck: Mapped[bool] = Flag(True)  # false: leave the original recitation audible (verified Quran)
    __table_args__ = (UniqueConstraint("source_id", "idx"),)


class DubJob(Base):
    """One target language for a source. A second visitor of the same link reuses the source transcript."""
    __tablename__ = "dub_job"
    id: Mapped[int] = pk()
    source_id: Mapped[int] = fk("dub_source.id")
    lang: Mapped[str] = Str(16)
    status: Mapped[str] = Str(16, default="queued")  # queued / running / ready / failed
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    allow_mock: Mapped[bool] = Flag()
    mock: Mapped[bool] = Flag()
    lower_confidence: Mapped[bool] = Flag()
    stt_provider: Mapped[str | None] = Str(32, nullable=True)
    mt_provider: Mapped[str | None] = Str(32, nullable=True)
    tts_provider: Mapped[str | None] = Str(32, nullable=True)
    voice_id: Mapped[str | None] = Str(80, nullable=True)
    error_code: Mapped[str | None] = Str(32, nullable=True)
    t_first_subtitle_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    t_first_audio_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    audio_seconds: Mapped[float] = mapped_column(nullable=False, default=0)  # seconds sent to paid/quota STT
    started_at: Mapped[datetime | None] = When(nullable=True)
    finished_at: Mapped[datetime | None] = When(nullable=True)
    created_at: Mapped[datetime] = Created()
    is_example: Mapped[bool] = Flag()


class DubRendition(Base):
    __tablename__ = "dub_rendition"
    id: Mapped[int] = pk()
    segment_id: Mapped[int] = fk("dub_segment.id")
    job_id: Mapped[int] = fk("dub_job.id")
    lang: Mapped[str] = Str(16)
    text: Mapped[str] = Txt(nullable=False)
    mt: Mapped[bool] = Flag()
    lower_confidence: Mapped[bool] = Flag()
    provider: Mapped[str | None] = Str(32, nullable=True)
    audio_rel: Mapped[str | None] = Str(1024, nullable=True)
    tts: Mapped[str] = Str(16, default="none")  # server / browser / none
    __table_args__ = (UniqueConstraint("segment_id", "lang"),)


class DubEvent(Base):
    """Privacy-respecting usage log. No names, emails, IPs, or transcripts."""
    __tablename__ = "dub_event"
    id: Mapped[int] = pk()
    type: Mapped[str] = Str(32)  # session_start / lecture_view / watch_progress / dub_job / question_asked
    session_id: Mapped[str | None] = Str(64, nullable=True, index=True)
    source_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    lang: Mapped[str | None] = Str(16, nullable=True)
    mode: Mapped[str | None] = Str(16, nullable=True)
    status: Mapped[str | None] = Str(16, nullable=True)
    error_code: Mapped[str | None] = Str(32, nullable=True)
    position_s: Mapped[float | None] = mapped_column(nullable=True)
    duration_s: Mapped[float | None] = mapped_column(nullable=True)
    watch_s: Mapped[float | None] = mapped_column(nullable=True)
    t_first_subtitle_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    t_first_audio_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = Created()
    is_example: Mapped[bool] = Flag()


class DubQuestion(Base):
    """Visitor question from the dubbing screen. Staff write the answer; nothing is generated."""
    __tablename__ = "dub_question"
    id: Mapped[int] = pk()
    source_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    lang: Mapped[str] = Str(16, default="ar")
    text: Mapped[str] = Txt(nullable=False)
    normalised: Mapped[str] = Txt(nullable=False)
    status: Mapped[str] = Str(16, default="unanswered")  # unanswered / answered
    answer_text: Mapped[str | None] = Txt()
    citation: Mapped[str | None] = Txt()
    answered_by: Mapped[str | None] = Str(200, nullable=True)  # staff name, never a sheikh unless the citation says so
    answered_role: Mapped[str | None] = Str(64, nullable=True)
    answered_at: Mapped[datetime | None] = When(nullable=True)
    created_at: Mapped[datetime] = Created()
    is_example: Mapped[bool] = Flag()


class MetricCounter(Base):
    """Aggregated anonymous counters (admin prompt §7.3): no IPs, no ids. One row per (day, hour, metric, dimension)."""
    __tablename__ = "metric_counter"
    id: Mapped[int] = pk()
    day: Mapped[str] = Str(10, index=True)  # YYYY-MM-DD (UTC)
    hour: Mapped[int] = mapped_column(Integer, nullable=False)
    metric: Mapped[str] = Str(32)  # zubda_open / clip_open / quiz_score / quiz_count / country / return_7d / ...
    dimension: Mapped[str] = Str(32, default="")
    value: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_example: Mapped[bool] = Flag()
    __table_args__ = (UniqueConstraint("day", "hour", "metric", "dimension", "is_example"),)
