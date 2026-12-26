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
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.clap import DIMENSIONS
from app.core.db import Entity, Record

MAX_TITLE = 120
RENDER_STATUSES = ("queued", "rendering", "done", "failed")
DRAFT_STATUSES = ("proposed", "discarded", "chosen")
MAX_INTENT = 2000
MAX_REASON = 300


class SongRound(Entity):
    """A round of drafts: songs proposed together for one intent, the one the user chose."""

    __tablename__ = "song_round"
    __table_args__ = (
        Index(
            "ix_song_round_user_id_active",
            "user_id",
            "created_at",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        CheckConstraint(f"char_length(title) <= {MAX_TITLE}", name="title_length"),
        CheckConstraint(f"char_length(intent) <= {MAX_INTENT}", name="intent_length"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    title: Mapped[str] = mapped_column(Text)
    # What the music is for, in the user's words: duration, use, character.
    intent: Mapped[str] = mapped_column(Text)
    # What the drafts must not do ("no bells", "not everything on the grid").
    avoid: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    # The cue sheet of a video, for the bridge with a video tool (docs/features/drafts.md).
    cues: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    # The draft the user chose; the round stays open to more drafts.
    chosen_song_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("song.id", use_alter=True))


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
        # A draft belongs to a round and has a status; a song outside rounds has neither.
        CheckConstraint("(round_id IS NULL) = (draft_status IS NULL)", name="draft_in_round"),
        CheckConstraint(
            "draft_status IN (" + ", ".join(f"'{s}'" for s in DRAFT_STATUSES) + ")",
            name="draft_status",
        ),
        CheckConstraint(
            f"char_length(discard_reason) <= {MAX_REASON}", name="discard_reason_length"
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
    embedding_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The round it is a draft of (docs/features/drafts.md), what it commits to, its status and,
    # when discarded, why.
    round_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("song_round.id"), index=True, nullable=True
    )
    commitments: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    draft_status: Mapped[str | None] = mapped_column(Text)
    discard_reason: Mapped[str | None] = mapped_column(Text)
    # How far a draft's sound is from the songs already made (1 minus the highest likeness),
    # the closest of them, and the version measured (docs/features/drafts.md#Novelty (G5)).
    novelty: Mapped[float | None] = mapped_column(Double)
    nearest_song_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("song.id"))
    novelty_version: Mapped[int | None] = mapped_column(Integer)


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
    stems_token: Mapped[str | None] = mapped_column(Text, unique=True)
    loop: Mapped[bool] = mapped_column(server_default=text("false"))
    status: Mapped[str] = mapped_column(Text)
    progress: Mapped[float] = mapped_column(Double)
    # Why it failed, in English: failure_text (app/songs/render.py) says it to the page.
    error: Mapped[str | None] = mapped_column(Text)
    # The measures of the mix and of each track, once done (app/songs/render.py).
    report: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # None once kept: judged, or chosen among drafts. A kept render and its mix never expire.
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The CLAP embedding of the mix, once done (None without the model).
    audio_embedding: Mapped[Any | None] = mapped_column(Vector(DIMENSIONS), nullable=True)
    embedding_model: Mapped[str | None] = mapped_column(Text)
