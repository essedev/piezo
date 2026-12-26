"""The voices piezo comes with (patches/voices): each one is rendered and held to what a track
needs from it - it sounds at every note it is made for, follows velocity, dies away, never clips,
obeys its knobs, and sits at the level of its role - and the MCP tools and the page play them."""

import math
import multiprocessing
from collections.abc import Mapping
from concurrent.futures import ProcessPoolExecutor
from typing import Any, NamedTuple

import numpy as np
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.engine.catalog import get_catalog
from app.library.factory import FactoryVoice, factory_voices
from app.render.engine import RENDER_SAMPLE_RATE, play
from app.render.loudness import loudness_lufs
from app.songs.instrument import instrument_patch
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_auth import log_in
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture

VOICES = list(factory_voices().values())
KIT = {36, 38, 39, 42, 46}
# Where a role sits at gain 0 when it plays the phrase below, in LUFS: a kick on every beat, a
# bass line, a chord every two beats... Wide, because the phrase is not each voice's own.
LEVELS = {
    "kick": -24,
    "snare": -28,
    "clap": -30,
    "hat": -33,
    "perc": -27,
    "kit": -25,
    "bass": -27,
    "lead": -27,
    "pluck": -27,
    "bell": -28,
    "keys": -28,
    "chord": -28,
    "pad": -29,
}
TOLERANCE_LU = 5.0
# How far apart the same note struck again and again may play. A plucked string and an echo move
# by about 6 dB on their own; past that it is two oscillators in unison that cancel each other,
# and a line stumbles. Pads and effects move on purpose.
STEADY_DB = 6.5


class Audio(NamedTuple):
    """What came out, without the measures a render adds."""

    left: Any
    right: Any


type Played = list[tuple[float, int, float, float]]


def played(
    voice: FactoryVoice, notes: Played, seconds: float, knobs: Mapping[str, float] | None = None
) -> Audio:
    """The voice as a track plays it: notes as (second, MIDI note, velocity, length)."""
    patch = instrument_patch(
        voice.patch, voice.name, voice.id, get_catalog(), voice.polyphony, knobs
    )
    events = [{"time_s": t, "note": n, "velocity": v, "duration_s": d} for t, n, v, d in notes]
    left, right, _ = play(patch.to_json(), events, seconds, None)
    return Audio(left, right)


def peak(audio: Audio) -> float:
    return float(max(np.abs(audio.left).max(), np.abs(audio.right).max()))


def rms_db(*channels: Any) -> float:
    power = float(np.mean([np.mean(np.square(c, dtype=np.float64)) for c in channels]))
    return 10 * math.log10(max(power, 1e-18))


