"""user preferences: the optional features of the page each user turned on or off

Revision ID: 6b8b20d4dd44
Revises: 790ec75b06e3
Create Date: 2026-11-24 13:06:05.956922

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "6b8b20d4dd44"
down_revision: str | Sequence[str] | None = "790ec75b06e3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "user",
        sa.Column(
            "preferences",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("user", "preferences")
