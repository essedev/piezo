"""Measures over time: onset times in the features, segments in seconds and in beats, the curve
of a signal built to change, a window measured on its own, and refresh-features on renders of an
older features version (real Postgres)."""

import io
from typing import Any

import numpy as np
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.render import cli
from app.render.curve import (
    InvalidWindow,
    beat_segments,
    curve,
    even_segments,
    levels,
    window_features,
)
from app.render.features import FEATURES_VERSION, measure
from app.render.models import Render
from tests.oauth_flow import new_user
from tests.test_mcp_tools import sessions
from tests.test_moment_search import PLUCK, committed_moment

__all__ = ["sessions"]  # fixture

RATE = 48000


def tone(seconds: float, freq: float, level: float) -> np.ndarray[Any, np.dtype[np.float64]]:
    t = np.arange(round(seconds * RATE)) / RATE
    return level * np.sin(2 * np.pi * freq * t)


def clicks(seconds: float, every_s: float) -> np.ndarray[Any, np.dtype[np.float64]]:
    """Short bursts of a tone every every_s seconds: one onset each."""
    signal = np.zeros(round(seconds * RATE))
    burst = tone(0.05, 880, 0.5)
    for start in np.arange(0, seconds, every_s):
        a = round(start * RATE)
        signal[a : a + len(burst)] = burst[: len(signal) - a]
    return signal


def test_onset_times_are_where_sounds_start() -> None:
    signal = clicks(2.0, 0.5)
    features = measure(signal, signal, RATE)
    times = features["attack"]["onset_times_s"]
    assert len(times) == features["attack"]["onsets"] == 4
    assert times == pytest.approx([0.0, 0.5, 1.0, 1.5], abs=0.01)


def test_segments_in_seconds_and_in_beats() -> None:
    cut = even_segments(0.0, 2.5, 1.0)
    assert [(s.start_s, s.end_s) for s in cut] == [(0, 1), (1, 2), (2, 2.5)]
    # 120 BPM, 4/4: bars of 2 s, labelled from bar 1 as musicians count.
    bars = beat_segments(0.0, 10.0, 4.0, 120.0, 4.0)
    assert [s.label for s in bars] == [
        {"beat": 0.0, "bar": 1},
        {"beat": 4.0, "bar": 2},
        {"beat": 8.0, "bar": 3},
    ]
    assert bars[-1].end_s == pytest.approx(5.0)
    with pytest.raises(InvalidWindow, match="at most"):
        even_segments(0.0, 600.0, 0.1)
    with pytest.raises(InvalidWindow, match="at least"):
        even_segments(0.0, 1.0, 0.01)


def test_the_curve_shows_where_the_sound_changes() -> None:
    # One second of silence, one of a quiet low tone, one of loud high clicks.
    signal = np.concatenate([np.zeros(RATE), tone(1.0, 220, 0.05), clicks(1.0, 0.25)])
    points = curve(signal, signal, RATE, even_segments(0.0, 3.0, 1.0))
    silent, low, busy = points
    assert silent["rms_dbfs"] < -100 and silent["centroid_hz"] is None and silent["onsets"] == 0
    assert low["rms_dbfs"] == pytest.approx(-29, abs=1)
    assert low["centroid_hz"] == pytest.approx(220, abs=30)
    assert busy["onsets"] == 4 and busy["centroid_hz"] > 600
    assert busy["peak_dbfs"] == pytest.approx(-6, abs=0.5)
    assert levels(signal, signal, RATE, even_segments(0.0, 3.0, 1.0))[1] == low["rms_dbfs"]


def test_a_window_measures_like_a_render_of_it() -> None:
    signal = np.concatenate([tone(1.0, 220, 0.3), clicks(1.0, 0.25)])
    window = window_features(signal, signal, RATE, 1.0, 2.0)
    alone = measure(signal[RATE:], signal[RATE:], RATE)
    assert window["level"] == alone["level"]
    # Onset times stay on the clock of the whole render.
    assert window["attack"]["onset_times_s"] == pytest.approx([1.0, 1.25, 1.5, 1.75], abs=0.01)
    with pytest.raises(InvalidWindow, match="after the end"):
        window_features(signal, signal, RATE, 5.0, 6.0)
    with pytest.raises(InvalidWindow, match="start < end"):
        window_features(signal, signal, RATE, 1.0, 1.0)


async def test_refresh_features_measures_old_renders_again(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with sessions() as session:
        user = await new_user(session)
    moment_id = await committed_moment(sessions, user.id, PLUCK, "vecchio")
    async with sessions() as session:
        render = await session.scalar(select(Render).where(Render.moment_id == moment_id))
        assert render is not None
        fresh = render.features
        old = {k: v for k, v in fresh.items() if k != "attack"} | {"version": 1}
        await session.execute(
            update(Render).where(Render.id == render.id).values(features=old, features_version=1)
        )
        await session.commit()

    out = io.StringIO()
    assert await cli.run(["refresh-features"], sessions, stdout=out) == 0
    assert "features measured again: 1" in out.getvalue()
    async with sessions() as session:
        refreshed = await session.scalar(select(Render).where(Render.moment_id == moment_id))
        assert refreshed is not None
        assert refreshed.features_version == FEATURES_VERSION
        attack = refreshed.features["attack"]
        # Measured on the 16-bit FLAC: the same onsets as the float render.
        assert attack["onset_times_s"] == fresh["attack"]["onset_times_s"]
        assert refreshed.features["tempo"] == fresh["tempo"]
    out = io.StringIO()
    assert await cli.run(["refresh-features"], sessions, stdout=out) == 0
    assert "features measured again: 0" in out.getvalue()
