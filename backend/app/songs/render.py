"""Renders of songs: every track on its own engine, summed into a mix, in the background.

A track plays like a moment (render_moment, its notes and automation from app/songs/timeline.py)
for the whole song, so its samples are the ones the page would play for that patch. The mix
sums the tracks in float32, in track order, each scaled by its gain and its balance:

    left = 10^(gain_db / 20) * min(1, 1 - pan), right = 10^(gain_db / 20) * min(1, 1 + pan)

A balance, not a pan law: a track is already stereo, and at pan 0 and 0 dB it reaches the mix
untouched, so a song of one track mixes to that track's samples.

The engine renders polyphonic patches at about real time, so a song takes minutes: the render
is a task of this process, its state in song_render (queued, rendering with its progress, done
or failed), and its files expire with it. One render per song version, engine and stems. The
backend runs as one process (CLAUDE.md), so the tasks live in app.state; a restart fails the
renders it interrupts (fail_interrupted).
"""

import asyncio
import io
import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from functools import partial
from typing import Any, cast

import numpy as np
import soundfile
from numpy.typing import NDArray
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import defer
from starlette.applications import Starlette

from app.audio.models import AudioFile
from app.audio.service import (
    LINK_LIFETIME,
    AudioLink,
    AudioQuota,
    file_name,
    store_audio,
    unexpired,
)
from app.clap import EMBEDDING_MODEL
from app.clap.runtime import get_clap
from app.engine import host
from app.engine.catalog import get_catalog
from app.moments.sequence import notes_sound
from app.render.curve import beat_segments, curve, levels
from app.render.embedding import audio_embedding, embed_flac
from app.render.engine import (
    AUDIO_MEDIA_TYPE,
    RENDER_SAMPLE_RATE,
    RenderFailed,
    flac_of,
    one_at_a_time,
    render_in_worker,
    samples_sha256,
)
from app.render.features import measure
from app.render.loudness import balance_warnings, band_shares, loudness_lufs
from app.songs.mixing import level_envelope, master
from app.songs.models import SavedSong, SongRender
from app.songs.novelty import measure_novelty
from app.songs.schema import Song
from app.songs.service import get_song
from app.songs.timeline import track_notes, track_params

logger = logging.getLogger(__name__)

# Renders waiting or running for one user at once: each one is minutes of CPU.
MAX_PENDING_PER_USER = 3
PENDING = ("queued", "rendering")
# Renders embedded per query by embed_missing_songs.
EMBED_BATCH = 20
INTERRUPTED = "interrotto da un riavvio del server: rifai il render"


class TooManyRenders(Exception):
    """The user already has MAX_PENDING_PER_USER renders waiting or running."""


class SongFailed(Exception):
    """A song that cannot be rendered as it is; the message is for the user, in Italian."""


def track_gains(gain_db: float, pan: float) -> tuple[float, float]:
    """The left and right factors of a track in the mix: its gain and its balance."""
    gain = 10.0 ** (gain_db / 20.0)
    return gain * min(1.0, 1.0 - pan), gain * min(1.0, 1.0 + pan)


def tasks_of(app: Starlette) -> dict[uuid.UUID, asyncio.Task[None]]:
    """The song renders running in this process, by render id."""
    state = app.state
    if not hasattr(state, "song_renders"):
        state.song_renders = {}
    return cast(dict[uuid.UUID, asyncio.Task[None]], state.song_renders)


