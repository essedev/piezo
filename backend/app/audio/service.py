"""Audio files behind temporary links: stored when a render is asked for, served by token until
they expire, then deleted.

Every store deletes expired files first and caps temporary storage per user. Kept mixes
stay available to the owner beyond the lifetime of the public token.
"""

import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import QueryableAttribute

from app.audio.models import AudioFile
from app.core.config import get_settings

LINK_LIFETIME = timedelta(hours=24)
# What one user's unexpired files may weigh together: a few hours of stereo FLAC.
MAX_BYTES_PER_USER = 1024 * 1024 * 1024
AUDIO_PATH = "/api/audio"
MAX_FILENAME = 80


class AudioQuota(Exception):
    """The user's unexpired files already weigh MAX_BYTES_PER_USER."""


@dataclass(frozen=True)
class AudioLink:
    """Where a file is downloaded, until when, and what it holds."""

    url: str
    filename: str
    byte_size: int
    expires_at: datetime
    samples_sha256: str

    @classmethod
    def of(cls, row: AudioFile) -> AudioLink:
        """The link of a stored file."""
        return cls(
            url=f"{get_settings().public_url}{AUDIO_PATH}/{row.token}",
            filename=row.filename,
            byte_size=row.byte_size,
            expires_at=row.link_expires_at,
            samples_sha256=row.samples_sha256,
        )

    def to_json(self) -> dict[str, Any]:
        """The link as a tool result shows it."""
        return {
            "url": self.url,
            "filename": self.filename,
            "bytes": self.byte_size,
            "expires_at": self.expires_at.isoformat(),
            "samples_sha256": self.samples_sha256,
        }


def file_name(name: str) -> str:
    """A FLAC file name from a title: no path separators or control characters."""
    printable = "".join(c for c in name if ord(c) >= 32)
    cleaned = printable.replace("/", "-").replace("\\", "-").strip(" .")
    return f"{cleaned[:MAX_FILENAME] or 'piezo'}.flac"


def unexpired(column: QueryableAttribute[datetime | None], now: datetime) -> ColumnElement[bool]:
    """Rows of a column of expiry times still valid at `now`: later, or never expiring (None)."""
    return or_(column.is_(None), column > now)


async def purge_expired(session: AsyncSession, now: datetime | None = None) -> None:
    """Deletes the files past their expiry."""
    await session.execute(
        delete(AudioFile).where(AudioFile.expires_at <= (now or datetime.now(UTC)))
    )


async def store_audio(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    filename: str,
    media_type: str,
    content: bytes,
    sample_rate: int,
    frames: int,
    samples_sha256: str,
    engine_version: str,
    expires_at: datetime | None = None,
    song_render_id: uuid.UUID | None = None,
    track_id: str | None = None,
    wav: bytes | None = None,
) -> AudioFile:
    """A new file of the user with a fresh link, flushed; AudioQuota when it does not fit."""
    now = datetime.now(UTC)
    await purge_expired(session, now)
    used = await session.scalar(
        select(
            func.coalesce(
                func.sum(AudioFile.byte_size + func.coalesce(func.octet_length(AudioFile.wav), 0)),
                0,
            )
        ).where(AudioFile.user_id == user_id, AudioFile.expires_at > now)
    )
    if (used or 0) + len(content) + len(wav or b"") > MAX_BYTES_PER_USER:
        raise AudioQuota
    row = AudioFile(
        user_id=user_id,
        song_render_id=song_render_id,
        track_id=track_id,
        token=secrets.token_urlsafe(32),
        filename=filename,
        media_type=media_type,
        content=content,
        wav=wav,
        byte_size=len(content),
        sample_rate=sample_rate,
        frames=frames,
        samples_sha256=samples_sha256,
        engine_version=engine_version,
        link_expires_at=min(expires_at or now + LINK_LIFETIME, now + LINK_LIFETIME),
        expires_at=expires_at or now + LINK_LIFETIME,
    )
    session.add(row)
    await session.flush()
    return row


async def find_audio(session: AsyncSession, token: str) -> AudioFile | None:
    """The unexpired file behind a token, if any."""
    row: AudioFile | None = await session.scalar(
        select(AudioFile).where(
            AudioFile.token == token,
            AudioFile.link_expires_at > datetime.now(UTC),
            unexpired(AudioFile.expires_at, datetime.now(UTC)),
        )
    )
    return row
