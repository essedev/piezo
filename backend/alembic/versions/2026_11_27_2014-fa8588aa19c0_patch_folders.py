"""patch folders: one level of folders in the library, and the folder of each patch

Revision ID: fa8588aa19c0
Revises: fec8f6eb2117
Create Date: 2026-11-27 20:14:07.661426

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "fa8588aa19c0"
down_revision: str | Sequence[str] | None = "fec8f6eb2117"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "patch_folder",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["user.id"], name=op.f("fk_patch_folder_user_id_user")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_patch_folder")),
    )
    op.create_index(
        "uq_patch_folder_name_active",
        "patch_folder",
        ["user_id", sa.literal_column("lower(name)")],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.add_column("patch", sa.Column("folder_id", sa.Uuid(), nullable=True))
    op.create_index(op.f("ix_patch_folder_id"), "patch", ["folder_id"], unique=False)
    op.create_foreign_key(
        op.f("fk_patch_folder_id_patch_folder"), "patch", "patch_folder", ["folder_id"], ["id"]
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f("fk_patch_folder_id_patch_folder"), "patch", type_="foreignkey")
    op.drop_index(op.f("ix_patch_folder_id"), table_name="patch")
    op.drop_column("patch", "folder_id")
    op.drop_index(
        "uq_patch_folder_name_active",
        table_name="patch_folder",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("patch_folder")
