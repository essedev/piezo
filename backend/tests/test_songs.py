"""Songs: the document's rules, beats to seconds, the mix law, and the MCP tools that create,
change and render a song (real Postgres, real OAuth tokens, real renders of short songs)."""

import io
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import numpy as np
import pytest
import soundfile
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.engine.catalog import get_catalog
from app.library.service import create_patch
from app.patch.models import LivePatch
from app.render.engine import render
from app.songs.models import SongRender
from app.songs.render import INTERRUPTED, fail_interrupted
from app.songs.schema import Song, song_errors
from app.songs.timeline import AUTOMATION_STEP_S, track_notes, track_params
from app.songs.tracks import track_gains
from tests.mcp_support import access_token, browser, call_tool, mcp_app, rpc
from tests.moment_support import played_patch
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture


def patch_json(shape: float = 0.0) -> dict[str, Any]:
    return played_patch(get_catalog(), {"cristallo-1": {"shape": shape}})


def clip(start: float, notes: list[tuple[float, int, float]], length: float = 4) -> dict[str, Any]:
    """A clip at `start` with notes (beat, MIDI note, length in beats)."""
    return {
        "start_beat": start,
        "length_beats": length,
        "notes": [
            {"beat": b, "note": n, "velocity": 0.8, "length_beats": ln} for b, n, ln in notes
        ],
    }


def song(length_beats: float | None = None, **fields: Any) -> Song:
    """A song at 120 BPM with one track; `fields` go to the track."""
    track = {"id": "lead", "name": "Lead", "patch": patch_json(), "clips": [], **fields}
    return Song.model_validate({"tempo_bpm": 120, "length_beats": length_beats, "tracks": [track]})


def test_clips_become_notes_in_seconds_cut_at_the_clip_end() -> None:
    made = song(clips=[clip(4, [(0, 60, 1), (3, 64, 4)]), clip(0, [(0.5, 57, 0.5)])])
    assert track_notes(made, made.tracks[0]) == [
        {"time_s": 0.25, "note": 57, "velocity": 0.8, "duration_s": 0.25},
        {"time_s": 2.0, "note": 60, "velocity": 0.8, "duration_s": 0.5},
        # Held for 4 beats from beat 3 of a 4-beat clip: cut after one beat.
        {"time_s": 3.5, "note": 64, "velocity": 0.8, "duration_s": 0.5},
    ]
    # The last note ends at 4 s, then the release tail.
    assert made.duration_s() == 6.0
    assert song(length_beats=16).duration_s() == 8.0


def test_a_loop_repeats_its_notes_until_the_clip_ends() -> None:
    looped = {**clip(4, [(0, 60, 0.5), (0.5, 64, 1.0)], length=3.5), "loop_beats": 1}
    made = song(clips=[looped])
    played = [(n["time_s"], n["note"], n["duration_s"]) for n in track_notes(made, made.tracks[0])]
    # Four turns of a beat from beat 4 (2 s); the held note is cut at its turn's end, the last
    # turn at the clip's end, half a beat in: its second note never starts.
    assert played == [
        (2.0, 60, 0.25),
        (2.25, 64, 0.25),
        (2.5, 60, 0.25),
        (2.75, 64, 0.25),
        (3.0, 60, 0.25),
        (3.25, 64, 0.25),
        (3.5, 60, 0.25),
    ]
    assert made.duration_s() == 3.75 + 2.0
    with pytest.raises(ValueError, match="after the end of the loop"):
        song(clips=[{**clip(0, [(1.5, 60, 0.5)]), "loop_beats": 1}])
    with pytest.raises(ValueError, match="the loop is longer than the clip"):
        song(clips=[{**clip(0, [(0, 60, 0.5)], length=2), "loop_beats": 4}])
    # Notes are counted as played: a short loop over a long clip can be too many.
    many = song(clips=[{**clip(0, [(0, 60, 0.01)], length=8000), "loop_beats": 0.25}])
    assert any("notes, at most" in e for e in song_errors(many, get_catalog()))


