"""Tables of the songs: the document (song) and its renders, mix and tracks (song_render).

A song is a document of the user's library, edited by MCP clients for now; a render is work
done on request and expires with its audio files (app/audio/models.py), unless it is kept
because the user judged it.
"""

import uuid
from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Double,
    ForeignKey,
    Index,
    Integer,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.clap import DIMENSIONS
from app.core.db import Entity, Record

MAX_TITLE = 120
RENDER_STATUSES = ("queued", "rendering", "done", "failed")


class SavedSong(Entity):
    """A song of the user: its document and how many times it changed."""

    __tablename__ = "song"
    __table_args__ = (
        Index(
            "ix_song_user_id_active",
            "user_id",
            "updated_at",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        CheckConstraint(f"char_length(title) <= {MAX_TITLE}", name="title_length"),
        CheckConstraint(
            "(audio_embedding IS NULL) = (embedding_model IS NULL) "
            "AND (audio_embedding IS NULL) = (embedding_version IS NULL)",
            name="embedding_with_its_model",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    title: Mapped[str] = mapped_column(Text)
    # The document of app/songs/schema.py, tracks with their patches inside.
    document: Mapped[dict[str, Any]] = mapped_column(JSONB)
    schema_version: Mapped[int] = mapped_column(Integer)
    # 1 when created, one more at every change: what expected_version is checked against.
    version: Mapped[int] = mapped_column(Integer)
    # The CLAP embedding of the mix of its latest render, and the version it was rendered at:
    # what the song sounds like, kept after the render expires (docs/features/drafts.md).
    audio_embedding: Mapped[Any | None] = mapped_column(Vector(DIMENSIONS), nullable=True)
    embedding_model: Mapped[str | None] = mapped_column(Text)
    embedding_version: Mapped[int | None] = mapped_column(Integer)


class SongRender(Record):
    """A render of one version of a song: queued, rendering, done (with its files) or failed."""

    __tablename__ = "song_render"
    __table_args__ = (
        Index("ix_song_render_song_id_song_version", "song_id", "song_version"),
        Index("ix_song_render_status", "status"),
        Index("ix_song_render_expires_at", "expires_at"),
        CheckConstraint(
            "status IN (" + ", ".join(f"'{s}'" for s in RENDER_STATUSES) + ")", name="status"
        ),
        CheckConstraint("progress BETWEEN 0 AND 1", name="progress"),
        CheckConstraint(
            "(audio_embedding IS NULL) = (embedding_model IS NULL)",
            name="embedding_with_its_model",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    song_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("song.id"))
    song_version: Mapped[int] = mapped_column(Integer)
    # The document as it was when asked for: the song may change while this one renders.
    document: Mapped[dict[str, Any]] = mapped_column(JSONB)
    engine_version: Mapped[str] = mapped_column(Text)
    # Whether each track's audio is kept besides the mix.
    stems: Mapped[bool]
    status: Mapped[str] = mapped_column(Text)
    progress: Mapped[float] = mapped_column(Double)
    # Why it failed, in Italian, for the user.
    error: Mapped[str | None] = mapped_column(Text)
    # The measures of the mix and of each track, once done (app/songs/render.py).
    report: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # None once kept: judged, or chosen among drafts. A kept render and its mix never expire.
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The CLAP embedding of the mix, once done (None without the model).
    audio_embedding: Mapped[Any | None] = mapped_column(Vector(DIMENSIONS), nullable=True)
    embedding_model: Mapped[str | None] = mapped_column(Text)
