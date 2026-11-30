"""Persist teaching style separately from source scope."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade():
    op.add_column("conversations", sa.Column("pedagogy", sa.String(), nullable=False, server_default="professor"))


def downgrade():
    op.drop_column("conversations", "pedagogy")
