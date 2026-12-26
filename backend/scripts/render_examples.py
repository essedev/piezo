"""Renders the example songs (patches/songs) to the MP3 files the README plays, in docs/audio.

    cd backend && uv run python -m scripts.render_examples [id ...]

Each one goes through the same tracks, mix and master as a song in the library. A loop is written
twice in a row, so that its seam can be heard. It needs ffmpeg with libmp3lame.
"""

import multiprocessing
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from functools import reduce
from pathlib import Path
from typing import Any

import numpy as np

from app.core.config import REPO_ROOT
from app.engine import host
from app.render.engine import RENDER_SAMPLE_RATE as RATE
from app.render.loudness import loudness_lufs
from app.songs.examples import ExampleSong, example_songs, find_example
from app.songs.mixing import frames_of, master
from app.songs.tracks import render_track

OUT = REPO_ROOT / "docs" / "audio"
BITRATE = "160k"


def _track(example_id: str, index: int) -> tuple[Any, Any]:
    example = find_example(example_id)
    song, duration = example.song, example.song.duration_s()
    left, right, _ = render_track(
        song,
        song.tracks[index],
        duration,
        frames_of(duration, RATE),
        example.use == "loop",
        [],
        host.engine_version(),
    )
    return left, right


def mix(example: ExampleSong) -> tuple[Any, Any]:
    """The mastered mix of an example, its tracks played on every core."""
    song, count = example.song, len(example.song.tracks)
    with ProcessPoolExecutor(mp_context=multiprocessing.get_context("spawn")) as pool:
        tracks = list(pool.map(_track, [example.id] * count, range(count)))
    left = reduce(np.add, (t[0] for t in tracks))
    right = reduce(np.add, (t[1] for t in tracks))
    loop = example.use == "loop"
    mastered = master(left, right, RATE, song.limiter_db, song.loudness_target, loop=loop)
    return mastered.left, mastered.right


def write_mp3(path: Path, left: Any, right: Any) -> None:
    """Encodes a mix, handing ffmpeg raw floats."""
    pcm = np.column_stack((left, right)).astype("<f4").tobytes()
    source = ["-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-"]
    encoder = ["-codec:a", "libmp3lame", "-b:a", BITRATE]
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", *source, *encoder, str(path)], input=pcm, check=True
    )


def main(wanted: list[str]) -> None:
    """Renders the examples named, or all of them."""
    OUT.mkdir(parents=True, exist_ok=True)
    for example_id in wanted or list(example_songs()):
        example = find_example(example_id)
        left, right = mix(example)
        lufs = loudness_lufs(left, right, RATE)
        if example.use == "loop":
            left, right = np.tile(left, 2), np.tile(right, 2)
        path = OUT / f"{example.id}.mp3"
        write_mp3(path, left, right)
        print(f"{path.relative_to(REPO_ROOT)}: {len(left) / RATE:.1f} s, {lufs:.1f} LUFS")


if __name__ == "__main__":
    main(sys.argv[1:])
