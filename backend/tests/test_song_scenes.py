"""Scene events in songs (docs/features/scenes.md #Songs (S4)): how they turn knobs over a track,
against curves, through exposed knobs, and that a song with them sounds like the same song
with the curves written by hand."""

import itertools
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.engine.catalog import get_catalog
from app.patch.glide import GLIDE_STEP_S
from app.render.engine import render
from app.songs.schema import Song, song_errors
from app.songs.timeline import track_notes, track_params
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.moment_support import played_patch
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture


def scene_patch() -> dict[str, Any]:
    """The played patch with a Drive before the output, in v4, with two scenes, and a sub-patch
    "livello" whose exposed knob "quanto" moves the resonance of the filter inside."""
    catalog = get_catalog()
    patch = played_patch(catalog)
    drive = catalog.module("drive")
    assert drive is not None
    patch["schema_version"] = 4
    patch["modules"].append(
        {"id": "drive-1", "type": "drive", "params": {p.id: p.default for p in drive.params}}
    )
    patch["modules"].append({"id": "livello-1", "type": "sub:livello", "params": {"quanto": 1.0}})
    patch["cables"] = [c for c in patch["cables"] if c["to"]["module"] != "altoparlante-1"] + [
        {"from": {"module": "valvola-1", "port": "out"}, "to": {"module": "drive-1", "port": "in"}},
        {"from": {"module": "drive-1", "port": "out"}, "to": {"module": "livello-1", "port": "in"}},
        {
            "from": {"module": "livello-1", "port": "out"},
            "to": {"module": "altoparlante-1", "port": "left"},
        },
    ]
    patch["layout"]["modules"] |= {"drive-1": {"x": 0, "y": 300}, "livello-1": {"x": 300, "y": 300}}
    patch["definitions"] = {
        "livello": {
            "name": "Livello",
            "patch": {
                "modules": [
                    {"id": "in", "type": "inlet", "params": {}},
                    {
                        "id": "prisma-1",
                        "type": "ladder",
                        "params": {"cutoff": 18000.0, "resonance": 1.0, "cv_amount": 0.0},
                    },
                    {"id": "out", "type": "outlet", "params": {}},
                ],
                "cables": [
                    {
                        "from": {"module": "in", "port": "out"},
                        "to": {"module": "prisma-1", "port": "in"},
                    },
                    {
                        "from": {"module": "prisma-1", "port": "out"},
                        "to": {"module": "out", "port": "in"},
                    },
                ],
                "layout": {
                    "modules": {
                        "in": {"x": 0, "y": 0},
                        "prisma-1": {"x": 260, "y": 0},
                        "out": {"x": 520, "y": 0},
                    }
                },
                "macros": [
                    {
                        "id": "quanto",
                        "label": "Quanto",
                        "min": 0.0,
                        "max": 1.0,
                        "default": 1.0,
                        "scale": "linear",
                        "targets": [
                            {"module": "prisma-1", "param": "resonance", "min": 0.0, "max": 1.0}
                        ],
                    }
                ],
            },
        }
    }
    patch["scenes"] = {
        "calma": {
            "name": "Calma",
            "values": {"cristallo-1.shape": 0.0, "drive-1.shape": 0.0, "livello-1.quanto": 0.5},
        },
        "aspra": {
            "name": "Aspra",
            "values": {"cristallo-1.shape": 1.0, "drive-1.shape": 2.0, "livello-1.quanto": 1.0},
        },
    }
    return patch


def song(**fields: Any) -> Song:
    """A song at 120 BPM in 4/4 (a beat is 0.5 s, a bar 2 s) with one track; `fields` go to it."""
    track = {"id": "lead", "name": "Lead", "patch": scene_patch(), "clips": [], **fields}
    return Song.model_validate({"tempo_bpm": 120, "length_beats": 16, "tracks": [track]})


def changes_of(made: Song, module: str, param: str) -> list[tuple[float, float]]:
    return [
        (c["time_s"], c["value"])
        for c in track_params(made, made.tracks[0], 8.0, get_catalog())
        if (c["module"], c["param"]) == (module, param)
    ]


