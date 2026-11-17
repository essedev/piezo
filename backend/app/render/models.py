"""Tables of the renders: a moment's audio from one engine version, its measures and its FLAC.

The audio sits in its own table, so listing renders and features never reads it; it stays in
Postgres, which the nightly backup already covers (deploy/backup.env).
"""

import uuid
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, LargeBinary, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.clap import DIMENSIONS
from app.core.db import Entity, Record


class Render(Entity):
    """A moment rendered by one engine.wasm, with the features measured on it."""

    __tablename__ = "render"
    __table_args__ = (
        # One render per moment and engine: the same engine gives the same samples.
        Index(
            "uq_render_moment_id_engine_version",
            "moment_id",
            "engine_version",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
        # An embedding always says which model made it: vectors of two models do not compare.
        CheckConstraint(
            "(audio_embedding IS NULL) = (embedding_model IS NULL)",
            name="embedding_with_its_model",
        ),
    )

    moment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("moment.id"))
    # SHA-256 of the engine.wasm that rendered it.
    engine_version: Mapped[str] = mapped_column(Text)
    sample_rate: Mapped[int] = mapped_column(Integer)
    frames: Mapped[int] = mapped_column(Integer)
    # SHA-256 of the float32 samples, left channel then right, as the identity tests hash them.
    samples_sha256: Mapped[str] = mapped_column(Text)
    features: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # FEATURES_VERSION of app/render/features.py when they were measured.
    features_version: Mapped[int] = mapped_column(Integer)
    # CLAP embedding of the audio, unit length (app/render/embedding.py); null while CLAP is
    # unavailable, until `python -m app.render.cli embed-missing` computes it.
    audio_embedding: Mapped[Any | None] = mapped_column(Vector(DIMENSIONS), nullable=True)
    # app.clap.EMBEDDING_MODEL of the model that computed it.
    embedding_model: Mapped[str | None] = mapped_column(Text, nullable=True)


class RenderAudio(Record):
    """The audio of a render, compressed: 16-bit stereo FLAC."""

    __tablename__ = "render_audio"

    render_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("render.id"), unique=True)
    media_type: Mapped[str] = mapped_column(Text)
    content: Mapped[bytes] = mapped_column(LargeBinary)
    byte_size: Mapped[int] = mapped_column(Integer)
