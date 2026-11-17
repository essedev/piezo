"""The title of an untitled live patch: the demo's or moment's it was opened from.

Shown as the patch's name while it has no document; undo and redo bring it back through the
document_switch of the change that opened it, which now carries it on both sides.

Revision ID: 35296e56ab59
Revises: b0d27685b616
Create Date: 2026-11-17 12:26:38.805237

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "35296e56ab59"
down_revision: str | Sequence[str] | None = "b0d27685b616"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("live_patch", sa.Column("title", sa.Text(), nullable=True))
    op.create_check_constraint(
        op.f("ck_live_patch_title_length"), "live_patch", "char_length(title) <= 120"
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f("ck_live_patch_title_length"), "live_patch", type_="check")
    op.drop_column("live_patch", "title")
