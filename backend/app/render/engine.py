"""Offline renders of a moment with the engine.wasm the browser runs, and their FLAC audio.

The render goes through render_moment of the Python binding, which the identity tests compare
with renderMoment of the JavaScript binding (engine/tests/identity): the samples here are the
samples the page would play. It is CPU-bound and the backend is one process with one event
loop, so a render runs in a worker thread, one at a time (render_in_worker).
"""

import asyncio
import hashlib
import io
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np
import soundfile
from numpy.typing import NDArray

from app.core.locale import Text, read
from app.engine import host
from app.engine.catalog import get_catalog
from app.patch.schema import Patch
from app.patch.unroll import unroll_patch, unrolled_params
from app.render.features import measure

# The page's AudioContext runs at 48 kHz (docs/ARCHITECTURE.md#Audio in the browser).
RENDER_SAMPLE_RATE = 48000
AUDIO_MEDIA_TYPE = "audio/flac"

TOO_MANY_NOTES = Text(
    "too many notes at the same instant: the engine cannot hold them",
    "troppe note nello stesso istante: il motore non le contiene",
)

_one_at_a_time = asyncio.Lock()


class RenderFailed(Exception):
    """The engine refused the moment (too many notes at one instant)."""


@dataclass(frozen=True)
class Rendered:
    """A moment's samples, their hash, the engine that made them and their features."""

    left: NDArray[np.float32]
    right: NDArray[np.float32]
    sample_rate: int
    engine_version: str
    samples_sha256: str
    features: dict[str, Any]

    @property
    def frames(self) -> int:
        """How many samples per channel."""
        return len(self.left)

    def flac(self) -> bytes:
        """The audio as 16-bit stereo FLAC, the format it is stored and served in."""
        return flac_of(self.left, self.right, self.sample_rate)


def flac_of(left: NDArray[np.float32], right: NDArray[np.float32], sample_rate: int) -> bytes:
    """Two channels as 16-bit stereo FLAC; samples past full scale are clipped."""
    buffer = io.BytesIO()
    stereo = np.clip(np.stack([left, right], axis=1), -1.0, 1.0)
    soundfile.write(buffer, stereo, sample_rate, format="FLAC", subtype="PCM_16")
    return buffer.getvalue()


def samples_sha256(left: NDArray[np.float32], right: NDArray[np.float32]) -> str:
    """The SHA-256 of float32 samples, left channel then right, as the identity tests hash."""
    digest = hashlib.sha256()
    for channel in (left, right):
        digest.update(np.ascontiguousarray(channel))
    return digest.hexdigest()


def play(
    patch: dict[str, Any],
    notes: list[dict[str, Any]],
    duration_s: float,
    params: list[dict[str, Any]] | None,
) -> tuple[NDArray[np.float32], NDArray[np.float32], str]:
    """Raw engine samples, before a song applies track controls and measures the result."""
    version = host.engine_version()
    engine = host.configured_engine(RENDER_SAMPLE_RATE)
    # The engine plays the patch with its sub-patches unrolled, as in the page.
    parsed = Patch.model_validate(patch)
    sound = unroll_patch(parsed, get_catalog()).sound
    changes = [
        {"time_s": p["time_s"], **change}
        for p in params or []
        for change in unrolled_params(parsed, get_catalog(), p["module"], p["param"], p["value"])
    ]
    try:
        left_array, right_array = engine.render_moment(sound, notes, duration_s, changes)
    except RuntimeError as error:  # EngineError: the queue cannot hold one instant's events
        raise RenderFailed(read(TOO_MANY_NOTES)) from error
    left = np.frombuffer(left_array, dtype=np.float32)
    right = np.frombuffer(right_array, dtype=np.float32)
    return left, right, version


def render(
    patch: dict[str, Any],
    notes: list[dict[str, Any]],
    duration_s: float,
    *,
    keyboard_hears: bool,
    tempo_bpm: float | None = None,
    params: list[dict[str, Any]] | None = None,
) -> Rendered:
    """Renders a moment and measures it, in the calling thread.

    `keyboard_hears` says whether the notes reach a connected keyboard module
    (app/moments/sequence.py notes_sound): only then do they count as the moment's pulse.
    `params` are timed parameter changes {time_s, module, param, value} of modules of the
    patch, checked by the caller (a song's automation).
    """
    left, right, version = play(patch, notes, duration_s, params)
    digest = samples_sha256(left, right)
    starts = [n["time_s"] for n in notes] if keyboard_hears else None
    features = measure(left, right, RENDER_SAMPLE_RATE, note_starts=starts, tempo_bpm=tempo_bpm)
    return Rendered(
        left=left,
        right=right,
        sample_rate=RENDER_SAMPLE_RATE,
        engine_version=version,
        samples_sha256=digest,
        features=features,
    )


async def render_in_worker(
    patch: dict[str, Any],
    notes: list[dict[str, Any]],
    duration_s: float,
    *,
    keyboard_hears: bool,
    tempo_bpm: float | None = None,
    params: list[dict[str, Any]] | None = None,
) -> Rendered:
    """render() in a worker thread, one render at a time, the event loop free meanwhile.

    One at a time bounds the CPU and the memory renders take (a minute of audio is about
    25 MB of samples plus the analysis); the duration limit of a moment bounds each one.
    """
    return await one_at_a_time(
        lambda: render(
            patch,
            notes,
            duration_s,
            keyboard_hears=keyboard_hears,
            tempo_bpm=tempo_bpm,
            params=params,
        )
    )


async def one_at_a_time[T](work: Callable[[], T]) -> T:
    """CPU-bound work of the renders (the render itself, its CLAP embedding) in a worker
    thread, one piece at a time, the event loop free meanwhile."""
    async with _one_at_a_time:
        return await asyncio.to_thread(work)
