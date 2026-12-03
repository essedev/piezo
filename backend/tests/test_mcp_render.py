"""Renders without the live patch: render_patch and render_audio on a patch given as JSON or a
saved one, render_audio's temporary link, automation, and save_patch of a given patch. Real
Postgres and OAuth tokens; the live patch must stay as it was (here: never created)."""

import io
from datetime import UTC, datetime, timedelta
from typing import Any

import numpy as np
import pytest
import soundfile
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.audio.models import AudioFile
from app.audio.service import file_name
from app.engine.catalog import get_catalog
from app.library.service import create_patch
from app.patch.models import LivePatch, SavedPatch
from app.users.models import User
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.moment_support import phrase, played_patch
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture


def bare_patch() -> dict[str, Any]:
    """played_patch as a client would write it: no layout, only the parameters it changes."""
    patch = played_patch(get_catalog())
    modules = [{**m, "params": {}} for m in patch["modules"]]
    modules[1]["params"] = {"shape": 0.5}
    return {"modules": modules, "cables": patch["cables"]}


async def live_patches(sessions: async_sessionmaker[AsyncSession], user: User) -> int:
    async with sessions() as session:
        query = select(func.count()).where(LivePatch.user_id == user.id)
        return await session.scalar(query) or 0


async def test_a_given_or_saved_patch_renders_without_touching_the_live_one(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:read"])

        failed, heard = await call_tool(client, token, "render_patch", {"patch": bare_patch()})
        assert not failed, heard
        assert heard["source"] == "given" and heard["version"] is None
        assert heard["features"]["register"]["pitch_name"] == "C4"

        async with sessions() as session, session.begin():
            saved = await create_patch(
                session,
                user.id,
                name="Basso",
                graph=played_patch(get_catalog()),
                catalog=get_catalog(),
            )
        failed, heard = await call_tool(
            client, token, "render_patch", {"patch_id": str(saved.id), "notes": phrase(note=45)}
        )
        assert not failed, heard
        assert heard["source"] == "saved" and heard["name"] == "Basso"
        assert heard["features"]["register"]["pitch_name"] == "A2"
        assert await live_patches(sessions, user) == 0

        failed, error = await call_tool(
            client, token, "render_patch", {"patch": bare_patch(), "patch_id": str(saved.id)}
        )
        assert failed and "not both" in error
        wrong = {**bare_patch(), "modules": [{"id": "x", "type": "nope", "params": {}}]}
        failed, error = await call_tool(client, token, "render_patch", {"patch": wrong})
        assert failed and "unknown type" in error


async def test_automation_turns_a_knob_while_the_patch_plays(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        notes = [{"time_s": 0, "note": 57, "velocity": 1, "duration_s": 2}]
        args = {"patch": bare_patch(), "notes": notes}
        _, still = await call_tool(client, token, "render_patch", args)
        sweep = [
            {"time_s": i * 0.02, "module": "cristallo-1", "param": "tune", "value": i * 0.2}
            for i in range(50)
        ]
        failed, moved = await call_tool(
            client, token, "render_patch", {**args, "automation": sweep}
        )
        assert not failed, moved
        assert moved["rendered"]["automation"] == 50
        assert moved["rendered"]["samples_sha256"] != still["rendered"]["samples_sha256"]
        assert (
            moved["features"]["register"]["high_midi"] > still["features"]["register"]["high_midi"]
        )

        wrong = [{"time_s": 0, "module": "cristallo-1", "param": "nope", "value": 1}]
        failed, error = await call_tool(
            client, token, "render_patch", {**args, "automation": wrong}
        )
        assert failed and "Invalid automation" in error and "nope" in error


async def test_a_window_and_a_curve_show_the_render_over_time(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        # Silence for a second, then four notes half a second apart.
        notes = [
            {"time_s": 1 + i * 0.5, "note": 60, "velocity": 1, "duration_s": 0.2} for i in range(4)
        ]
        args = {"patch": bare_patch(), "notes": notes, "duration_s": 3.5}
        failed, heard = await call_tool(
            client,
            token,
            "render_patch",
            {**args, "window": {"start_s": 1.0, "end_s": 3.0}, "curve_every_s": 1.0},
        )
        assert not failed, heard
        assert heard["features"]["attack"]["onset_times_s"] == pytest.approx(
            [1.0, 1.5, 2.0, 2.5], abs=0.02
        )
        window = heard["window"]
        assert (window["start_s"], window["end_s"]) == (1.0, 3.0)
        assert (
            window["features"]["level"]["sounding_ratio"]
            > heard["features"]["level"]["sounding_ratio"]
        )
        assert window["hearing"]
        assert [p["index"] for p in heard["curve"]] == [0, 1]
        assert [p["onsets"] for p in heard["curve"]] == [2, 2]

        failed, by_beat = await call_tool(
            client, token, "render_patch", {**args, "tempo_bpm": 120, "curve_every_beats": 2}
        )
        assert not failed, by_beat
        assert [p["bar"] for p in by_beat["curve"]] == [1, 1, 2, 2]
        assert by_beat["curve"][0]["onsets"] == 0 and by_beat["curve"][1]["onsets"] == 2

        failed, error = await call_tool(
            client, token, "render_patch", {**args, "curve_every_beats": 2}
        )
        assert failed and "needs tempo_bpm" in error
        failed, error = await call_tool(
            client, token, "render_patch", {**args, "window": {"start_s": 9}}
        )
        assert failed and "after the end" in error


async def test_render_audio_hands_over_a_flac_until_it_expires(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        failed, done = await call_tool(
            client,
            token,
            "render_audio",
            {"patch": bare_patch(), "notes": phrase(), "name": "basso/prova"},
        )
        assert not failed, done
        audio = done["audio"]
        assert audio["filename"] == "basso-prova.flac"
        assert audio["samples_sha256"] == done["rendered"]["samples_sha256"]
        path = audio["url"].removeprefix("http://localhost:4690")

        response = await client.get(path, headers={"Origin": ""})
        assert response.status_code == 200
        assert response.headers["content-type"] == "audio/flac"
        assert "basso-prova.flac" in response.headers["content-disposition"]
        samples, rate = soundfile.read(io.BytesIO(response.content), dtype="float32")
        assert rate == 48000
        assert samples.shape == (round(done["rendered"]["duration_s"] * 48000), 2)
        assert np.abs(samples).max() > 0.01

        async with sessions() as session, session.begin():
            await session.execute(
                update(AudioFile).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
            )
        assert (await client.get(path)).status_code == 404
        assert (await client.get("/api/audio/nope")).status_code == 404


async def test_save_patch_keeps_a_given_patch_without_opening_it(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        failed, error = await call_tool(client, token, "save_patch", {"patch": bare_patch()})
        assert failed and "name" in error

        failed, saved = await call_tool(
            client, token, "save_patch", {"patch": bare_patch(), "name": "Prova cassa"}
        )
        assert not failed, saved
        async with sessions() as session:
            row = await session.get(SavedPatch, saved["patch_id"])
        assert row is not None and row.user_id == user.id and row.origin == "llm"
        assert row.graph["modules"][1]["params"]["shape"] == 0.5
        assert set(row.graph["layout"]["modules"]) == {m["id"] for m in row.graph["modules"]}
        assert await live_patches(sessions, user) == 0


def test_file_names_drop_separators() -> None:
    assert file_name("a/b\\c\n") == "a-b-c.flac"
    assert file_name(" .. ") == "piezo.flac"


def voice_in_a_sub_patch() -> dict[str, Any]:
    """bare_patch with its oscillator and filter closed in a sub-patch, as a client writes it."""
    flat = bare_patch()
    keep = [m for m in flat["modules"] if m["type"] not in ("osc", "ladder")]
    inside = [m for m in flat["modules"] if m["type"] in ("osc", "ladder")]
    inner_ids = {m["id"] for m in inside}

    def side(ref: dict[str, str], jack: str) -> dict[str, str]:
        return {"module": "voce-1", "port": jack} if ref["module"] in inner_ids else ref

    cables, inner_cables = [], []
    for c in flat["cables"]:
        a, b = c["from"]["module"] in inner_ids, c["to"]["module"] in inner_ids
        if a and b:
            inner_cables.append(c)
        elif b:
            jack = f"in-{c['to']['module']}-{c['to']['port']}"
            inner_cables.append({"from": {"module": jack, "port": "out"}, "to": c["to"]})
            cables.append({**c, "to": side(c["to"], jack)})
        elif a:
            jack = f"out-{c['from']['module']}-{c['from']['port']}"
            inner_cables.append({"from": c["from"], "to": {"module": jack, "port": "in"}})
            cables.append({**c, "from": side(c["from"], jack)})
        else:
            cables.append(c)
    jacks = {
        e["module"]: "inlet" if e["port"] == "out" else "outlet"
        for c in inner_cables
        for e in (c["from"], c["to"])
        if e["module"] not in inner_ids
    }
    inner_modules = inside + [{"id": j, "type": t, "params": {}} for j, t in jacks.items()]
    return {
        "modules": [*keep, {"id": "voce-1", "type": "sub:voce", "params": {}}],
        "cables": cables,
        "definitions": {
            "voce": {"name": "Voce", "patch": {"modules": inner_modules, "cables": inner_cables}}
        },
    }


async def test_a_sub_patch_renders_as_the_same_patch_written_out(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        notes = [{"time_s": 0, "note": 57, "velocity": 1, "duration_s": 1}]
        failed, flat = await call_tool(
            client, token, "render_patch", {"patch": bare_patch(), "notes": notes}
        )
        assert not failed, flat
        nested = voice_in_a_sub_patch()
        inner = next(
            m["id"] for m in nested["definitions"]["voce"]["patch"]["modules"] if m["type"] == "osc"
        )
        sweep = [{"time_s": 0.5, "module": f"voce-1/{inner}", "param": "tune", "value": 7}]
        failed, rendered = await call_tool(
            client, token, "render_patch", {"patch": nested, "notes": notes}
        )
        assert not failed, rendered
        assert rendered["rendered"]["samples_sha256"] == flat["rendered"]["samples_sha256"]
        # Automation reaches a module inside the sub-patch by its unrolled id.
        failed, moved = await call_tool(
            client, token, "render_patch", {"patch": nested, "notes": notes, "automation": sweep}
        )
        assert not failed, moved
        assert moved["rendered"]["samples_sha256"] != flat["rendered"]["samples_sha256"]
        wrong = [{"time_s": 0.5, "module": "voce-1/nope", "param": "tune", "value": 7}]
        failed, error = await call_tool(
            client, token, "render_patch", {"patch": nested, "notes": notes, "automation": wrong}
        )
        assert failed and "voce-1/nope" in error
