"""is_example on view_event and maajem_question_log (M8 analytics «مثال» marking)

Revision ID: 0005
Revises: 0004
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = '0005'
down_revision: Union[str, None] = '0004'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    for t in ('view_event', 'maajem_question_log'):
        with op.batch_alter_table(t) as b:
            b.add_column(sa.Column('is_example', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    for t in ('maajem_question_log', 'view_event'):
        with op.batch_alter_table(t) as b:
            b.drop_column('is_example')
