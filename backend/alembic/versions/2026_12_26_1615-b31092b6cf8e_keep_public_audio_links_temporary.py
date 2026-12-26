"""keep public audio links temporary

Revision ID: b31092b6cf8e
Revises: 0eeaf3c3c69c
Create Date: 2026-12-26 16:15:12.295481

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b31092b6cf8e"
down_revision: str | Sequence[str] | None = "0eeaf3c3c69c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "audio_file", sa.Column("link_expires_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.execute("""
        UPDATE audio_file AS a SET link_expires_at = COALESCE(
            a.expires_at,
            (SELECT r.created_at FROM song_render AS r WHERE r.id = a.song_render_id)
                + interval '24 hours',
            a.created_at + interval '24 hours'
        )
    """)
    op.alter_column("audio_file", "link_expires_at", nullable=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("audio_file", "link_expires_at")