async def request_render(
    app: Starlette,
    sessions: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    song_id: uuid.UUID,
    *,
    stems: bool,
) -> tuple[SongRender, bool]:
    """The render of the song's current version, started if needed; True if it was there.

    A render of the same version and engine that is waiting, running or done (with the tracks,
    when they are asked for) is the answer. SongNotFound (app/songs/service.py) and
    TooManyRenders otherwise.
    """
    now = datetime.now(UTC)
    engine = host.engine_version()
    async with sessions() as session, session.begin():
        await session.execute(delete(SongRender).where(SongRender.expires_at <= now))
        song = await get_song(session, user_id, song_id, for_update=True)
        query = select(SongRender).where(
            SongRender.song_id == song.id,
            SongRender.song_version == song.version,
            SongRender.engine_version == engine,
            SongRender.status != "failed",
            unexpired(SongRender.expires_at, now),
        )
        if stems:
            query = query.where(SongRender.stems.is_(True))
        existing = await session.scalar(query.order_by(SongRender.created_at.desc()).limit(1))
        if existing is not None:
            if existing.status in PENDING:
                return existing, True
            files = await render_files(session, existing.id)
            tracks = (existing.report or {}).get("tracks", [])
            if None in files and (not stems or all(t["id"] in files for t in tracks)):
                return existing, True
        pending = await session.scalar(
            select(func.count())
            .select_from(SongRender)
            .where(SongRender.user_id == user_id, SongRender.status.in_(PENDING))
        )
        if (pending or 0) >= MAX_PENDING_PER_USER:
            raise TooManyRenders
        row = SongRender(
            user_id=user_id,
            song_id=song.id,
            song_version=song.version,
            document=song.document,
            engine_version=engine,
            stems=stems,
            status="queued",
            progress=0.0,
            expires_at=now + LINK_LIFETIME,
            created_at=now,
            updated_at=now,
        )
        session.add(row)
        await session.flush()
    tasks = tasks_of(app)
    task = asyncio.create_task(run_render(sessions, row.id))
    tasks[row.id] = task
    task.add_done_callback(lambda _: tasks.pop(row.id, None))
    return row, False


async def wait_render(app: Starlette, render_id: uuid.UUID, seconds: float) -> None:
    """Waits up to `seconds` for a render of this process to end; at once if it is not running."""
    task = tasks_of(app).get(render_id)
    if task is not None and seconds > 0:
        await asyncio.wait({task}, timeout=seconds)


async def render_files(session: AsyncSession, render_id: uuid.UUID) -> dict[str | None, AudioLink]:
    """Public links still usable, keyed by track id, with the mix under None."""
    now = datetime.now(UTC)
    rows = await session.execute(
        select(AudioFile)
        .options(defer(AudioFile.content))
        .where(
            AudioFile.song_render_id == render_id,
            AudioFile.link_expires_at > now,
            unexpired(AudioFile.expires_at, now),
        )
    )
    return {row.track_id: AudioLink.of(row) for row in rows.scalars()}


async def mix_samples(
    session: AsyncSession, render_id: uuid.UUID
) -> tuple[NDArray[np.float32], NDArray[np.float32]] | None:
    """The samples of a render's mix, decoded from its FLAC; None once the file expired.

    16-bit samples: measures on them differ from the float render's by the rounding only.
    """
    content: bytes | None = await session.scalar(
        select(AudioFile.content).where(
            AudioFile.song_render_id == render_id,
            AudioFile.track_id.is_(None),
            unexpired(AudioFile.expires_at, datetime.now(UTC)),
        )
    )
    if content is None:
        return None
    data, _ = soundfile.read(io.BytesIO(content), dtype="float32", always_2d=True)
    return np.ascontiguousarray(data[:, 0]), np.ascontiguousarray(data[:, 1])


async def fail_interrupted(sessions: async_sessionmaker[AsyncSession]) -> None:
    """Fails the renders a previous process left waiting or running: no task runs them now."""
    async with sessions() as session, session.begin():
        await session.execute(
            update(SongRender)
            .where(SongRender.status.in_(PENDING))
            .values(status="failed", error=INTERRUPTED, finished_at=datetime.now(UTC))
        )


async def run_render(sessions: async_sessionmaker[AsyncSession], render_id: uuid.UUID) -> None:
    """Renders a queued song render to the end, or marks it failed with the reason."""
    try:
        await _render(sessions, render_id)
    except (SongFailed, RenderFailed) as error:
        await _finish(sessions, render_id, status="failed", error=str(error))
    except AudioQuota:
        await _finish(
            sessions,
            render_id,
            status="failed",
            error="troppo audio in attesa di essere scaricato: i link scadono dopo un giorno",
        )
    except Exception:
        logger.exception("song render %s failed", render_id)
        await _finish(sessions, render_id, status="failed", error="errore interno del render")


