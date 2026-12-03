"""The user's songs on Postgres (table `song`): create, list, read, change, delete.

Every query filters on the owner and on deleted_at, so another user's song and a deleted one
both look missing. A change replaces the whole document and moves the version on by one; a
caller that passes the version it read is refused if someone changed the song meanwhile.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.catalog import Catalog
from app.songs.models import SavedSong
from app.songs.schema import SONG_SCHEMA_VERSION, Song, checked_song

MAX_SONGS_PER_USER = 200


class SongNotFound(Exception):
    """No active song with this id belongs to the user."""


class SongLimit(Exception):
    """The user already has MAX_SONGS_PER_USER songs."""


class SongConflict(Exception):
    """The song is no longer at the version the caller read."""

    def __init__(self, expected: int, actual: int) -> None:
        super().__init__(f"version {actual}, not {expected}")
        self.expected = expected
        self.actual = actual


def _active(user_id: uuid.UUID) -> list[Any]:
    return [SavedSong.user_id == user_id, SavedSong.deleted_at.is_(None)]


def document_of(row: SavedSong) -> Song:
    """The document of a stored song, its patches migrated to the current schema."""
    return Song.model_validate(row.document)


async def create_song(
    session: AsyncSession,
    user_id: uuid.UUID,
    title: str,
    song: Song,
    catalog: Catalog,
    *,
    round_id: uuid.UUID | None = None,
    commitments: list[str] | None = None,
) -> SavedSong:
    """A new song of the user, flushed; InvalidSong when it is not valid, SongLimit when the
    library is full. With `round_id` it is a proposed draft of that round (checked by the
    caller, app/songs/drafts.py), with its commitments."""
    checked_song(song, catalog)
    count = await session.scalar(
        select(func.count()).select_from(SavedSong).where(*_active(user_id))
    )
    if (count or 0) >= MAX_SONGS_PER_USER:
        raise SongLimit
    now = datetime.now(UTC)
    row = SavedSong(
        user_id=user_id,
        title=title,
        document=song.to_json(),
        schema_version=SONG_SCHEMA_VERSION,
        version=1,
        round_id=round_id,
        commitments=commitments or [],
        draft_status=None if round_id is None else "proposed",
        created_at=now,
        updated_at=now,
    )
    session.add(row)
    await session.flush()
    return row


async def list_songs(session: AsyncSession, user_id: uuid.UUID) -> Sequence[SavedSong]:
    """The user's songs, last changed first."""
    rows = await session.scalars(
        select(SavedSong)
        .where(*_active(user_id))
        .order_by(SavedSong.updated_at.desc(), SavedSong.id.desc())
    )
    return rows.all()


async def get_song(
    session: AsyncSession, user_id: uuid.UUID, song_id: uuid.UUID, *, for_update: bool = False
) -> SavedSong:
    """One of the user's songs; SongNotFound otherwise. `for_update` locks its row."""
    query = select(SavedSong).where(SavedSong.id == song_id, *_active(user_id))
    row = await session.scalar(query.with_for_update() if for_update else query)
    if row is None:
        raise SongNotFound
    return row


async def change_song(
    session: AsyncSession,
    row: SavedSong,
    song: Song,
    catalog: Catalog,
    *,
    title: str | None = None,
    expected_version: int | None = None,
) -> SavedSong:
    """Replaces a song's document (and title), one version on; the row was read for update.

    SongConflict when expected_version is not the current one, InvalidSong when the new
    document is not valid. Nothing is written when it raises.
    """
    if expected_version is not None and expected_version != row.version:
        raise SongConflict(expected_version, row.version)
    checked_song(song, catalog)
    row.document = song.to_json()
    row.schema_version = SONG_SCHEMA_VERSION
    if title is not None:
        row.title = title
    row.version += 1
    row.updated_at = datetime.now(UTC)
    await session.flush()
    return row


async def delete_song(session: AsyncSession, user_id: uuid.UUID, song_id: uuid.UUID) -> None:
    """Soft-deletes a song; its renders expire on their own."""
    row = await get_song(session, user_id, song_id, for_update=True)
    row.deleted_at = datetime.now(UTC)
    await session.flush()
