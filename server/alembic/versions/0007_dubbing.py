"""External-lecture dubbing: sources, cues, renditions, usage events, visitor questions.

Works on SQLite (local and the free Render disk) and on Postgres when DATABASE_URL is set.

Revision ID: 0007
Revises: 0006
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0007"
down_revision: Union[str, None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "dub_source",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source_key", sa.String(64), nullable=False, unique=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("mode", sa.String(16), nullable=False),
        sa.Column("url", sa.String(2048), nullable=True),
        sa.Column("title", sa.String(512), nullable=True),
        sa.Column("duration_s", sa.Float(), nullable=True),
        sa.Column("topic", sa.String(200), nullable=True),
        sa.Column("resolver", sa.String(32), nullable=True),
        sa.Column("transcript_status", sa.String(16), nullable=False),
        sa.Column("mock", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("error_code", sa.String(32), nullable=True),
        sa.Column("youtube_id", sa.String(32), nullable=True),
        sa.Column("media_path", sa.String(1024), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "dub_segment",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source_id", sa.Integer(), sa.ForeignKey("dub_source.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("idx", sa.Integer(), nullable=False),
        sa.Column("start_ms", sa.Integer(), nullable=False),
        sa.Column("end_ms", sa.Integer(), nullable=False),
        sa.Column("ar_text", sa.Text(), nullable=False),
        sa.Column("heard_text", sa.Text(), nullable=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("quran_ref", sa.String(32), nullable=True),
        sa.Column("quran_surah", sa.String(64), nullable=True),
        sa.Column("quran_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("translation_credit", sa.Text(), nullable=True),
        sa.Column("origin", sa.String(16), nullable=False),
        sa.Column("duck", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.UniqueConstraint("source_id", "idx"),
    )
    op.create_table(
        "dub_job",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source_id", sa.Integer(), sa.ForeignKey("dub_source.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("lang", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("progress", sa.Integer(), nullable=False),
        sa.Column("allow_mock", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("mock", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("lower_confidence", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("stt_provider", sa.String(32), nullable=True),
        sa.Column("mt_provider", sa.String(32), nullable=True),
        sa.Column("tts_provider", sa.String(32), nullable=True),
        sa.Column("voice_id", sa.String(80), nullable=True),
        sa.Column("error_code", sa.String(32), nullable=True),
        sa.Column("t_first_subtitle_ms", sa.Integer(), nullable=True),
        sa.Column("t_first_audio_ms", sa.Integer(), nullable=True),
        sa.Column("audio_seconds", sa.Float(), nullable=False, server_default="0"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_example", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "dub_rendition",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("segment_id", sa.Integer(), sa.ForeignKey("dub_segment.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("job_id", sa.Integer(), sa.ForeignKey("dub_job.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("lang", sa.String(16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("mt", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("lower_confidence", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("provider", sa.String(32), nullable=True),
        sa.Column("audio_rel", sa.String(1024), nullable=True),
        sa.Column("tts", sa.String(16), nullable=False),
        sa.UniqueConstraint("segment_id", "lang"),
    )
    op.create_table(
        "dub_event",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("type", sa.String(32), nullable=False),
        sa.Column("session_id", sa.String(64), nullable=True, index=True),
        sa.Column("source_id", sa.Integer(), nullable=True, index=True),
        sa.Column("lang", sa.String(16), nullable=True),
        sa.Column("mode", sa.String(16), nullable=True),
        sa.Column("status", sa.String(16), nullable=True),
        sa.Column("error_code", sa.String(32), nullable=True),
        sa.Column("position_s", sa.Float(), nullable=True),
        sa.Column("duration_s", sa.Float(), nullable=True),
        sa.Column("watch_s", sa.Float(), nullable=True),
        sa.Column("t_first_subtitle_ms", sa.Integer(), nullable=True),
        sa.Column("t_first_audio_ms", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_example", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "dub_question",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source_id", sa.Integer(), nullable=True, index=True),
        sa.Column("lang", sa.String(16), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("normalised", sa.Text(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("answer_text", sa.Text(), nullable=True),
        sa.Column("citation", sa.Text(), nullable=True),
        sa.Column("answered_by", sa.String(200), nullable=True),
        sa.Column("answered_role", sa.String(64), nullable=True),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_example", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    for name in ("dub_question", "dub_event", "dub_rendition", "dub_job", "dub_segment", "dub_source"):
        op.drop_table(name)