def test_a_scene_event_glides_from_where_the_knob_is() -> None:
    made = song(scenes=[{"beat": 2, "scene": "aspra", "morph_beats": 2}])
    steps = changes_of(made, "cristallo-1", "shape")
    # From beat 2 (1 s) for 2 beats (1 s), one step every 10 ms, from 0 to 1.
    assert len(steps) == round(1.0 / GLIDE_STEP_S)
    assert steps[0] == pytest.approx((1.0 + GLIDE_STEP_S, GLIDE_STEP_S))
    assert steps[-1] == (2.0, 1.0)
    assert all(b[1] > a[1] for a, b in itertools.pairwise(steps))


def test_a_choice_changes_on_the_next_bar() -> None:
    made = song(scenes=[{"beat": 1, "scene": "aspra", "morph_beats": 2}])
    # Beat 1 is inside the first bar: the shape of the Drive changes at beat 4 (2 s).
    assert changes_of(made, "drive-1", "shape") == [(2.0, 2.0)]
    on_bar = song(scenes=[{"beat": 4, "scene": "aspra", "morph_beats": 2}])
    assert changes_of(on_bar, "drive-1", "shape") == [(2.0, 2.0)]


def test_an_exposed_knob_glides_the_parameters_it_moves() -> None:
    made = song(scenes=[{"beat": 0, "scene": "calma", "morph_beats": 2}])
    steps = changes_of(made, "livello-1/prisma-1", "resonance")
    # quanto from 1 to 0.5 is the resonance from 1 to 0.5, in a straight line over 1 s.
    assert steps[-1] == (1.0, 0.5)
    assert steps[49] == pytest.approx((0.5, 0.75))
    assert not changes_of(made, "livello-1", "quanto")


def test_a_recall_during_a_glide_starts_from_the_value_it_reached() -> None:
    made = song(
        scenes=[
            {"beat": 0, "scene": "aspra", "morph_beats": 4},
            {"beat": 2, "scene": "calma", "morph_beats": 2},
        ]
    )
    steps = changes_of(made, "cristallo-1", "shape")
    # The second recall takes the knob at 1 s, where the first reached 0.495 on its last step
    # before; from there it glides back to 0 by 2 s, never higher.
    rising = [s for s in steps if s[0] < 1.0]
    assert rising[-1] == pytest.approx((0.99, 0.495))
    assert steps[len(rising)][1] < 0.495
    assert steps[-1] == (2.0, 0.0)


def test_whichever_starts_last_holds_the_knob() -> None:
    curve = {
        "module": "cristallo-1",
        "param": "shape",
        "points": [{"beat": 0, "value": 0.2}, {"beat": 8, "value": 0.6}],
    }
    made = song(automation=[curve], scenes=[{"beat": 4, "scene": "aspra", "morph_beats": 0}])
    steps = changes_of(made, "cristallo-1", "shape")
    # The curve ramps until the scene jumps at 2 s; its last point, at beat 8, is later than
    # the scene and takes the knob back.
    assert all(t < 2.0 for t, _ in steps[:-2])
    assert steps[-2:] == [(2.0, 1.0), (4.0, 0.6)]
    later = {**curve, "points": [*curve["points"], {"beat": 12, "value": 0.1}]}
    made = song(automation=[later], scenes=[{"beat": 4, "scene": "aspra", "morph_beats": 0}])
    steps = changes_of(made, "cristallo-1", "shape")
    # A point of the curve after the scene takes the knob back: from beat 8 it ramps to 0.1.
    assert (2.0, 1.0) in steps
    assert (4.0, 0.6) in steps
    assert steps[-1] == pytest.approx((6.0, 0.1))
    # On the same beat the scene wins over the curve.
    same = {**curve, "points": [{"beat": 0, "value": 0.2}, {"beat": 4, "value": 0.3}]}
    made = song(automation=[same], scenes=[{"beat": 4, "scene": "aspra", "morph_beats": 0}])
    assert changes_of(made, "cristallo-1", "shape")[-1] == (2.0, 1.0)


def test_without_scene_events_the_curves_stay_on_the_patch_knobs() -> None:
    curve = {"module": "livello-1", "param": "quanto", "points": [{"beat": 0, "value": 0.3}]}
    made = song(automation=[curve])
    assert track_params(made, made.tracks[0], 8.0, get_catalog()) == [
        {"time_s": 0.0, "module": "livello-1", "param": "quanto", "value": 0.3}
    ]


