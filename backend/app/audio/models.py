"""Table of the audio files an MCP client downloads by a temporary link (audio_file).

A file is a render made on request (render_audio, a song's mix or tracks). Its public token
expires independently of the owner's retained audio (docs/DATABASE_SCHEMA.md#audio_file).
"""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, LargeBinary, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Record


class AudioFile(Record):
    """A FLAC or a floating-point WAV stem behind a temporary link."""

    __tablename__ = "audio_file"
    __table_args__ = (
        Index("ix_audio_file_user_id_expires_at", "user_id", "expires_at"),
        Index("ix_audio_file_expires_at", "expires_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    # The song render it belongs to (its mix or a track), deleted with it; None for a file of
    # render_audio.
    song_render_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("song_render.id", ondelete="CASCADE"), index=True
    )
    # The track of the song render, None for its mix.
    track_id: Mapped[str | None] = mapped_column(Text)
    # The secret part of the link. Kept in clear, unlike session tokens: it opens only the
    # content stored next to it, and a song render hands its links out again until it expires.
    token: Mapped[str] = mapped_column(Text, unique=True)
    # The file name a download gets, with its extension.
    filename: Mapped[str] = mapped_column(Text)
    media_type: Mapped[str] = mapped_column(Text)
    content: Mapped[bytes] = mapped_column(LargeBinary)
    # The mix in 24-bit PCM, encoded from the master alongside its 16-bit listening copy.
    wav: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    byte_size: Mapped[int] = mapped_column(Integer)
    sample_rate: Mapped[int] = mapped_column(Integer)
    frames: Mapped[int] = mapped_column(Integer)
    # SHA-256 of the float32 samples (left then right) and of the engine.wasm that made them.
    samples_sha256: Mapped[str] = mapped_column(Text)
    engine_version: Mapped[str] = mapped_column(Text)
    # The public token always expires, even when the owner keeps the file.
    link_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # None for the mix of a kept song render, which stays with its render.
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
