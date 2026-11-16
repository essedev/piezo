"""The shared undo history of the live patch: stacks, client, request id and coalescing key.

Changes recorded before this revision stay out of the stacks: there is nothing to undo yet.

Revision ID: e3224ce1e4b3
Revises: 2a3dfb45a830
Create Date: 2026-11-16 20:01:35.208507

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e3224ce1e4b3"
down_revision: str | Sequence[str] | None = "2a3dfb45a830"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("patch_change", sa.Column("client", sa.Text(), nullable=True))
    op.add_column("patch_change", sa.Column("request_id", sa.Text(), nullable=True))
    op.add_column("patch_change", sa.Column("coalesce_key", sa.Text(), nullable=True))
    op.add_column("patch_change", sa.Column("stack", sa.Text(), nullable=True))
    op.create_check_constraint(
        op.f("ck_patch_change_stack"), "patch_change", "stack IN ('undo', 'redo')"
    )
    op.create_index(
        "ix_patch_change_stack",
        "patch_change",
        ["live_patch_id", "stack", "version"],
        unique=False,
        postgresql_where=sa.text("stack IS NOT NULL"),
    )
    op.create_index(
        "uq_patch_change_request_id",
        "patch_change",
        ["live_patch_id", "request_id"],
        unique=True,
        postgresql_where=sa.text("request_id IS NOT NULL"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        "uq_patch_change_request_id",
        table_name="patch_change",
        postgresql_where=sa.text("request_id IS NOT NULL"),
    )
    op.drop_index(
        "ix_patch_change_stack",
        table_name="patch_change",
        postgresql_where=sa.text("stack IS NOT NULL"),
    )
    op.drop_constraint(op.f("ck_patch_change_stack"), "patch_change", type_="check")
    op.drop_column("patch_change", "stack")
    op.drop_column("patch_change", "coalesce_key")
    op.drop_column("patch_change", "request_id")
    op.drop_column("patch_change", "client")
