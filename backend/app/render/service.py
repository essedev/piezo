"""Renders of moments on Postgres: one per moment and engine.wasm, with its audio and features.

Rendering is deterministic (same engine, same patch, same notes, same samples), so a moment
already rendered by the current engine is not rendered again, and a render made by an older
engine stays: it is the audio the user heard when they labeled the moment.
"""

import io
import uuid
from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime
from functools import partial
from typing import Any

import soundfile
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.clap import EMBEDDING_MODEL
from app.engine import host
from app.moments.models import Moment
from app.moments.sequence import notes_sound
from app.render.embedding import audio_embedding
from app.render.engine import AUDIO_MEDIA_TYPE, one_at_a_time, render_in_worker
from app.render.features import FEATURES_VERSION, measure
from app.render.models import Render, RenderAudio


class RenderNotFound(Exception):
    """No active render with this id belongs to the moment."""


async def current_render(session: AsyncSession, moment_id: uuid.UUID) -> Render | None:
    """The moment's render by the engine.wasm this backend runs, if it exists."""
    render: Render | None = await session.scalar(
        select(Render).where(
            Render.moment_id == moment_id,
            Render.engine_version == host.engine_version(),
            Render.deleted_at.is_(None),
        )
    )
    return render


async def ensure_render(session: AsyncSession, moment: Moment) -> tuple[Render, bool]:
    """The moment's render by the current engine, made and flushed if missing; True if new.

    A new render carries the CLAP embedding of its audio, or none (logged) when CLAP is
    unavailable: the render is saved either way (app/render/embedding.py).

    RenderFailed (app/render/engine.py) when the engine refuses the moment. Two requests that
    render the same moment at once both succeed: the second finds the first's row.
    """
    existing = await current_render(session, moment.id)
    if existing is not None:
        return existing, False
    rendered = await render_in_worker(
        moment.patch,
        moment.notes,
        moment.duration_s,
        keyboard_hears=notes_sound(moment.patch),
        tempo_bpm=moment.tempo_bpm,
    )
    audio = rendered.flac()
    embedding = await audio_embedding(audio)
    # The application's clock, not now(): renders made in one transaction keep their order.
    now = datetime.now(UTC)
    render = Render(
        moment_id=moment.id,
        engine_version=rendered.engine_version,
        sample_rate=rendered.sample_rate,
        frames=rendered.frames,
        samples_sha256=rendered.samples_sha256,
        features=rendered.features,
        features_version=FEATURES_VERSION,
        audio_embedding=embedding,
        embedding_model=None if embedding is None else EMBEDDING_MODEL,
        created_at=now,
        updated_at=now,
    )
    try:
        async with session.begin_nested():
            session.add(render)
            await session.flush()
            session.add(
                RenderAudio(
                    render_id=render.id,
                    media_type=AUDIO_MEDIA_TYPE,
                    content=audio,
                    byte_size=len(audio),
                )
            )
            await session.flush()
    except IntegrityError:
        winner = await current_render(session, moment.id)
        if winner is None:
            raise
        return winner, False
    return render, True


async def renders_of(
    session: AsyncSession, moment_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[Render]]:
    """The active renders of some moments, newest first, by moment."""
    rows = await session.scalars(
        select(Render)
        .where(Render.moment_id.in_(moment_ids), Render.deleted_at.is_(None))
        .order_by(Render.created_at.desc(), Render.id.desc())
    )
    result: dict[uuid.UUID, list[Render]] = defaultdict(list)
    for row in rows:
        result[row.moment_id].append(row)
    return result


async def audio_sizes(
    session: AsyncSession, render_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, int]:
    """The size in bytes of each render's audio, without reading the audio."""
    rows = await session.execute(
        select(RenderAudio.render_id, RenderAudio.byte_size).where(
            RenderAudio.render_id.in_(render_ids)
        )
    )
    return {render_id: size for render_id, size in rows}


async def get_render(session: AsyncSession, moment_id: uuid.UUID, render_id: uuid.UUID) -> Render:
    """An active render of a moment; RenderNotFound otherwise. The moment's owner is checked
    by the caller."""
    render = await session.scalar(
        select(Render).where(
            Render.id == render_id, Render.moment_id == moment_id, Render.deleted_at.is_(None)
        )
    )
    if render is None:
        raise RenderNotFound
    return render


async def audio_of(session: AsyncSession, render: Render) -> RenderAudio:
    """The audio of a render."""
    audio = await session.scalar(select(RenderAudio).where(RenderAudio.render_id == render.id))
    if audio is None:
        raise RenderNotFound
    return audio


# Renders whose features are refreshed per transaction.
REFRESH_BATCH = 50


async def refresh_features(sessions: async_sessionmaker[AsyncSession]) -> int:
    """Measures again, from the stored audio, every render whose features are of an older
    FEATURES_VERSION; how many it refreshed.

    The stored audio is 16-bit FLAC: the new features differ from a fresh float render's by
    the rounding only. The moment gives what the measure needs besides the audio: whether a
    keyboard hears its notes, and its own tempo.
    """
    refreshed = 0
    while True:
        async with sessions() as session, session.begin():
            rows = (
                await session.execute(
                    select(Render, RenderAudio.content, Moment)
                    .join(RenderAudio, RenderAudio.render_id == Render.id)
                    .join(Moment, Moment.id == Render.moment_id)
                    .where(Render.features_version < FEATURES_VERSION)
                    .order_by(Render.created_at, Render.id)
                    .limit(REFRESH_BATCH)
                )
            ).all()
            if not rows:
                return refreshed
            for render, flac, moment in rows:
                starts = [n["time_s"] for n in moment.notes] if notes_sound(moment.patch) else None
                render.features = await one_at_a_time(
                    partial(_measure_flac, flac, starts, moment.tempo_bpm)
                )
                render.features_version = FEATURES_VERSION
                refreshed += 1


def _measure_flac(
    flac: bytes, note_starts: list[float] | None, tempo_bpm: float | None
) -> dict[str, Any]:
    data, sample_rate = soundfile.read(io.BytesIO(flac), dtype="float32", always_2d=True)
    return measure(
        data[:, 0], data[:, 1], sample_rate, note_starts=note_starts, tempo_bpm=tempo_bpm
    )
