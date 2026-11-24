"""songs: the song documents and their renders, whose files hang on audio_file

Revision ID: fec8f6eb2117
Revises: d52e05624fd4
Create Date: 2026-11-24 13:39:15.126301

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "fec8f6eb2117"
down_revision: str | Sequence[str] | None = "d52e05624fd4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "song",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("document", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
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
        sa.CheckConstraint("char_length(title) <= 120", name=op.f("ck_song_title_length")),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], name=op.f("fk_song_user_id_user")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_song")),
    )
    op.create_index(
        "ix_song_user_id_active",
        "song",
        ["user_id", "updated_at"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "song_render",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("song_id", sa.Uuid(), nullable=False),
        sa.Column("song_version", sa.Integer(), nullable=False),
        sa.Column("document", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("engine_version", sa.Text(), nullable=False),
        sa.Column("stems", sa.Boolean(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("progress", sa.Double(), nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("report", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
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
            "status IN ('queued', 'rendering', 'done', 'failed')",
            name=op.f("ck_song_render_status"),
        ),
        sa.CheckConstraint("progress BETWEEN 0 AND 1", name=op.f("ck_song_render_progress")),
        sa.ForeignKeyConstraint(["song_id"], ["song.id"], name=op.f("fk_song_render_song_id_song")),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], name=op.f("fk_song_render_user_id_user")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_song_render")),
    )
    op.create_index("ix_song_render_expires_at", "song_render", ["expires_at"], unique=False)
    op.create_index(
        "ix_song_render_song_id_song_version",
        "song_render",
        ["song_id", "song_version"],
        unique=False,
    )
    op.create_index("ix_song_render_status", "song_render", ["status"], unique=False)
    op.add_column("audio_file", sa.Column("song_render_id", sa.Uuid(), nullable=True))
    op.add_column("audio_file", sa.Column("track_id", sa.Text(), nullable=True))
    op.create_index(
        op.f("ix_audio_file_song_render_id"), "audio_file", ["song_render_id"], unique=False
    )
    op.create_foreign_key(
        op.f("fk_audio_file_song_render_id_song_render"),
        "audio_file",
        "song_render",
        ["song_render_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        op.f("fk_audio_file_song_render_id_song_render"), "audio_file", type_="foreignkey"
    )
    op.drop_index(op.f("ix_audio_file_song_render_id"), table_name="audio_file")
    op.drop_column("audio_file", "track_id")
    op.drop_column("audio_file", "song_render_id")
    op.drop_index("ix_song_render_status", table_name="song_render")
    op.drop_index("ix_song_render_song_id_song_version", table_name="song_render")
    op.drop_index("ix_song_render_expires_at", table_name="song_render")
    op.drop_table("song_render")
    op.drop_index(
        "ix_song_user_id_active", table_name="song", postgresql_where=sa.text("deleted_at IS NULL")
    )
    op.drop_table("song")
