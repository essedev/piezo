"""A stereo stem is exactly the float32 contribution summed into the pre-master mix."""

import io
from typing import Any

import numpy as np
import soundfile
from numpy.typing import NDArray

from app.core.locale import Text, read
from app.engine.catalog import get_catalog
from app.moments.sequence import notes_sound
from app.render.curve import Segment, levels
from app.render.engine import RENDER_SAMPLE_RATE as RATE
from app.render.engine import RenderFailed, play, samples_sha256
from app.render.features import measure
from app.render.loudness import band_shares, loudness_lufs
from app.songs.mixing import frames_of, level_envelope, wrap_tail
from app.songs.schema import DEFAULT_TAIL_S, Song, Track
from app.songs.timeline import track_notes, track_params

Channel = NDArray[np.float32]

ENGINE_CHANGED = Text(
    "the engine changed during the render: render again",
    "il motore è cambiato durante il render: rifallo",
)


def track_gains(gain_db: float, pan: float) -> tuple[float, float]:
    """The left and right factors of a track in the mix: its gain and its balance."""
    gain = 10.0 ** (gain_db / 20.0)
    return gain * min(1.0, 1.0 - pan), gain * min(1.0, 1.0 + pan)


def wav_of(left: Channel, right: Channel, *, stem: bool = False) -> bytes:
    """Encode directly from floats. Stems retain headroom above full scale."""
    buffer = io.BytesIO()
    subtype = "FLOAT" if stem else "PCM_24"
    with soundfile.SoundFile(buffer, "w", RATE, 2, format="WAV", subtype=subtype) as out:
        for i in range(0, len(left), RATE):
            chunk = np.column_stack((left[i : i + RATE], right[i : i + RATE]))
            if not stem:
                np.clip(chunk, -1.0, 1.0, out=chunk)
            out.write(chunk)
    return buffer.getvalue()


def render_track(
    song: Song,
    track: Track,
    duration: float,
    frames: int,
    loop: bool,
    bars: list[Segment],
    engine: str,
) -> tuple[Channel, Channel, dict[str, Any]]:
    """Play and measure a track as heard in the mix, including the loop when requested."""
    patch = track.patch.to_json()
    notes = track_notes(song, track)
    params = track_params(song, track, duration, get_catalog())
    play_s = duration
    if loop:
        # Release held notes at the cut. Events beyond it must not start in the tail.
        notes = [n for n in notes if frames_of(n["time_s"], RATE) < frames]
        params = [p for p in params if frames_of(p["time_s"], RATE) < frames]
        end = frames / RATE
        for note in notes:
            note["duration_s"] = min(note["duration_s"], end - note["time_s"])
        play_s = end + min(DEFAULT_TAIL_S, end)
    left, right, version = play(patch, notes, play_s, params)
    if version != engine:
        raise RenderFailed(read(ENGINE_CHANGED))
    gain_left, gain_right = track_gains(track.gain_db, track.pan)
    left *= np.float32(gain_left)
    right *= np.float32(gain_right)
    envelope = level_envelope(song, track, frames, RATE)
    if envelope is not None:
        left[:frames] *= envelope
        right[:frames] *= envelope
        left[frames:] *= envelope[-1]
        right[frames:] *= envelope[-1]
    if loop:
        left = wrap_tail(left, frames, RATE)
        right = wrap_tail(right, frames, RATE)
    starts = [n["time_s"] for n in notes] if notes_sound(patch) else None
    lufs = loudness_lufs(left, right, RATE)
    return (
        left,
        right,
        {
            "id": track.id,
            "name": track.name,
            "gain_db": track.gain_db,
            "pan": track.pan,
            "samples_sha256": samples_sha256(left, right),
            "features": measure(left, right, RATE, note_starts=starts, tempo_bpm=song.tempo_bpm),
            "levels_dbfs": levels(left, right, RATE, bars),
            "loudness_lufs": None if lufs is None else round(lufs, 1),
            "bands": band_shares(left, right, RATE),
        },
    )
