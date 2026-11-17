"""The document model of the live patch and the reason of a change.

live_patch gets the saved patch it edits (document_id) and the version last saved or opened
(saved_version); patch_change gets the note an MCP client gives for a change and, on changes
that open a document or start a new patch, the document before and after them. Existing live
patches become untitled: clean if still at version 0 (the first template, untouched), dirty
otherwise, because their content is saved nowhere.

Revision ID: d916a987f98a
Revises: 4169556093b0
Create Date: 2026-11-17 08:34:05.479425

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "d916a987f98a"
down_revision: str | Sequence[str] | None = "4169556093b0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("live_patch", sa.Column("document_id", sa.Uuid(), nullable=True))
    op.add_column("live_patch", sa.Column("saved_version", sa.Integer(), nullable=True))
    op.create_foreign_key(
        op.f("fk_live_patch_document_id_patch"), "live_patch", "patch", ["document_id"], ["id"]
    )
    op.add_column("patch_change", sa.Column("note", sa.Text(), nullable=True))
    op.add_column(
        "patch_change",
        sa.Column("document_switch", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_patch_change_note_length"), "patch_change", "char_length(note) <= 160"
    )
    op.execute("UPDATE live_patch SET saved_version = 0 WHERE version = 0")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f("ck_patch_change_note_length"), "patch_change", type_="check")
    op.drop_column("patch_change", "document_switch")
    op.drop_column("patch_change", "note")
    op.drop_constraint(op.f("fk_live_patch_document_id_patch"), "live_patch", type_="foreignkey")
    op.drop_column("live_patch", "saved_version")
    op.drop_column("live_patch", "document_id")
