"""Admin dashboards migration: feature switches, nawazil replies, recommendations, report versions, knowledge links and
exclusions, staff TOTP, anonymous metric counters (admin prompt §7.2). Apply to local and staging only.

Revision ID: 0006
Revises: 0005
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = '0006'
down_revision: Union[str, None] = '0005'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

staff = lambda name: sa.Column(name, sa.Integer(), sa.ForeignKey('staff_user.id', ondelete='SET NULL'), nullable=True, index=True)  # noqa: E731


def upgrade() -> None:
    op.create_table('feature_switch',
                    sa.Column('key', sa.String(48), primary_key=True),
                    sa.Column('enabled', sa.Boolean(), nullable=False),
                    staff('updated_by'), sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True))
    op.create_table('nawazil_reply',
                    sa.Column('id', sa.Integer(), primary_key=True),
                    sa.Column('question_id', sa.Integer(), sa.ForeignKey('maajem_question_log.id', ondelete='CASCADE'), nullable=False, index=True),
                    sa.Column('body', sa.Text(), nullable=False), sa.Column('source_ref', sa.Text(), nullable=False),
                    sa.Column('source_lecture_id', sa.Integer(), sa.ForeignKey('lecture.id', ondelete='SET NULL'), nullable=True, index=True),
                    sa.Column('source_ms', sa.Integer(), nullable=True), staff('author_id'),
                    sa.Column('status', sa.String(16), nullable=False), staff('approver_id'),
                    sa.Column('approver_note', sa.Text(), nullable=True), sa.Column('approved_at', sa.DateTime(timezone=True), nullable=True),
                    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False), sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
                    sa.Column('is_example', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table('recommendation',
                    sa.Column('id', sa.Integer(), primary_key=True), sa.Column('order', sa.Integer(), nullable=False),
                    sa.Column('title', sa.String(200), nullable=False), sa.Column('body', sa.Text(), nullable=False),
                    staff('author_id'), sa.Column('author_name', sa.String(200), nullable=True),
                    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False), sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
                    sa.Column('is_example', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table('report_version',
                    sa.Column('id', sa.Integer(), primary_key=True), sa.Column('period', sa.String(32), nullable=False),
                    sa.Column('status', sa.String(16), nullable=False), staff('approved_by'),
                    sa.Column('approved_at', sa.DateTime(timezone=True), nullable=False), sa.Column('snapshot_json', sa.JSON(), nullable=False))
    op.create_table('knowledge_link',
                    sa.Column('id', sa.Integer(), primary_key=True),
                    sa.Column('a_segment_id', sa.Integer(), sa.ForeignKey('transcript_segment.id', ondelete='CASCADE'), nullable=False, index=True),
                    sa.Column('b_segment_id', sa.Integer(), sa.ForeignKey('transcript_segment.id', ondelete='CASCADE'), nullable=False, index=True),
                    staff('created_by'), sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
                    sa.UniqueConstraint('a_segment_id', 'b_segment_id'))
    op.create_table('segment_exclusion',
                    sa.Column('segment_id', sa.Integer(), sa.ForeignKey('transcript_segment.id', ondelete='CASCADE'), primary_key=True),
                    staff('excluded_by'), sa.Column('excluded_at', sa.DateTime(timezone=True), nullable=False), sa.Column('reason', sa.Text(), nullable=True))
    op.create_table('staff_totp',
                    sa.Column('staff_id', sa.Integer(), sa.ForeignKey('staff_user.id', ondelete='CASCADE'), primary_key=True),
                    sa.Column('secret_enc', sa.String(255), nullable=False), sa.Column('enabled_at', sa.DateTime(timezone=True), nullable=True))
    op.create_table('metric_counter',
                    sa.Column('id', sa.Integer(), primary_key=True), sa.Column('day', sa.String(10), nullable=False, index=True),
                    sa.Column('hour', sa.Integer(), nullable=False), sa.Column('metric', sa.String(32), nullable=False),
                    sa.Column('dimension', sa.String(32), nullable=False), sa.Column('value', sa.Integer(), nullable=False),
                    sa.Column('is_example', sa.Boolean(), nullable=False, server_default=sa.false()),
                    sa.UniqueConstraint('day', 'hour', 'metric', 'dimension', 'is_example'))


def downgrade() -> None:
    for t in ('metric_counter', 'staff_totp', 'segment_exclusion', 'knowledge_link', 'report_version', 'recommendation',
              'nawazil_reply', 'feature_switch'):
        op.drop_table(t)
