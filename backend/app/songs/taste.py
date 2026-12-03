"""The taste of songs: the user's judgments of song renders, the renders kept because of them,
and how much songs sound alike (docs/features/drafts.md).

A judgment is the user's gesture in the page, as for moments; an MCP client reads it. Judging
a render keeps it, and the FLAC of its mix, from expiring: the judgment is of the audio heard.
Likeness is between audio and audio, the CLAP embedding of each song's latest mix.
"""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.audio.models import AudioFile
from app.audio.service import unexpired
from app.clap import EMBEDDING_MODEL
from app.moments.models import Annotation
from app.songs.models import SavedSong, SongRender

# Kept renders per user: each is a few MB of FLAC in the database.
MAX_KEPT_PER_USER = 400


class RenderNotFound(Exception):
    """No render of this song with this id, done and still with its mix."""


class RenderNotDone(Exception):
    """The render has no audio to judge yet, or it failed."""


class KeptLimit(Exception):
    """The user already keeps MAX_KEPT_PER_USER renders."""


class JudgmentNotFound(Exception):
    """No active judgment with this id belongs to the song."""


async def heard_render(session: AsyncSession, song: SavedSong, render_id: uuid.UUID) -> SongRender:
    """A render of the song the user can listen to: done, with its mix still there.

    RenderNotFound when it is not the song's, expired or lost its mix; RenderNotDone while it
    renders or when it failed.
    """
    row = await session.get(SongRender, render_id)
    now = datetime.now(UTC)
    if row is None or row.song_id != song.id or row.user_id != song.user_id:
        raise RenderNotFound
    if row.expires_at is not None and row.expires_at <= now:
        raise RenderNotFound
    if row.status != "done":
        raise RenderNotDone
    mix = await session.scalar(
        select(func.count())
        .select_from(AudioFile)
        .where(
            AudioFile.song_render_id == row.id,
            AudioFile.track_id.is_(None),
            unexpired(AudioFile.expires_at, now),
        )
    )
    if not mix:
        raise RenderNotFound
    return row


async def mix_audio(session: AsyncSession, render: SongRender) -> AudioFile:
    """The file of a render's mix (heard_render checked it is there)."""
    row = await session.scalar(
        select(AudioFile).where(AudioFile.song_render_id == render.id, AudioFile.track_id.is_(None))
    )
    if row is None:
        raise RenderNotFound
    return row


async def judge(
    session: AsyncSession,
    song: SavedSong,
    render: SongRender,
    *,
    valence: float | None,
    arousal: float | None,
    words: list[str],
    note: str | None,
) -> Annotation:
    """A new judgment of a song render by the song's owner, flushed; the render is kept.

    KeptLimit when keeping it would pass MAX_KEPT_PER_USER.
    """
    if render.expires_at is not None:
        kept = await session.scalar(
            select(func.count())
            .select_from(SongRender)
            .where(SongRender.user_id == song.user_id, SongRender.expires_at.is_(None))
        )
        if (kept or 0) >= MAX_KEPT_PER_USER:
            raise KeptLimit
        await keep_render(session, render)
    now = datetime.now(UTC)
    annotation = Annotation(
        user_id=song.user_id,
        song_render_id=render.id,
        valence=valence,
        arousal=arousal,
        words=words,
        note=note,
        created_at=now,
        updated_at=now,
    )
    session.add(annotation)
    await session.flush()
    return annotation


@dataclass(frozen=True)
class Judged:
    """A judgment of a song, with the version of the song it heard."""

    annotation: Annotation
    song_version: int


async def judgments_of(
    session: AsyncSession, song_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[Judged]]:
    """The active judgments of some songs, newest first, by song."""
    rows = await session.execute(
        select(Annotation, SongRender.song_id, SongRender.song_version)
        .join(SongRender, SongRender.id == Annotation.song_render_id)
        .where(SongRender.song_id.in_(song_ids), Annotation.deleted_at.is_(None))
        .order_by(Annotation.created_at.desc(), Annotation.id.desc())
    )
    result: dict[uuid.UUID, list[Judged]] = defaultdict(list)
    for annotation, song_id, version in rows:
        result[song_id].append(Judged(annotation, version))
    return result


async def delete_judgment(session: AsyncSession, song: SavedSong, annotation_id: uuid.UUID) -> None:
    """Soft deletes a judgment of the song; the render it kept stays kept."""
    row = await session.scalar(
        select(Annotation)
        .join(SongRender, SongRender.id == Annotation.song_render_id)
        .where(
            Annotation.id == annotation_id,
            SongRender.song_id == song.id,
            Annotation.deleted_at.is_(None),
        )
    )
    if row is None:
        raise JudgmentNotFound
    row.deleted_at = datetime.now(UTC)
    await session.flush()


async def listenable_renders(
    session: AsyncSession, song_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[SongRender]]:
    """The done renders of some songs that still have their mix, newest first, by song."""
    now = datetime.now(UTC)
    rows = await session.scalars(
        select(SongRender)
        .join(
            AudioFile,
            (AudioFile.song_render_id == SongRender.id) & AudioFile.track_id.is_(None),
        )
        .where(
            SongRender.song_id.in_(song_ids),
            SongRender.status == "done",
            unexpired(SongRender.expires_at, now),
            unexpired(AudioFile.expires_at, now),
        )
        .order_by(SongRender.created_at.desc(), SongRender.id.desc())
    )
    result: dict[uuid.UUID, list[SongRender]] = defaultdict(list)
    for row in rows:
        result[row.song_id].append(row)
    return result


@dataclass(frozen=True)
class Likeness:
    """Another song and how close its sound is: similarity is 1 minus the cosine distance."""

    song: SavedSong
    similarity: float


async def similar_songs(
    session: AsyncSession,
    user_id: uuid.UUID,
    embedding: Sequence[float],
    *,
    exclude: Sequence[uuid.UUID] = (),
    limit: int = 10,
    made_outside: uuid.UUID | None = None,
) -> list[Likeness]:
    """The user's active songs that sound most like an embedding, closest first.

    Only songs with an embedding of the current model; an exact scan, as for moments. With
    `made_outside` (a round), only the songs already made: outside any round or chosen in one,
    never a draft of that round.
    """
    distance = SavedSong.audio_embedding.cosine_distance(embedding)
    query = (
        select(SavedSong, distance)
        .where(
            SavedSong.user_id == user_id,
            SavedSong.deleted_at.is_(None),
            SavedSong.embedding_model == EMBEDDING_MODEL,
        )
        .order_by(distance, SavedSong.id)
        .limit(limit)
    )
    if exclude:
        query = query.where(SavedSong.id.not_in(exclude))
    if made_outside is not None:
        query = query.where(
            or_(SavedSong.round_id.is_(None), SavedSong.draft_status == "chosen"),
            SavedSong.round_id.is_distinct_from(made_outside),
        )
    rows = await session.execute(query)
    return [Likeness(song, round(1.0 - float(d), 4)) for song, d in rows]


async def keep_render(session: AsyncSession, row: SongRender) -> None:
    """Keeps a done render and the file of its mix from expiring: judged, or chosen.

    The stems keep their expiry: a kept render is its mix, the sound the user heard.
    """
    row.expires_at = None
    await session.execute(
        update(AudioFile)
        .where(AudioFile.song_render_id == row.id, AudioFile.track_id.is_(None))
        .values(expires_at=None)
    )