async def _render(sessions: async_sessionmaker[AsyncSession], render_id: uuid.UUID) -> None:
    async with sessions() as session, session.begin():
        row = await session.get_one(SongRender, render_id, with_for_update=True)
        if row.status != "queued":  # failed meanwhile (a restart): nothing to resume
            return
        row.status = "rendering"
        title = await session.scalar(select(SavedSong.title).where(SavedSong.id == row.song_id))
        user_id, stems = row.user_id, row.stems
        # A render is kept only once done: while it renders it has an expiry.
        expires_at = row.expires_at or datetime.now(UTC) + LINK_LIFETIME
        engine = row.engine_version
        song = Song.model_validate(row.document)
    duration = song.duration_s()
    if duration <= 0:
        raise SongFailed("il brano non ha note: dagli una durata con length_beats")
    playing = [t for t in song.tracks if not t.muted]
    if not playing:
        raise SongFailed("nessuna traccia da suonare: sono tutte mute o non ce ne sono")
    name = title or "brano"
    left: NDArray[np.float32] | None = None
    right: NDArray[np.float32] | None = None
    tracks: list[dict[str, Any]] = []
    # One point per bar, the unit a structure is read in.
    bars = beat_segments(
        0.0,
        duration * song.tempo_bpm / 60.0,
        song.meter.bar_beats(),
        song.tempo_bpm,
        song.meter.bar_beats(),
    )
    for index, track in enumerate(playing):
        patch = track.patch.to_json()
        rendered = await render_in_worker(
            patch,
            track_notes(song, track),
            duration,
            keyboard_hears=notes_sound(patch),
            tempo_bpm=song.tempo_bpm,
            params=track_params(song, track, duration, get_catalog()),
        )
        if rendered.engine_version != engine:
            raise SongFailed("il motore è cambiato durante il render: rifallo")
        gain_left, gain_right = track_gains(track.gain_db, track.pan)
        scaled_left = rendered.left * np.float32(gain_left)
        scaled_right = rendered.right * np.float32(gain_right)
        # The level curve rides on the fixed gain, in the mix only: the stem stays as played.
        envelope = level_envelope(song, track, len(scaled_left), RENDER_SAMPLE_RATE)
        if envelope is not None:
            scaled_left = scaled_left * envelope
            scaled_right = scaled_right * envelope
        left = scaled_left if left is None else left + scaled_left
        right = scaled_right if right is None else right + scaled_right
        tracks.append(
            {
                "id": track.id,
                "name": track.name,
                "gain_db": track.gain_db,
                "pan": track.pan,
                "samples_sha256": rendered.samples_sha256,
                "features": rendered.features,
                "levels_dbfs": levels(rendered.left, rendered.right, RENDER_SAMPLE_RATE, bars),
                # As heard in the mix: after its gain, balance and level curve.
                "loudness_lufs": _rounded(
                    loudness_lufs(scaled_left, scaled_right, RENDER_SAMPLE_RATE)
                ),
                "bands": band_shares(scaled_left, scaled_right, RENDER_SAMPLE_RATE),
            }
        )
        if stems:
            flac = await one_at_a_time(rendered.flac)
            await _store(
                sessions,
                user_id,
                render_id,
                track.id,
                file_name(f"{name} - {track.name}"),
                flac,
                rendered.frames,
                rendered.samples_sha256,
                engine,
                expires_at,
            )
        await _progress(sessions, render_id, (index + 1) / (len(playing) + 1))
    assert left is not None and right is not None
    mix_left, mix_right = await one_at_a_time(
        lambda: master(left, right, RENDER_SAMPLE_RATE, song.limiter_db, song.loudness_target)
    )
    mix_lufs = await one_at_a_time(lambda: loudness_lufs(mix_left, mix_right, RENDER_SAMPLE_RATE))
    mix_bands = await one_at_a_time(lambda: band_shares(mix_left, mix_right, RENDER_SAMPLE_RATE))
    features = await one_at_a_time(
        lambda: measure(mix_left, mix_right, RENDER_SAMPLE_RATE, tempo_bpm=song.tempo_bpm)
    )
    bar_curve = await one_at_a_time(lambda: curve(mix_left, mix_right, RENDER_SAMPLE_RATE, bars))
    flac = await one_at_a_time(lambda: flac_of(mix_left, mix_right, RENDER_SAMPLE_RATE))
    digest_mix = samples_sha256(mix_left, mix_right)
    await _store(
        sessions,
        user_id,
        render_id,
        None,
        file_name(name),
        flac,
        len(mix_left),
        digest_mix,
        engine,
        expires_at,
    )
    embedding = await audio_embedding(flac)
    report = {
        "duration_s": round(duration, 3),
        "sample_rate": RENDER_SAMPLE_RATE,
        "mix": {
            "samples_sha256": digest_mix,
            "features": features,
            "curve": bar_curve,
            "loudness_lufs": _rounded(mix_lufs),
            "bands": mix_bands,
            "balance": balance_warnings(mix_bands, mix_lufs),
        },
        "tracks": tracks,
        "muted": [t.id for t in song.tracks if t.muted],
    }
    await _finish(sessions, render_id, status="done", report=report, embedding=embedding)


