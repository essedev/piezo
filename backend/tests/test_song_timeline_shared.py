"""The shared song cases in contracts/songs, also run by Vitest on engine/bindings/js/song.ts."""

import json
from pathlib import Path
from typing import Any

import pytest

from app.engine.catalog import get_catalog
from app.songs.mixing import frames_of
from app.songs.schema import Automation, Song
from app.songs.timeline import curve_steps, track_notes, track_params

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts" / "songs"
CASES = json.loads((CONTRACTS / "timeline.json").read_text())["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_song_timeline(case: dict[str, Any]) -> None:
    song = Song.model_validate(case["song"])
    track = song.tracks[0]
    duration = song.duration_s()
    expect = case["expect"]
    assert duration == expect["duration_s"]
    assert track_notes(song, track) == expect["notes"]
    assert track_params(song, track, duration, get_catalog()) == expect["params"]
    level = (
        [
            list(s)
            for s in curve_steps(song, Automation(module="level", param="db", points=track.level))
        ]
        if track.level
        else None
    )
    assert level == expect["level"]


@pytest.mark.parametrize("case", json.loads((CONTRACTS / "length.json").read_text()))
def test_song_frames(case: dict[str, Any]) -> None:
    song = Song.model_validate({k: v for k, v in case.items() if k != "frames"})
    assert frames_of(song.duration_s(), 48000) == case["frames"]