def test_a_loop_sounds_as_the_notes_written_out() -> None:
    pattern = [(0, 57, 0.25), (0.5, 60, 0.25), (0.75, 64, 0.5)]
    written = [(b + turn, n, ln) for turn in range(8) for b, n, ln in pattern]
    looped = song(length_beats=10, clips=[{**clip(1, pattern, length=8), "loop_beats": 1}])
    out = song(length_beats=10, clips=[clip(1, written, length=8)])
    renders = [
        render(
            s.tracks[0].patch.to_json(),
            track_notes(s, s.tracks[0]),
            s.duration_s(),
            keyboard_hears=True,
            tempo_bpm=120,
        )
        for s in (looped, out)
    ]
    assert renders[0].samples_sha256 == renders[1].samples_sha256
    assert renders[0].left.any()


def test_a_curve_holds_ramps_in_steps_and_jumps() -> None:
    points = [
        {"beat": 2, "value": 400},
        {"beat": 4, "value": 400},
        {"beat": 6, "value": 800},
        {"beat": 6, "value": 200},
    ]
    curve = {"module": "cristallo-1", "param": "tune", "points": points}
    made = song(automation=[curve])
    steps = track_params(made, made.tracks[0], 10.0, get_catalog())
    values = [(round(c["time_s"], 4), round(c["value"], 4)) for c in steps]
    # Held from the start, flat until beat 4 (2 s), a ramp to beat 6 (3 s), then a jump.
    assert values[0] == (0.0, 400)
    ramp = values[1:-1]
    assert len(ramp) == round(1.0 / AUTOMATION_STEP_S)
    assert ramp[0][0] == pytest.approx(2.0 + AUTOMATION_STEP_S) and ramp[-1] == (3.0, 800)
    assert values[-1] == (3.0, 200)
    assert all(c["time_s"] < 2.5 for c in track_params(made, made.tracks[0], 2.5, get_catalog()))


def test_the_mix_scales_by_gain_and_balance() -> None:
    assert track_gains(0, 0) == (1.0, 1.0)
    assert track_gains(0, 1) == (0.0, 1.0)
    assert track_gains(0, -0.5) == (1.0, 0.5)
    left, right = track_gains(-6, 0)
    assert left == right == pytest.approx(0.501, abs=0.001)


def test_song_errors_name_every_problem() -> None:
    catalog = get_catalog()
    assert song_errors(song(clips=[clip(0, [(0, 60, 1)])]), catalog) == []
    curve = {"module": "cristallo-1", "param": "nope", "points": [{"beat": 0, "value": 1}]}
    wide = {"module": "cristallo-1", "param": "shape", "points": [{"beat": 0, "value": 9}]}
    errors = song_errors(song(automation=[curve, wide]), catalog)
    assert any("nope" in e for e in errors) and any("shape" in e for e in errors)
    long = song(length_beats=1000)
    assert any("the song lasts" in e for e in song_errors(long, catalog))
    twice = Song.model_validate({"tracks": [{"id": "a", "name": "A", "patch": patch_json()}] * 2})
    assert any("repeated id" in e for e in song_errors(twice, catalog))
    with pytest.raises(ValueError, match="after the end of the clip"):
        song(clips=[clip(0, [(4, 60, 1)])])
    with pytest.raises(ValueError, match="in order of beat"):
        song(automation=[{**wide, "points": [{"beat": 2, "value": 0}, {"beat": 1, "value": 0}]}])


def bare(shape: float = 0.0) -> dict[str, Any]:
    """The patch as a client writes it: no layout."""
    patch = patch_json(shape)
    return {"modules": patch["modules"], "cables": patch["cables"]}


async def download(client: AsyncClient, url: str) -> np.ndarray[Any, Any]:
    response = await client.get(url.removeprefix("http://localhost:4690"))
    assert response.status_code == 200
    samples, rate = soundfile.read(io.BytesIO(response.content), dtype="float32")
    assert rate == 48000
    return np.asarray(samples)


