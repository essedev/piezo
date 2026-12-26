"""What an agent does while it arranges (real Postgres, real renders): several tracks in one call,
a room around a voice, a render against a video's cues, the way back to what a render heard."""

from typing import Any

import numpy as np
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.engine.catalog import get_catalog
from app.library.factory import factory_voices
from app.library.given import given_patch
from app.patch.schema import Patch
from app.render.engine import RENDER_SAMPLE_RATE, play
from app.songs.instrument import (
    NotAnInstrument,
    instrument_patch,
    own_modules,
    set_instrument,
    space_of,
    voice_of,
)
from app.songs.mixing import master
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_factory_voices import Audio, rms_db
from tests.test_mcp_tools import sessions
from tests.test_songs import bare, clip

__all__ = ["sessions"]  # fixture


def voice_patch(voice_id: str, space: float | None = None) -> Any:
    voice = factory_voices()[voice_id]
    return instrument_patch(
        voice.patch, voice.name, voice.id, get_catalog(), voice.polyphony, None, space
    )


def struck(patch: Any, note: int) -> Audio:
    events = [{"time_s": 0.0, "note": note, "velocity": 0.9, "duration_s": 0.1}]
    left, right, _ = play(patch.to_json(), events, 3.0, None)
    return Audio(left, right)