def test_scene_events_are_checked() -> None:
    with pytest.raises(ValueError, match="the scene events go in order of beat"):
        song(scenes=[{"beat": 4, "scene": "aspra"}, {"beat": 2, "scene": "calma"}])
    made = song(scenes=[{"beat": 0, "scene": "nebbia"}])
    assert any("has no scenes nebbia" in e for e in song_errors(made, get_catalog()))
    assert song_errors(song(scenes=[{"beat": 0, "scene": "calma"}]), get_catalog()) == []


def test_a_song_with_scene_events_sounds_as_with_the_curves_written_by_hand() -> None:
    notes = [{"beat": b, "note": 57, "velocity": 0.8, "length_beats": 0.5} for b in range(16)]
    clips = [{"start_beat": 0, "length_beats": 16, "notes": notes}]
    events = [
        {"beat": 1, "scene": "aspra", "morph_beats": 0},
        {"beat": 9, "scene": "calma", "morph_beats": 0},
    ]
    with_scenes = song(clips=clips, scenes=events)
    # The same jumps as curves: the oscillator and the exposed knob on the event's beat, the
    # Drive's shape (a choice) on the next bar.
    curves = [
        {
            "module": "cristallo-1",
            "param": "shape",
            "points": [
                {"beat": 0, "value": 0.0},
                {"beat": 1, "value": 0.0},
                {"beat": 1, "value": 1.0},
                {"beat": 9, "value": 1.0},
                {"beat": 9, "value": 0.0},
            ],
        },
        {
            "module": "livello-1",
            "param": "quanto",
            "points": [
                {"beat": 0, "value": 1.0},
                {"beat": 9, "value": 1.0},
                {"beat": 9, "value": 0.5},
            ],
        },
        {
            "module": "drive-1",
            "param": "shape",
            "points": [
                {"beat": 0, "value": 0.0},
                {"beat": 4, "value": 0.0},
                {"beat": 4, "value": 2.0},
                {"beat": 12, "value": 2.0},
                {"beat": 12, "value": 0.0},
            ],
        },
    ]
    by_hand = song(clips=clips, automation=curves)
    catalog = get_catalog()
    rendered = [
        render(
            made.tracks[0].patch.to_json(),
            track_notes(made, made.tracks[0]),
            made.duration_s(),
            keyboard_hears=True,
            tempo_bpm=120,
            params=track_params(made, made.tracks[0], made.duration_s(), catalog),
        )
        for made in (with_scenes, by_hand)
    ]
    assert rendered[0].samples_sha256 == rendered[1].samples_sha256
    # And the scenes do change the sound: without them it is another render.
    plain = song(clips=clips)
    alone = render(
        plain.tracks[0].patch.to_json(),
        track_notes(plain, plain.tracks[0]),
        plain.duration_s(),
        keyboard_hears=True,
        tempo_bpm=120,
    )
    assert alone.samples_sha256 != rendered[0].samples_sha256
    assert rendered[0].left.any()


async def test_an_agent_writes_scene_events_into_a_track(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:write"])
        notes = [{"beat": b, "note": 57, "velocity": 0.8, "length_beats": 0.5} for b in range(8)]
        failed, made = await call_tool(
            client,
            token,
            "create_song",
            {
                "title": "Scene",
                "length_beats": 8,
                "tracks": [
                    {
                        "id": "lead",
                        "patch": scene_patch(),
                        "clips": [{"start_beat": 0, "length_beats": 8, "notes": notes}],
                        "scenes": [{"beat": 2, "scene": "aspra", "morph_beats": 2}],
                    }
                ],
            },
        )
        assert not failed, made
        assert made["tracks"][0]["scene_events"] == 1
        song_id = made["song_id"]
        failed, error = await call_tool(
            client,
            token,
            "set_tracks",
            {"song_id": song_id, "tracks": [{"id": "lead", "scenes": [{"beat": 0, "scene": "x"}]}]},
        )
        assert failed and "has no scenes x" in error
        failed, read = await call_tool(
            client, token, "get_song", {"song_id": song_id, "track_id": "lead"}
        )
        assert not failed, read
        assert read["track"]["scenes"] == [{"beat": 2.0, "scene": "aspra", "morph_beats": 2.0}]
        failed, rendered = await call_tool(
            client, token, "render_song", {"song_id": song_id, "wait_s": 50}
        )
        assert not failed and rendered["status"] == "done", rendered