async def _store(
    sessions: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    render_id: uuid.UUID,
    track_id: str | None,
    filename: str,
    content: bytes,
    frames: int,
    digest_value: str,
    engine: str,
    expires_at: datetime,
) -> None:
    async with sessions() as session, session.begin():
        await store_audio(
            session,
            user_id,
            filename=filename,
            media_type=AUDIO_MEDIA_TYPE,
            content=content,
            sample_rate=RENDER_SAMPLE_RATE,
            frames=frames,
            samples_sha256=digest_value,
            engine_version=engine,
            expires_at=expires_at,
            song_render_id=render_id,
            track_id=track_id,
        )


async def _progress(
    sessions: async_sessionmaker[AsyncSession], render_id: uuid.UUID, progress: float
) -> None:
    await _update(sessions, render_id, lambda row: setattr(row, "progress", round(progress, 3)))


async def _finish(
    sessions: async_sessionmaker[AsyncSession],
    render_id: uuid.UUID,
    *,
    status: str,
    error: str | None = None,
    report: dict[str, Any] | None = None,
    embedding: NDArray[np.float32] | None = None,
) -> None:
    def finish(row: SongRender) -> None:
        row.status = status
        row.error = error
        row.report = report
        row.finished_at = datetime.now(UTC)
        if status == "done":
            row.progress = 1.0
        if embedding is not None:
            row.audio_embedding = embedding
            row.embedding_model = EMBEDDING_MODEL

    await _update(sessions, render_id, finish)
    if embedding is not None:
        await _sound_of_song(sessions, render_id, embedding)


async def _sound_of_song(
    sessions: async_sessionmaker[AsyncSession],
    render_id: uuid.UUID,
    embedding: NDArray[np.float32],
) -> None:
    """Gives the song the embedding of this render, unless it has one of a later version."""
    async with sessions() as session, session.begin():
        row = await session.get(SongRender, render_id)
        if row is None:
            return
        song = await session.get(SavedSong, row.song_id, with_for_update=True)
        if song is None:
            return
        same_model = song.embedding_model == EMBEDDING_MODEL
        if same_model and (song.embedding_version or 0) > row.song_version:
            return
        song.audio_embedding = embedding
        song.embedding_model = EMBEDDING_MODEL
        song.embedding_version = row.song_version
        await measure_novelty(session, song)


async def embed_missing_songs(sessions: async_sessionmaker[AsyncSession]) -> int:
    """Embeds the mix of every done render that has no embedding of the current model and still
    has its mix, and gives its song the embedding when it is the latest; how many it embedded.

    Renders made while the backend ran without CLAP; ClapUnavailable before anything changes.
    """
    get_clap()
    done = 0
    while True:
        async with sessions() as session:
            rows = (
                await session.execute(
                    select(SongRender.id, AudioFile.content)
                    .join(AudioFile, AudioFile.song_render_id == SongRender.id)
                    .where(
                        AudioFile.track_id.is_(None),
                        unexpired(AudioFile.expires_at, datetime.now(UTC)),
                        SongRender.status == "done",
                        or_(
                            SongRender.embedding_model.is_(None),
                            SongRender.embedding_model != EMBEDDING_MODEL,
                        ),
                    )
                    .order_by(SongRender.created_at, SongRender.id)
                    .limit(EMBED_BATCH)
                )
            ).all()
        if not rows:
            return done
        for render_id, flac in rows:
            vector = await one_at_a_time(partial(embed_flac, flac))
            await _update(sessions, render_id, partial(_embedded, vector))
            await _sound_of_song(sessions, render_id, vector)
            done += 1


def _embedded(vector: NDArray[np.float32], row: SongRender) -> None:
    row.audio_embedding = vector
    row.embedding_model = EMBEDDING_MODEL


async def _update(
    sessions: async_sessionmaker[AsyncSession],
    render_id: uuid.UUID,
    change: Callable[[SongRender], None],
) -> None:
    async with sessions() as session, session.begin():
        row = await session.get(SongRender, render_id)
        if row is not None:  # expired and deleted meanwhile: nothing left to tell
            change(row)
            row.updated_at = datetime.now(UTC)


def _rounded(value: float | None) -> float | None:
    return None if value is None else round(value, 1)