def notes_of(voice: FactoryVoice) -> list[int]:
    """The notes to try: the kit's five, or the bottom, the middle and the top of the range."""
    if voice.role == "kit":
        return sorted(KIT)
    if voice.low is None or voice.high is None:
        return [60]
    return [voice.low, (voice.low + voice.high) // 2, voice.high]


def phrase(voice: FactoryVoice) -> Played:
    """Four seconds of what the role usually plays."""
    middle = notes_of(voice)[len(notes_of(voice)) // 2]
    match voice.role:
        case "kit":
            kick = [(t / 2, 36, 0.9, 0.1) for t in range(8)]
            hats = [(t / 2 + 0.25, 46, 0.7, 0.1) for t in range(8)]
            return [*kick, *hats, *((t + 0.5, 38, 0.8, 0.1) for t in range(4))]
        case "pad" | "keys":
            return [(t, middle + x, 0.7, 1.8) for t in (0, 2) for x in (0, 3, 7, 10)]
        case "chord":
            return [(t, middle + x, 0.8, 0.2) for t in (0, 1, 2, 3) for x in (0, 3, 7)]
        case "hat":
            return [(t / 4, middle, 0.7, 0.05) for t in range(16)]
        case "snare" | "clap":
            return [(t + 0.5, middle, 0.8, 0.1) for t in range(4)]
        case _:
            return [(t / 2, middle, 0.8, 0.4) for t in range(8)]


def test_the_manifest_covers_every_role_and_every_voice_has_the_same_face() -> None:
    assert len(VOICES) >= 30
    assert {v.role for v in VOICES} == {*LEVELS, "fx"}
    for voice in VOICES:
        inlets = [m.id for m in voice.patch.modules if m.type == "inlet"]
        outlets = [m.id for m in voice.patch.modules if m.type == "outlet"]
        assert (inlets, outlets) == (["pitch", "gate", "velocity"], ["left", "right"]), voice.id
        knobs = voice.patch.macros or []
        assert 3 <= len(knobs) <= 5, voice.id
        assert all((k.min, k.max) == (0, 1) for k in knobs), voice.id
        assert set(voice.description) == {"en", "it"} and voice.tags, voice.id


def faults(voice_id: str) -> list[str]:
    """What is wrong with a voice, by playing it: every check a track relies on."""
    voice = factory_voices()[voice_id]
    found: list[str] = []
    held = 4.0 if voice.role in ("pad", "fx") else 0.5
    notes = notes_of(voice)
    middle = notes[len(notes) // 2]
    for note in notes:
        # The tail is the slow part to render: the middle note is enough to see it end.
        audio = played(voice, [(0, note, 0.8, held)], held + (9 if note == middle else 0.5))
        sounding = round(held * RENDER_SAMPLE_RATE)
        if not (np.isfinite(audio.left).all() and np.isfinite(audio.right).all()):
            found.append(f"not a number at {note}")
        if rms_db(audio.left[:sounding], audio.right[:sounding]) < -60:
            found.append(f"silent at {note}")
        if note == middle and rms_db(audio.left[-4800:], audio.right[-4800:]) > -55:
            found.append("never ends")
        if abs(float(audio.left.mean())) > 0.004:
            found.append(f"offset at {note}")

    soft, hard = (played(voice, [(0, middle, v, held)], held + 1) for v in (0.3, 1.0))
    if rms_db(hard.left, hard.right) - rms_db(soft.left, soft.right) < 5:
        found.append("deaf to velocity")

    if voice.role not in ("pad", "fx"):
        again = played(voice, [(t / 2, middle, 0.8, 0.4) for t in range(16)], 8.0)
        frames = RENDER_SAMPLE_RATE // 2
        each = [
            rms_db(again.left[i * frames :][:frames], again.right[i * frames :][:frames])
            for i in range(16)
        ]
        if max(each) - min(each) > STEADY_DB:
            found.append(f"the same note plays {max(each) - min(each):.1f} dB apart")

    # As hard as a track can ask: every voice at once at full velocity, then every knob full up.
    low = voice.low or 60
    chord = [low + x for x in (12, 15, 19, 22, 24, 27, 31, 34)[: voice.polyphony]]
    everything: Played = [(0, n, 1.0, 1.0) for n in (notes if voice.role == "kit" else chord)]
    if peak(played(voice, everything, 2.0)) > 0.999:
        found.append("clips on a full chord")
    knobs = [k.id for k in voice.patch.macros or []]
    if peak(played(voice, phrase(voice), 4.0, dict.fromkeys(knobs, 1.0))) > 0.999:
        found.append("clips with every knob up")

    plain = played(voice, phrase(voice), 4.0)
    loudness = loudness_lufs(plain.left, plain.right, RENDER_SAMPLE_RATE)
    wanted = LEVELS.get(voice.role)
    if loudness is None or (wanted is not None and abs(loudness - wanted) > TOLERANCE_LU):
        found.append(f"plays at {loudness} LUFS, a {voice.role} sits at {wanted}")
    level = rms_db(plain.left, plain.right)
    for knob in knobs:
        # Past the first notes' end: a release is heard only there.
        down, up = (played(voice, phrase(voice), 2.5, {knob: end}) for end in (0.0, 1.0))
        if rms_db(down.left - up.left) - level < -32:
            found.append(f"{knob} does nothing")
    return found


@pytest.fixture(scope="module")
def all_faults() -> dict[str, list[str]]:
    """Every voice played once, on every core: minutes of audio on a single one."""
    ids = [v.id for v in VOICES]
    with ProcessPoolExecutor(mp_context=multiprocessing.get_context("spawn")) as pool:
        return dict(zip(ids, pool.map(faults, ids), strict=True))


@pytest.mark.parametrize("voice_id", [v.id for v in VOICES])
def test_a_factory_voice_is_ready_to_play(voice_id: str, all_faults: dict[str, list[str]]) -> None:
    assert all_faults[voice_id] == []


def arrangement() -> list[dict[str, Any]]:
    """A bar of house, each track named after a voice."""

    def clip(notes: list[tuple[float, int]], length: float) -> dict[str, Any]:
        return {
            "start_beat": 0,
            "length_beats": 4,
            "notes": [
                {"beat": b, "note": n, "velocity": 0.8, "length_beats": length} for b, n in notes
            ],
        }

    chord = [(0.5, 57 + x) for x in (0, 3, 7, 10)]
    return [
        {
            "id": "kick",
            "voice": "factory:kick-round",
            "clips": [clip([(b, 60) for b in range(4)], 0.2)],
        },
        {
            "id": "bass",
            "voice": "factory:bass-round",
            "knobs": {"brightness": 0.8},
            "clips": [clip([(0.5, 33), (1.5, 33)], 0.4)],
            "automation": [
                {
                    "module": "voice",
                    "param": "brightness",
                    "points": [{"beat": 0, "value": 0.2}, {"beat": 4, "value": 0.9}],
                }
            ],
        },
        {"id": "chords", "voice": "factory:stab-dub", "clips": [clip(chord, 0.3)]},
    ]


async def test_an_agent_arranges_with_voices_named_by_their_id(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:write"])
        failed, listed = await call_tool(client, token, "list_voices", {"role": "bass"})
        assert not failed, listed
        assert {v["role"] for v in listed["voices"]} == {"bass"}
        acid = next(v for v in listed["voices"] if v["id"] == "factory:bass-acid")
        assert acid["notes"] == [30, 60] and 0 <= acid["knobs"]["brightness"] <= 1
        failed, wrong = await call_tool(client, token, "list_voices", {"role": "tuba"})
        assert failed and "the roles are bass, bell" in wrong

        failed, made = await call_tool(
            client,
            token,
            "create_song",
            {"title": "House", "length_s": 2.0, "tracks": arrangement()},
        )
        assert not failed, made
        assert made["duration_s"] == 2.0 and "warnings" not in made
        bass = made["tracks"][1]
        assert bass["voice"] == "factory:bass-round" and bass["knobs"]["brightness"] == 0.8
        assert made["tracks"][2]["polyphony"] == 8
        song = {"song_id": made["song_id"]}

        failed, done = await call_tool(client, token, "render_song", {**song, "wait_s": 50})
        assert not failed and done["status"] == "done", done
        assert all(t["loudness_lufs"] > -45 for t in done["tracks"])

        async def change(track: dict[str, Any]) -> tuple[bool, Any]:
            return await call_tool(client, token, "set_tracks", {**song, "tracks": [track]})

        # A knob, then the polyphony: the rest of the track stays.
        failed, turned = await change({"id": "bass", "knobs": {"decay": 0.9}})
        assert not failed, turned
        assert turned["tracks"][0]["knobs"]["decay"] == 0.9
        assert (
            turned["tracks"][0]["knobs"]["brightness"] == 0.8 and turned["tracks"][0]["notes"] == 2
        )
        failed, thin = await change({"id": "chords", "polyphony": 2})
        assert not failed and "holds up to 4 notes but plays 2" in thin["warnings"][0]
        # Another voice under the same notes.
        failed, swapped = await change({"id": "bass", "voice": "factory:lead-saw"})
        assert not failed and swapped["tracks"][0]["voice"] == "factory:lead-saw"
        assert any("outside the 55 to 88" in w for w in swapped["warnings"])

        for track, reason in (
            ({"id": "bass", "knobs": {"wobble": 1}}, 'has no knob "wobble"'),
            ({"id": "bass", "knobs": {"brightness": 7}}, "goes from 0 to 1"),
            ({"id": "bass", "voice": "factory:nope"}, "see list_voices"),
            ({"id": "new", "gain_db": -3}, "needs something to play"),
        ):
            failed, refused = await change(track)
            assert failed and reason in refused

        # An exact length gives way to one in beats, and goes away with 0.
        async def update(**fields: Any) -> Any:
            failed, updated = await call_tool(client, token, "update_song", {**song, **fields})
            assert not failed, updated
            return updated

        assert (await update(length_beats=8))["length_s"] is None
        assert (await update(length_s=3.5))["duration_s"] == 3.5
        assert (await update(length_s=0))["duration_s"] == 4.0


async def test_a_factory_voice_enters_the_live_patch_and_the_page(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        failed, added = await call_tool(page, token, "add_voice", {"voice_id": "factory:bass-acid"})
        assert not failed and added["definition"] == "acid-bass", added
        failed, fresh = await call_tool(page, token, "refresh_voice", {"definition": "acid-bass"})
        assert not failed, fresh
        failed, listed = await call_tool(page, token, "list_voices", {"role": "bass"})
        held = {v["id"]: v.get("in_live_patch") for v in listed["voices"]}
        assert held["factory:bass-acid"] == "acid-bass" and held["factory:bass-sub"] is None

        voices = (await page.get("/api/voices")).json()
        assert len(voices) == len(VOICES)
        assert voices[0]["factory"]["role"] == "kick" and voices[0]["knobs"]
        ready = await page.get("/api/voices/factory:pad-warm/instrument")
        assert ready.status_code == 200, ready.text
        assert [m["id"] for m in ready.json()["patch"]["modules"]] == ["keys", "voice", "speaker"]
        assert (await page.get("/api/voices/factory:nope/instrument")).status_code == 404