@pytest.mark.parametrize(
    ("voice_id", "note"), [("factory:kick-round", 36), ("factory:pluck-string", 60)]
)
def test_a_room_adds_a_tail_and_leaves_the_voice_as_it_is(voice_id: str, note: int) -> None:
    dry, wet = (struck(voice_patch(voice_id, space), note) for space in (None, 0.4))
    hit = RENDER_SAMPLE_RATE // 50
    # The first 20 ms are the voice alone; a second later only the room sounds.
    assert np.allclose(dry.left[:hit], wet.left[:hit], atol=0.05)
    late = slice(RENDER_SAMPLE_RATE * 7 // 10, RENDER_SAMPLE_RATE)
    assert rms_db(wet.left[late], wet.right[late]) > rms_db(dry.left[late], dry.right[late]) + 5


def test_a_room_with_nothing_of_it_in_the_mix_changes_nothing() -> None:
    # The room takes the speaker's right inlet, which a voice with one outlet leaves free.
    for voice_id in ("factory:kick-round", "factory:pluck-string", "factory:bass-sub"):
        closed = set_instrument(voice_patch(voice_id), get_catalog(), space=0)
        # It is there, for a curve to open.
        assert any(m.id == "space" for m in closed.modules) and space_of(closed) == 0
        dry, wet = (struck(patch, 48) for patch in (voice_patch(voice_id), closed))
        assert np.array_equal(dry.left, wet.left) and np.array_equal(dry.right, wet.right)


def test_a_room_around_a_voice_with_one_outlet_stays_in_the_middle() -> None:
    catalog = get_catalog()
    stereo = voice_patch("factory:kick-round").to_json()
    stereo["cables"] = [c for c in stereo["cables"] if c["to"]["port"] != "right"]
    mono = Patch.model_validate(stereo)
    dry, wet = (struck(p, 48) for p in (mono, set_instrument(mono, catalog, space=0.3)))
    hit = slice(0, RENDER_SAMPLE_RATE // 50)
    assert rms_db(wet.left[hit], wet.left[hit]) == pytest.approx(
        rms_db(wet.right[hit], wet.right[hit]), abs=0.5
    )
    assert np.allclose(dry.right[hit], wet.right[hit], atol=0.05)


def test_the_room_is_built_once_then_only_turned() -> None:
    catalog = get_catalog()
    plain = voice_patch("factory:kick-round")
    assert space_of(plain) == 0 and set_instrument(plain, catalog) == plain
    roomy = set_instrument(plain, catalog, space=0.3)
    assert space_of(roomy) == 0.3 and own_modules(roomy) == []
    louder = set_instrument(roomy, catalog, space=0.6)
    assert space_of(louder) == 0.6 and len(louder.modules) == len(roomy.modules)
    # The voice stays a voice: its knobs still turn.
    found = voice_of(louder)
    assert found is not None
    knob = found[1][0].id
    turned = set_instrument(louder, catalog, knobs={knob: 0.9})
    assert space_of(turned) == 0.6
    with pytest.raises(NotAnInstrument):
        set_instrument(given_patch(bare(), catalog), catalog, space=0.3)


def test_what_the_master_did_to_a_mix() -> None:
    seconds = np.arange(RENDER_SAMPLE_RATE * 2) / RENDER_SAMPLE_RATE
    calm = (0.1 * np.sin(2 * np.pi * 440 * seconds)).astype(np.float32)
    # The peak is on the right alone: what the limiter does there counts as much.
    peaky = calm.copy()
    peaky[RENDER_SAMPLE_RATE : RENDER_SAMPLE_RATE + 480] *= 8
    untouched = master(calm, calm, RENDER_SAMPLE_RATE, -1, None)
    assert (untouched.gain_db, untouched.limited_db) == (0, 0)
    held = master(calm, peaky, RENDER_SAMPLE_RATE, -7.96, None)
    assert held.gain_db == 0 and held.limited_db == pytest.approx(6.0, abs=0.1)
    # The gain is the one given, also where the limiter never lets go.
    loud = master(calm, calm, RENDER_SAMPLE_RATE, -30, -14)
    assert loud.gain_db > 0 and np.abs(loud.left).max() <= 10 ** (-30 / 20) + 1e-6
    raised_peak = 20 * np.log10(np.abs(calm).max()) + loud.gain_db
    assert loud.limited_db == pytest.approx(raised_peak + 30, abs=0.1)
    # Too short to have a loudness: the peaks are held all the same.
    blip = peaky[RENDER_SAMPLE_RATE - 4800 : RENDER_SAMPLE_RATE + 4800]
    brief = master(blip, blip, RENDER_SAMPLE_RATE, -7.96, -14)
    assert brief.gain_db == 0 and brief.limited_db == pytest.approx(6.0, abs=0.1)
    silence = np.zeros(4800, dtype=np.float32)
    assert master(silence, silence, RENDER_SAMPLE_RATE, None, -14).limited_db == 0


async def test_arranging_a_song_against_a_video(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:write"])

        async def call(name: str, /, **args: Any) -> tuple[bool, Any]:
            return await call_tool(client, token, name, args)

        kick = clip(0, [(b, 36, 0.2) for b in range(4)], length=4)
        failed, made = await call(
            "create_song",
            title="Video",
            tempo_bpm=120,
            length_beats=4,
            tracks=[{"id": "kick", "voice": "factory:kick-round", "clips": [kick], "space": 0.3}],
        )
        assert not failed, made
        assert made["tracks"][0]["space"] == 0.3
        song = made["song_id"]
        cues = {"length_s": 2, "cues": [{"time_s": 1, "kind": "cut"}, {"time_s": 1.25}]}
        failed, first = await call("render_song", song_id=song, wait_s=50, cues=cues)
        assert not failed and first["status"] == "done", first
        assert {"gain_db", "limited_db"} == set(first["mix"]["master"])
        on_kick, between = first["cue_check"]["cues"]
        assert on_kick["tracks"] == ["kick"] and between["tracks"] == []

        # A new track and a turned one together, then one mistake that stops both.
        hat = clip(0, [(b + 0.5, 60, 0.1) for b in range(4)], length=4)
        failed, changed = await call(
            "set_tracks",
            song_id=song,
            tracks=[
                {"id": "kick", "gain_db": -3, "space": 0},
                {"id": "hat", "voice": "factory:hat-closed", "clips": [hat]},
            ],
        )
        assert not failed, changed
        assert [t["id"] for t in changed["tracks"]] == ["kick", "hat"]
        assert "space" not in changed["tracks"][0] and changed["version"] == 2
        for tracks, reason in (
            ([{"id": "kick", "gain_db": 0}, {"id": "nuova"}], "needs something to play"),
            ([{"id": "kick", "gain_db": 0}, {"id": "kick", "pan": 0.2}], "there twice"),
        ):
            failed, refused = await call("set_tracks", song_id=song, tracks=tracks)
            assert failed and reason in refused
        failed, read = await call("get_song", song_id=song)
        assert not failed and read["version"] == 2 and read["tracks"][0]["gain_db"] == -3

        # Back to what the first render heard, as a new version.
        render = first["render_id"]
        failed, back = await call("restore_song", song_id=song, render_id=render)
        assert not failed and back["version"] == 3, back
        failed, read = await call("get_song", song_id=song)
        assert [t["id"] for t in read["tracks"]] == ["kick"] and read["tracks"][0]["space"] == 0.3
        failed, other = await call(
            "create_song", title="Altra", length_beats=4, tracks=[{"id": "a", "patch": bare()}]
        )
        assert not failed, other
        failed, refused = await call("restore_song", song_id=other["song_id"], render_id=render)
        assert failed and "no such render" in refused