async def test_an_agent_makes_changes_and_renders_a_song(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        async with sessions() as session, session.begin():
            saved = await create_patch(
                session, user.id, name="Basso", graph=patch_json(0.5), catalog=get_catalog()
            )
        failed, made = await call_tool(
            client,
            token,
            "create_song",
            {
                "title": "Prova",
                "tempo_bpm": 120,
                "tracks": [
                    {"id": "lead", "patch": bare(), "clips": [clip(0, [(0, 60, 1), (2, 64, 1)])]},
                    {
                        "id": "bass",
                        "name": "Basso",
                        "patch_id": str(saved.id),
                        "gain_db": -6,
                        "pan": -0.5,
                        "clips": [clip(0, [(0, 36, 2)])],
                    },
                ],
            },
        )
        assert not failed, made
        song_id = made["song_id"]
        assert made["version"] == 1 and made["duration_s"] == 3.5
        assert [t["id"] for t in made["tracks"]] == ["lead", "bass"]
        assert made["tracks"][1]["from_saved_patch"] == str(saved.id)
        async with sessions() as session:
            live = select(func.count()).where(LivePatch.user_id == user.id)
            assert await session.scalar(live) == 0

        failed, rendered = await call_tool(
            client,
            token,
            "render_song",
            {"song_id": song_id, "stems": True, "wait_s": 50, "detail": True},
        )
        assert not failed, rendered
        assert rendered["status"] == "done" and rendered["progress"] == 1.0
        assert [t["id"] for t in rendered["tracks"]] == ["lead", "bass"]
        mix = await download(client, rendered["mix"]["audio"]["url"])
        lead = await download(client, rendered["tracks"][0]["audio"]["url"])
        bass = await download(client, rendered["tracks"][1]["audio"]["url"])
        assert mix.shape == lead.shape == (round(3.5 * 48000), 2)
        # Gain, balance and level are already in the stems.
        expected = lead + bass
        assert np.abs(mix - expected).max() < 4 / 32767
        assert np.abs(bass).max() > 0.01

        # Over time: a point per bar of 4/4 at 120 BPM (3.5 s is two bars), levels per track.
        assert [p["bar"] for p in rendered["mix"]["curve"]] == [1, 2]
        assert rendered["mix"]["curve"][0]["onsets"] >= 1
        assert len(rendered["tracks"][1]["levels_dbfs"]) == 2
        assert rendered["mix"]["features"]["attack"]["onset_times_s"][0] == pytest.approx(
            0, abs=0.02
        )

        again = await call_tool(
            client,
            token,
            "render_song",
            {"song_id": song_id, "wait_s": 0, "window": {"start_beat": 2, "end_beat": 4}},
        )
        assert again[1]["render_id"] == rendered["render_id"]
        window = again[1]["window"]
        assert (window["start_beat"], window["end_beat"]) == (2, 4)
        # The second note of the lead starts at beat 2, one second in.
        assert window["features"]["attack"]["onset_times_s"][0] == pytest.approx(1.0, abs=0.02)

        failed, conflict = await call_tool(
            client,
            token,
            "set_tracks",
            {"song_id": song_id, "tracks": [{"id": "lead", "muted": True}], "expected_version": 9},
        )
        assert failed and "version 1" in conflict
        failed, changed = await call_tool(
            client,
            token,
            "set_tracks",
            {"song_id": song_id, "tracks": [{"id": "lead", "muted": True}], "expected_version": 1},
        )
        assert not failed, changed
        # Only the track that changed: a client that turned a fader knows the others.
        assert changed["version"] == 2
        assert changed["tracks"] == [{**made["tracks"][0], "muted": True}]

        failed, alone = await call_tool(
            client, token, "render_song", {"song_id": song_id, "wait_s": 50}
        )
        assert not failed, alone
        assert alone["render_id"] != rendered["render_id"]
        assert alone["muted"] == ["lead"] and [t["id"] for t in alone["tracks"]] == ["bass"]
        assert "audio" not in alone["tracks"][0]  # no stems asked
        # In short unless asked: what it takes to balance the mix.
        assert "features" not in alone["mix"] and "curve" not in alone["mix"]
        assert alone["mix"]["loudness_lufs"] is not None and alone["mix"]["hearing"]
        assert len(json.dumps(alone)) < 3000

        failed, wrong = await call_tool(
            client,
            token,
            "set_tracks",
            {
                "song_id": song_id,
                "tracks": [
                    # All or nothing: the good change goes down with the wrong one.
                    {"id": "bass", "gain_db": -9},
                    {
                        "id": "lead",
                        "automation": [
                            {"module": "nope-1", "param": "x", "points": [{"beat": 0, "value": 1}]}
                        ],
                    },
                ],
            },
        )
        assert failed and "nothing changed" in wrong and "nope-1" in wrong
        failed, slower = await call_tool(
            client, token, "update_song", {"song_id": song_id, "tempo_bpm": 60, "title": "Lenta"}
        )
        assert not failed, slower
        assert slower["title"] == "Lenta" and slower["duration_s"] == 5.0
        failed, fewer = await call_tool(
            client, token, "remove_track", {"song_id": song_id, "track_id": "lead"}
        )
        assert not failed and fewer["version"] == slower["version"] + 1
        failed, left = await call_tool(client, token, "get_song", {"song_id": song_id})
        assert [t["id"] for t in left["tracks"]] == ["bass"]
        failed, whole = await call_tool(
            client, token, "get_song", {"song_id": song_id, "track_id": "bass"}
        )
        assert whole["track"]["clips"][0]["notes"][0]["note"] == 36 and whole["patch_summary"]
        failed, none = await call_tool(
            client, token, "get_song", {"song_id": song_id, "track_id": "lead"}
        )
        assert failed and "its tracks are bass" in none

        failed, listed = await call_tool(client, token, "list_songs")
        assert [s["song_id"] for s in listed["songs"]] == [song_id]
        failed, full = await call_tool(
            client, token, "get_song", {"song_id": song_id, "include_patches": True}
        )
        assert full["document"]["tracks"][0]["patch"]["modules"]
        failed, _ = await call_tool(client, token, "delete_song", {"song_id": song_id})
        assert not failed
        failed, gone = await call_tool(client, token, "get_song", {"song_id": song_id})
        assert failed and "list_songs" in gone


async def test_a_song_that_cannot_play_fails_with_the_reason(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:write"])
        _, made = await call_tool(
            client,
            token,
            "create_song",
            {"title": "Vuota", "tracks": [{"id": "a", "patch": bare()}]},
        )
        failed, state = await call_tool(
            client, token, "render_song", {"song_id": made["song_id"], "wait_s": 50}
        )
        assert not failed, state
        assert state["status"] == "failed" and "length_beats" in state["error"]

        failed, error = await call_tool(
            client, token, "create_song", {"title": "X", "tracks": [{"id": "a"}]}
        )
        assert failed and "needs something to play" in error
        failed, error = await call_tool(
            client, token, "get_song_render", {"render_id": str(uuid.uuid4())}
        )
        assert failed and "render the song again" in error


async def test_reading_and_rendering_need_only_patch_read(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        response = await rpc(
            client, token, "tools/call", {"name": "create_song", "arguments": {"title": "No"}}
        )
        assert response.status_code == 403
        failed, listed = await call_tool(client, token, "list_songs")
        assert not failed and listed == {"songs": []}


async def test_a_restart_fails_the_renders_it_interrupted(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        _, made = await call_tool(client, token, "create_song", {"title": "Lunga"})
    # A render left queued by a process that is gone: no task runs it here.
    now = datetime.now(UTC)
    async with sessions() as session, session.begin():
        row = SongRender(
            user_id=user.id,
            song_id=uuid.UUID(made["song_id"]),
            song_version=1,
            document={},
            engine_version="x",
            stems=False,
            status="queued",
            progress=0.0,
            expires_at=now + timedelta(hours=1),
        )
        session.add(row)
    await fail_interrupted(sessions)
    async with sessions() as session:
        failed = await session.get(SongRender, row.id)
    assert failed is not None and failed.status == "failed" and failed.error == INTERRUPTED.en
