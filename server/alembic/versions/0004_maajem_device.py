"""maajem conversation device id + title (M6 device history)

Revision ID: 0004
Revises: 0003
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = '0004'
down_revision: Union[str, None] = '0003'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('maajem_conversation') as b:
        b.add_column(sa.Column('device_id', sa.String(64), nullable=True))
        b.add_column(sa.Column('title', sa.String(200), nullable=True))
        b.create_index('ix_maajem_conversation_device_id', ['device_id'])


def downgrade() -> None:
    with op.batch_alter_table('maajem_conversation') as b:
        b.drop_index('ix_maajem_conversation_device_id')
        b.drop_column('title')
        b.drop_column('device_id')
