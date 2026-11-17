"""CLAP audio embedding of renders (M5): the vector extension, the embedding and its model.

render.audio_embedding is the 512-number unit vector of laion/clap-htsat-unfused on the render's
audio, render.embedding_model the model and export that made it (app.clap.EMBEDDING_MODEL): both
null until computed, never one without the other. Existing renders stay null; `python -m
app.render.cli embed-missing` fills them in. No approximate index: a user's library is at most a
few thousand renders, which an exact scan reads in a few milliseconds (docs/DATABASE_SCHEMA.md
#render).

Revision ID: 42a6ed867165
Revises: 35296e56ab59
Create Date: 2026-11-17 12:45:09.294434

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector

# revision identifiers, used by Alembic.
revision: str = "42a6ed867165"
down_revision: str | Sequence[str] | None = "35296e56ab59"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.add_column("render", sa.Column("audio_embedding", Vector(512), nullable=True))
    op.add_column("render", sa.Column("embedding_model", sa.Text(), nullable=True))
    op.create_check_constraint(
        op.f("ck_render_embedding_with_its_model"),
        "render",
        "(audio_embedding IS NULL) = (embedding_model IS NULL)",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f("ck_render_embedding_with_its_model"), "render", type_="check")
    op.drop_column("render", "embedding_model")
    op.drop_column("render", "audio_embedding")
    op.execute("DROP EXTENSION IF EXISTS vector")
