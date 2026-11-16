"""Users, live patch with its history, saved patches (M3).

patch_change.oauth_client_id has no foreign key yet: oauth_client arrives with M4, which adds it.

Revision ID: af1e9812f629
Revises:
Create Date: 2026-11-16 19:20:09.042145

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "af1e9812f629"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "user",
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("display_name", sa.Text(), nullable=False),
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
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("email = lower(email)", name=op.f("ck_user_email_lowercase")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user")),
    )
    op.create_index(
        "uq_user_email_active",
        "user",
        ["email"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "live_patch",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("patch", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("version", sa.Integer(), server_default="0", nullable=False),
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
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], name=op.f("fk_live_patch_user_id_user")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_live_patch")),
        sa.UniqueConstraint("id", "user_id", name=op.f("uq_live_patch_id_user_id")),
    )
    op.create_index(
        "uq_live_patch_user_id_active",
        "live_patch",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "patch",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("graph", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("parent_id", sa.Uuid(), nullable=True),
        sa.Column("origin", sa.Text(), nullable=False),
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
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("origin IN ('user', 'llm')", name=op.f("ck_patch_origin")),
        sa.ForeignKeyConstraint(["parent_id"], ["patch.id"], name=op.f("fk_patch_parent_id_patch")),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], name=op.f("fk_patch_user_id_user")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_patch")),
    )
    op.create_index(
        "ix_patch_user_id_active",
        "patch",
        ["user_id"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "patch_change",
        sa.Column("live_patch_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("actor", sa.Text(), nullable=False),
        sa.Column("oauth_client_id", sa.Uuid(), nullable=True),
        sa.Column("ops", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("inverse", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("undoes", sa.Uuid(), nullable=True),
        sa.Column("redoes", sa.Uuid(), nullable=True),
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
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("actor IN ('user', 'llm')", name=op.f("ck_patch_change_actor")),
        sa.CheckConstraint(
            "undoes IS NULL OR redoes IS NULL", name=op.f("ck_patch_change_undo_or_redo")
        ),
        sa.CheckConstraint("version > 0", name=op.f("ck_patch_change_version_positive")),
        sa.ForeignKeyConstraint(
            ["live_patch_id", "user_id"],
            ["live_patch.id", "live_patch.user_id"],
            name=op.f("fk_patch_change_live_patch_id_user_id_live_patch"),
        ),
        sa.ForeignKeyConstraint(
            ["redoes"], ["patch_change.id"], name=op.f("fk_patch_change_redoes_patch_change")
        ),
        sa.ForeignKeyConstraint(
            ["undoes"], ["patch_change.id"], name=op.f("fk_patch_change_undoes_patch_change")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_patch_change")),
        sa.UniqueConstraint(
            "live_patch_id", "version", name=op.f("uq_patch_change_live_patch_id_version")
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("patch_change")
    op.drop_index(
        "ix_patch_user_id_active",
        table_name="patch",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("patch")
    op.drop_index(
        "uq_live_patch_user_id_active",
        table_name="live_patch",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("live_patch")
    op.drop_index(
        "uq_user_email_active", table_name="user", postgresql_where=sa.text("deleted_at IS NULL")
    )
    op.drop_table("user")
