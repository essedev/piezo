"""song exports and loop renders

Revision ID: cbc4a141d4a2
Revises: b31092b6cf8e
Create Date: 2026-12-26 16:16:18.799912

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "cbc4a141d4a2"
down_revision: str | Sequence[str] | None = "b31092b6cf8e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("audio_file", sa.Column("wav", sa.LargeBinary(), nullable=True))
    op.add_column("song_render", sa.Column("stems_token", sa.Text(), nullable=True))
    op.create_unique_constraint("uq_song_render_stems_token", "song_render", ["stems_token"])
    op.add_column(
        "song_render",
        sa.Column("loop", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("song_render", "loop")
    op.drop_column("song_render", "stems_token")
    op.drop_column("audio_file", "wav")
