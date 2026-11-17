"""Moments, their renders with the FLAC audio, and the user's annotations (M5).

moment keeps a snapshot of the patch and the notes played on it; render one row per moment and
engine.wasm, with the features measured on it; render_audio the compressed audio, apart so
that reading renders never reads it; annotation the user's valence, arousal and words. No
embedding column yet: it arrives with the CLAP model, which fixes its dimension.

Revision ID: b0d27685b616
Revises: d916a987f98a
Create Date: 2026-11-17 12:11:32.158137

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "b0d27685b616"
down_revision: str | Sequence[str] | None = "d916a987f98a"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "moment",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("patch", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("patch_id", sa.Uuid(), nullable=True),
        sa.Column("notes", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("duration_s", sa.Double(), nullable=False),
        sa.Column("tempo_bpm", sa.Double(), nullable=True),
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
        sa.CheckConstraint("char_length(title) <= 120", name=op.f("ck_moment_title_length")),
        sa.CheckConstraint(
            "duration_s > 0 AND duration_s <= 60.0", name=op.f("ck_moment_duration")
        ),
        sa.CheckConstraint("tempo_bpm BETWEEN 20.0 AND 400.0", name=op.f("ck_moment_tempo")),
        sa.ForeignKeyConstraint(["patch_id"], ["patch.id"], name=op.f("fk_moment_patch_id_patch")),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], name=op.f("fk_moment_user_id_user")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_moment")),
        sa.UniqueConstraint("id", "user_id", name=op.f("uq_moment_id_user_id")),
    )
    op.create_index(
        "ix_moment_user_id_active",
        "moment",
        ["user_id", "created_at"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "render",
        sa.Column("moment_id", sa.Uuid(), nullable=False),
        sa.Column("engine_version", sa.Text(), nullable=False),
        sa.Column("sample_rate", sa.Integer(), nullable=False),
        sa.Column("frames", sa.Integer(), nullable=False),
        sa.Column("samples_sha256", sa.Text(), nullable=False),
        sa.Column("features", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("features_version", sa.Integer(), nullable=False),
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
            ["moment_id"], ["moment.id"], name=op.f("fk_render_moment_id_moment")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_render")),
    )
    op.create_index(
        "uq_render_moment_id_engine_version",
        "render",
        ["moment_id", "engine_version"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "annotation",
        sa.Column("moment_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("render_id", sa.Uuid(), nullable=True),
        sa.Column("valence", sa.Double(), nullable=True),
        sa.Column("arousal", sa.Double(), nullable=True),
        sa.Column("words", postgresql.ARRAY(sa.Text()), server_default="{}", nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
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
        sa.CheckConstraint("arousal BETWEEN -1 AND 1", name=op.f("ck_annotation_arousal")),
        sa.CheckConstraint("char_length(note) <= 500", name=op.f("ck_annotation_note_length")),
        sa.CheckConstraint("valence BETWEEN -1 AND 1", name=op.f("ck_annotation_valence")),
        sa.CheckConstraint(
            "valence IS NOT NULL OR arousal IS NOT NULL OR cardinality(words) > 0 "
            "OR note IS NOT NULL",
            name=op.f("ck_annotation_not_empty"),
        ),
        sa.ForeignKeyConstraint(
            ["moment_id", "user_id"],
            ["moment.id", "moment.user_id"],
            name=op.f("fk_annotation_moment_id_user_id_moment"),
        ),
        sa.ForeignKeyConstraint(
            ["render_id"], ["render.id"], name=op.f("fk_annotation_render_id_render")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_annotation")),
    )
    op.create_index(
        "ix_annotation_moment_id_active",
        "annotation",
        ["moment_id"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "render_audio",
        sa.Column("render_id", sa.Uuid(), nullable=False),
        sa.Column("media_type", sa.Text(), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("byte_size", sa.Integer(), nullable=False),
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
            ["render_id"], ["render.id"], name=op.f("fk_render_audio_render_id_render")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_render_audio")),
        sa.UniqueConstraint("render_id", name=op.f("uq_render_audio_render_id")),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("render_audio")
    op.drop_index(
        "ix_annotation_moment_id_active",
        table_name="annotation",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("annotation")
    op.drop_index(
        "uq_render_moment_id_engine_version",
        table_name="render",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("render")
    op.drop_index(
        "ix_moment_user_id_active",
        table_name="moment",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("moment")
