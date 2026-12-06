"""zubda key terms

Revision ID: 0003
Revises: 0002
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = '0003'
down_revision: Union[str, None] = '0002'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('zubda', sa.Column('key_terms', sa.JSON(), nullable=False, server_default='[]'))


def downgrade() -> None:
    op.drop_column('zubda', 'key_terms')
