"""The mix of a song beyond each track's fixed gain and balance (docs/features/songs.md #Mix):
a track's level curve, the limiter on the mix and the loudness it is brought to.

Both act on the audio after the engine, as the gain does: a stem is still the track as the
engine played it. The level curve moves in steps every AUTOMATION_STEP_S along its ramps, in
dB, as the curves of the knobs do; its bottom (GAIN_DB_RANGE[0]) is silence. The limiter keeps
the mix's peaks under a ceiling, looking a little ahead so the gain is down before a peak comes.
"""

import math

import numpy as np
from numpy.typing import NDArray

from app.render.loudness import loudness_lufs
from app.songs.schema import GAIN_DB_RANGE, Automation, Song, Track
from app.songs.timeline import curve_steps

# The limiter decides its gain once every this many samples, then glides between decisions.
LIMITER_BLOCK = 64
# How far it looks ahead, and how fast the gain comes back after a peak.
LIMITER_LOOKAHEAD_S = 0.005
LIMITER_RELEASE_S = 0.12


def frames_of(seconds: float, sample_rate: int) -> int:
    """Seconds as a sample index, rounded half up, as the engine places events."""
    return math.floor(seconds * sample_rate + 0.5)


def level_factor(db: float) -> float:
    """A level in dB as a factor of the samples; the bottom of the range is silence."""
    return 0.0 if db <= GAIN_DB_RANGE[0] else 10.0 ** (db / 20.0)


def level_envelope(
    song: Song, track: Track, frames: int, sample_rate: int
) -> NDArray[np.float32] | None:
    """The factor of each sample of a track from its level curve; None without one."""
    if not track.level:
        return None
    curve = Automation(module="level", param="db", points=track.level)
    envelope = np.empty(frames, dtype=np.float32)
    steps = curve_steps(song, curve)
    for (time_s, db), following in zip(steps, [*steps[1:], None], strict=True):
        start = min(frames, frames_of(time_s, sample_rate))
        end = frames if following is None else min(frames, frames_of(following[0], sample_rate))
        envelope[start:end] = level_factor(db)
    return envelope


def limit(
    left: NDArray[np.float32], right: NDArray[np.float32], ceiling_db: float, sample_rate: int
) -> tuple[NDArray[np.float32], NDArray[np.float32]]:
    """The mix with its peaks held under ceiling_db: the gain falls before a peak, by looking
    LIMITER_LOOKAHEAD_S ahead, and comes back over LIMITER_RELEASE_S."""
    frames = len(left)
    if frames == 0:
        return left, right
    ceiling = 10.0 ** (ceiling_db / 20.0)
    peak = np.maximum(np.abs(left), np.abs(right)).astype(np.float64)
    blocks = math.ceil(frames / LIMITER_BLOCK)
    padded = np.zeros(blocks * LIMITER_BLOCK)
    padded[:frames] = peak
    block_peak = padded.reshape(blocks, LIMITER_BLOCK).max(axis=1)
    # Each block needs the gain that holds every peak from it to the end of the lookahead.
    ahead = max(1, math.ceil(LIMITER_LOOKAHEAD_S * sample_rate / LIMITER_BLOCK))
    window = np.array([block_peak[i : i + ahead + 1].max() for i in range(blocks)])
    wanted = np.minimum(1.0, ceiling / np.maximum(window, 1e-12))
    release = math.exp(-LIMITER_BLOCK / (LIMITER_RELEASE_S * sample_rate))
    gains = np.empty(blocks)
    gain = 1.0
    for i, target in enumerate(wanted):
        # Down at once, back up slowly.
        gain = target if target < gain else target + (gain - target) * release
        gains[i] = gain
    # From block to block in a straight line, never above what either end allows.
    centers = np.arange(blocks) * LIMITER_BLOCK
    per_sample = np.minimum(
        np.interp(np.arange(frames), centers, gains),
        np.repeat(gains, LIMITER_BLOCK)[:frames],
    ).astype(np.float32)
    return left * per_sample, right * per_sample


# The ceiling of the limiter a loudness target turns on when the song sets none.
DEFAULT_CEILING_DB = -1.0


def master(
    left: NDArray[np.float32],
    right: NDArray[np.float32],
    sample_rate: int,
    limiter_db: float | None,
    loudness_target: float | None,
) -> tuple[NDArray[np.float32], NDArray[np.float32]]:
    """The mix as it leaves the song: brought to loudness_target LUFS, then limited. A target
    always limits (at limiter_db, or DEFAULT_CEILING_DB), since raising the level raises the
    peaks; the limiter takes a little loudness back, so the gain is measured again once on what
    it gave and corrected. A silent mix is left as it is."""
    ceiling = (
        limiter_db if limiter_db is not None or loudness_target is None else DEFAULT_CEILING_DB
    )
    if loudness_target is None:
        return (left, right) if ceiling is None else limit(left, right, ceiling, sample_rate)
    assert ceiling is not None
    measured = loudness_lufs(left, right, sample_rate)
    if measured is None:
        return left, right
    gain = 10.0 ** ((loudness_target - measured) / 20.0)
    out_left, out_right = limit(
        left * np.float32(gain), right * np.float32(gain), ceiling, sample_rate
    )
    reached = loudness_lufs(out_left, out_right, sample_rate)
    if reached is None:
        return out_left, out_right
    gain *= 10.0 ** ((loudness_target - reached) / 20.0)
    return limit(left * np.float32(gain), right * np.float32(gain), ceiling, sample_rate)
