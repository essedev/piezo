"""The OAuth authorization server of /mcp: clients, pending requests, grants, tokens, the
rate limit log of the public endpoints, and the foreign key of patch_change.oauth_client_id (M4).

Revision ID: 67d90144ac91
Revises: e3224ce1e4b3
Create Date: 2026-11-16 20:50:12.995343

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "67d90144ac91"
down_revision: str | Sequence[str] | None = "e3224ce1e4b3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "oauth_attempt",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("ip", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("kind IN ('authorize', 'register')", name=op.f("ck_oauth_attempt_kind")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_oauth_attempt")),
    )
    op.create_index("ix_oauth_attempt_created_at", "oauth_attempt", ["created_at"], unique=False)
    op.create_index(
        "ix_oauth_attempt_kind_ip_created_at",
        "oauth_attempt",
        ["kind", "ip", "created_at"],
        unique=False,
    )
    op.create_table(
        "oauth_client",
        sa.Column("client_id", sa.Text(), nullable=False),
        sa.Column("registration", sa.Text(), nullable=False),
        sa.Column("metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("metadata_expires_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint(
            "registration IN ('metadata_document', 'dynamic')",
            name=op.f("ck_oauth_client_registration"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_oauth_client")),
    )
    op.create_index(
        "uq_oauth_client_client_id_active",
        "oauth_client",
        ["client_id"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "oauth_grant",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("oauth_client_id", sa.Uuid(), nullable=False),
        sa.Column("scopes", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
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
            ["oauth_client_id"],
            ["oauth_client.id"],
            name=op.f("fk_oauth_grant_oauth_client_id_oauth_client"),
        ),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], name=op.f("fk_oauth_grant_user_id_user")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_oauth_grant")),
    )
    op.create_index(
        "ix_oauth_grant_oauth_client_id", "oauth_grant", ["oauth_client_id"], unique=False
    )
    op.create_index("ix_oauth_grant_user_id", "oauth_grant", ["user_id"], unique=False)
    op.create_table(
        "oauth_request",
        sa.Column("request_hash", sa.Text(), nullable=False),
        sa.Column("oauth_client_id", sa.Uuid(), nullable=False),
        sa.Column("redirect_uri", sa.Text(), nullable=False),
        sa.Column("scopes", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column("state", sa.Text(), nullable=True),
        sa.Column("code_challenge", sa.Text(), nullable=False),
        sa.Column("resource", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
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
            ["oauth_client_id"],
            ["oauth_client.id"],
            name=op.f("fk_oauth_request_oauth_client_id_oauth_client"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_oauth_request")),
        sa.UniqueConstraint("request_hash", name=op.f("uq_oauth_request_request_hash")),
    )
    op.create_index("ix_oauth_request_expires_at", "oauth_request", ["expires_at"], unique=False)
    op.create_table(
        "oauth_token",
        sa.Column("grant_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column("scopes", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column("resource", sa.Text(), nullable=False),
        sa.Column("code_challenge", sa.Text(), nullable=True),
        sa.Column("redirect_uri", sa.Text(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint(
            "kind IN ('code', 'access', 'refresh')", name=op.f("ck_oauth_token_kind")
        ),
        sa.ForeignKeyConstraint(
            ["grant_id"], ["oauth_grant.id"], name=op.f("fk_oauth_token_grant_id_oauth_grant")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_oauth_token")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_oauth_token_token_hash")),
    )
    op.create_index("ix_oauth_token_grant_id", "oauth_token", ["grant_id"], unique=False)
    op.create_foreign_key(
        op.f("fk_patch_change_oauth_client_id_oauth_client"),
        "patch_change",
        "oauth_client",
        ["oauth_client_id"],
        ["id"],
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        op.f("fk_patch_change_oauth_client_id_oauth_client"), "patch_change", type_="foreignkey"
    )
    op.drop_index("ix_oauth_token_grant_id", table_name="oauth_token")
    op.drop_table("oauth_token")
    op.drop_index("ix_oauth_request_expires_at", table_name="oauth_request")
    op.drop_table("oauth_request")
    op.drop_index("ix_oauth_grant_user_id", table_name="oauth_grant")
    op.drop_index("ix_oauth_grant_oauth_client_id", table_name="oauth_grant")
    op.drop_table("oauth_grant")
    op.drop_index(
        "uq_oauth_client_client_id_active",
        table_name="oauth_client",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("oauth_client")
    op.drop_index("ix_oauth_attempt_kind_ip_created_at", table_name="oauth_attempt")
    op.drop_index("ix_oauth_attempt_created_at", table_name="oauth_attempt")
    op.drop_table("oauth_attempt")
