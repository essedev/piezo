"""The mix beyond fixed gains (P3): a track's level curve and the limiter on the mix, alone and
through an MCP client on real Postgres."""

import math

import numpy as np
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.songs.mixing import level_envelope, limit
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_mcp_tools import sessions
from tests.test_songs import bare, clip, download, song

__all__ = ["sessions"]  # fixture

RATE = 48000


def level(*points: tuple[float, float]) -> list[dict[str, float]]:
    return [{"beat": b, "value": v} for b, v in points]


def test_a_level_curve_fades_to_silence_in_steps() -> None:
    made = song(length_beats=8, level=level((0, 0), (4, -60)))
    envelope = level_envelope(made, made.tracks[0], 4 * RATE, RATE)
    assert envelope is not None
    # Full level at the start, silence from beat 4 (2 s): the bottom of the range is silence.
    assert envelope[0] == 1.0 and envelope[2 * RATE] == 0.0 and not envelope[2 * RATE :].any()
    assert all(np.diff(envelope[: 2 * RATE]) <= 0)
    # A jump: -6 dB until beat 2 (1 s), then full level.
    jump = song(length_beats=8, level=level((0, -6), (2, -6), (2, 0)))
    envelope = level_envelope(jump, jump.tracks[0], 2 * RATE, RATE)
    assert envelope is not None
    assert envelope[RATE - 1] == pytest.approx(0.501, abs=0.001) and envelope[RATE] == 1.0
    assert level_envelope(song(), song().tracks[0], RATE, RATE) is None


def test_the_level_is_checked() -> None:
    with pytest.raises(ValueError, match="the level go in order of beat"):
        song(level=level((4, 0), (2, -6)))
    with pytest.raises(ValueError, match="from -60 to 12 dB"):
        song(level=level((0, 20)))


def test_the_limiter_holds_the_peaks_and_leaves_the_quiet_alone() -> None:
    t = np.arange(RATE, dtype=np.float64) / RATE
    loud = (2.0 * np.sin(2 * math.pi * 110 * t)).astype(np.float32)
    quiet = (0.5 * np.sin(2 * math.pi * 110 * t)).astype(np.float32)
    ceiling = 10 ** (-1 / 20)
    left, right = limit(loud, loud, -1.0, RATE)
    assert np.abs(left).max() <= ceiling + 1e-6 and np.abs(right).max() <= ceiling + 1e-6
    # Below the ceiling it does nothing, sample for sample.
    left, _ = limit(quiet, quiet, -1.0, RATE)
    assert np.array_equal(left, quiet)


async def test_an_agent_fades_a_track_and_limits_the_mix(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:write"])
        held = clip(0, [(b, 48, 1) for b in range(8)], length=8)
        failed, made = await call_tool(
            client,
            token,
            "create_song",
            {
                "title": "Sfumata",
                "length_beats": 8,
                "limiter_db": -1,
                "tracks": [
                    {
                        "id": "lead",
                        "patch": bare(),
                        "gain_db": 12,
                        "clips": [held],
                        "level": level((0, 0), (4, 0), (6, -60)),
                    }
                ],
            },
        )
        assert not failed, made
        assert made["limiter_db"] == -1 and made["tracks"][0]["level_points"] == 3
        failed, done = await call_tool(
            client, token, "render_song", {"song_id": made["song_id"], "wait_s": 50}
        )
        assert not failed and done["status"] == "done", done
        mix = await download(client, done["mix"]["audio"]["url"])
        # Held under the ceiling (within the 16 bits of the file), silent after beat 6 (3 s).
        assert np.abs(mix).max() <= 10 ** (-1 / 20) + 2 / 32767
        assert np.abs(mix[: 2 * RATE]).max() > 0.5
        assert not mix[3 * RATE :].any()

        failed, changed = await call_tool(
            client, token, "update_song", {"song_id": made["song_id"], "no_limiter": True}
        )
        assert not failed and changed["limiter_db"] is None, changed
        failed, error = await call_tool(
            client,
            token,
            "update_song",
            {"song_id": made["song_id"], "limiter_db": -1, "no_limiter": True},
        )
        assert failed and "not both" in error


async def test_an_agent_reads_the_balance_and_brings_the_mix_to_its_loudness(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:write"])
        low = clip(0, [(b, 24, 1) for b in range(8)], length=8)
        failed, made = await call_tool(
            client,
            token,
            "create_song",
            {
                "title": "Bilancio",
                "length_beats": 8,
                "tracks": [{"id": "basso", "patch": bare(), "gain_db": -12, "clips": [low]}],
            },
        )
        assert not failed, made
        failed, done = await call_tool(
            client, token, "render_song", {"song_id": made["song_id"], "wait_s": 50}
        )
        assert not failed and done["status"] == "done", done
        mix = done["mix"]
        # A low note alone, quiet: the warnings say so, with the numbers behind them.
        assert {w["code"] for w in mix["balance"]} >= {"bass_heavy", "quiet"}
        assert mix["bands"]["bass"] > 65 and mix["loudness_lufs"] < -16
        track = done["tracks"][0]
        assert track["loudness_lufs"] < -16 and track["bands"]["bass"] > 65

        failed, changed = await call_tool(
            client, token, "update_song", {"song_id": made["song_id"], "loudness_target": -12}
        )
        assert not failed and changed["loudness_target"] == -12, changed
        failed, done = await call_tool(
            client, token, "render_song", {"song_id": made["song_id"], "wait_s": 50}
        )
        assert not failed and done["status"] == "done", done
        assert done["mix"]["loudness_lufs"] == pytest.approx(-12, abs=0.5)
        assert "quiet" not in {w["code"] for w in done["mix"]["balance"]}
        mix_audio = await download(client, done["mix"]["audio"]["url"])
        assert np.abs(mix_audio).max() <= 10 ** (-1 / 20) + 2 / 32767
