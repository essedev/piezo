"""The MCP tools on the live patch: reads, writes through the page's service, idempotency, the
shared undo stack, the history with the client, and the broadcast to an open page socket.
"""

import json
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import Any

import pytest
from httpx import AsyncClient
from httpx_ws import AsyncWebSocketSession, aconnect_ws
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.oauth.models import OAuthClient
from app.patch.models import LivePatch, PatchChange
from app.users.models import User
from tests.mcp_support import access_token, browser, call_tool, key, mcp_app
from tests.test_auth import log_in
from tests.test_live_socket import base_patch

TIMEOUT = 5.0


@pytest.fixture
def sessions(db_engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(db_engine, expire_on_commit=False)


@asynccontextmanager
async def page(client: AsyncClient, user: User) -> AsyncIterator[AsyncWebSocketSession]:
    """The user's page on /ws/live, past its first snapshot (initialized if empty)."""
    await log_in(client, user.email)
    async with live_socket(client) as ws:
        first = await receive(ws)
        if first["patch"] is None:
            await ws.send_json({"type": "init", "patch": base_patch()})
            await receive(ws)
        yield ws


def live_socket(client: AsyncClient) -> AbstractAsyncContextManager[AsyncWebSocketSession]:
    return aconnect_ws(f"{client.base_url}/ws/live", client)


async def receive(ws: AsyncWebSocketSession) -> dict[str, Any]:
    message: dict[str, Any] = await ws.receive_json(timeout=TIMEOUT)
    return message


async def history_rows(sessions: async_sessionmaker[AsyncSession], user: User) -> list[PatchChange]:
    async with sessions() as session:
        rows = await session.scalars(
            select(PatchChange)
            .join(LivePatch, LivePatch.id == PatchChange.live_patch_id)
            .where(LivePatch.user_id == user.id)
            .order_by(PatchChange.version)
        )
        return list(rows)


async def test_reads_on_a_user_without_a_live_patch_guide_the_model(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        failed, empty = await call_tool(client, token, "get_patch")
        assert not failed
        assert (empty["version"], empty["patch"]) == (None, None)
        assert "add_module" in empty["guidance"]
        failed, history = await call_tool(client, token, "get_history")
        assert (failed, history) == (False, {"changes": [], "next_before_version": None})


async def test_catalog_and_study_pages(sessions: async_sessionmaker[AsyncSession]) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        # In short, every type on a line; in full, the types asked for.
        failed, brief = await call_tool(client, token, "get_catalog")
        assert not failed and len(json.dumps(brief)) < 25_000
        line = next(m for m in brief["modules"] if m["type"] == "osc")
        assert line["label"] == "Crystal" and "footprint" not in line
        failed, unknown = await call_tool(client, token, "get_catalog", {"types": ["nope"]})
        assert failed and 'No module type "nope"' in unknown
        every = [m["type"] for m in brief["modules"]]
        failed, catalog = await call_tool(client, token, "get_catalog", {"types": every})
        assert not failed
        osc = next(m for m in catalog["modules"] if m["type"] == "osc")
        assert (osc["label"], osc["kind"], osc["family"], osc["behavior"]) == (
            "Crystal",
            "oscillator",
            "sound",
            "active",
        )
        assert osc["label_it"] == "Cristallo"
        assert osc["jargon"]
        assert osc["outputs"] == [{"id": "out", "label": "Out", "signal": "audio"}]
        assert osc["inputs"] == [
            {"id": "pitch", "label": "Pitch", "signal": "control"},
            {"id": "shape_cv", "label": "Shape CV", "signal": "control"},
        ]
        clock = next(m for m in catalog["modules"] if m["type"] == "clock")
        assert [p["signal"] for p in clock["outputs"]] == ["gate"]
        assert set(brief["signals"]) == {"audio", "control", "gate", "connecting"}
        tune = next(p for p in osc["params"] if p["id"] == "tune")
        assert {"min", "max", "default", "unit", "label"} <= tune.keys()
        steps = next(m for m in catalog["modules"] if m["type"] == "sequencer")["params"]
        assert {p["unit"] for p in steps} == {"note", "steps", ""}
        scale = next(m for m in catalog["modules"] if m["type"] == "quantizer")["params"][0]
        assert scale["options"][:2] == ["chromatic", "major"]

        failed, study = await call_tool(client, token, "get_study_page", {"page": "osc"})
        assert not failed
        assert study.startswith("# Crystal\noscillator\n")
        failed, guide = await call_tool(client, token, "get_study_page", {"page": "segnali"})
        assert not failed and guide.startswith("# Signals\n")
        failed, index = await call_tool(client, token, "get_study_page", {"page": "index"})
        assert not failed
        assert "- `introduzione`: Introduction, " in index
        assert "- `osc`: Crystal, oscillator" in index
        assert index.index("`introduzione`") < index.index("`glossario`") < index.index("`osc`")
        for page in ("vco", "../osc", "guide/segnali", "order"):
            failed, unknown = await call_tool(client, token, "get_study_page", {"page": page})
            assert failed and f'Unknown page "{page}"' in unknown, page
            assert "segnali" in unknown and "osc" in unknown


async def test_study_pages_in_italian(sessions: async_sessionmaker[AsyncSession]) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])

        async def page(name: str, language: str) -> tuple[bool, Any]:
            args = {"page": name, "language": language}
            return await call_tool(client, token, "get_study_page", args)

        failed, study = await page("osc", "it")
        assert not failed and study.startswith("# Cristallo\noscillatore\n")
        failed, guide = await page("segnali", "it")
        assert not failed and guide.startswith("# I segnali\n")
        failed, index = await page("index", "it")
        assert not failed
        assert "- `introduzione`: Introduzione, " in index
        assert "- `osc`: Cristallo, oscillatore" in index
        failed, _ = await page("osc", "fr")
        assert failed


async def test_a_write_creates_the_live_patch_and_records_the_client(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions)
        failed, added = await call_tool(client, token, "add_module", {"module_type": "osc"})
        assert not failed, added
        assert (added["module_id"], added["version"]) == ("cristallo-1", 1)
        assert (added["label"], added["label_it"], added["kind"]) == (
            "Crystal",
            "Cristallo",
            "oscillator",
        )
        assert "empty patch" in added["detail"]
        failed, second = await call_tool(
            client, token, "add_module", {"module_type": "ladder", "near": "cristallo-1"}
        )
        assert not failed and second["module_id"] == "prisma-1"

        failed, live = await call_tool(client, token, "get_patch")
        assert live["version"] == 2
        positions = live["patch"]["layout"]["modules"]
        # Beside the oscillator, on its row, not on top of it.
        assert positions["prisma-1"]["y"] == positions["cristallo-1"]["y"]
        assert positions["prisma-1"]["x"] > positions["cristallo-1"]["x"] + 180
        assert any("Crystal (oscillator)" in line for line in live["summary"])

        rows = await history_rows(sessions, user)
        async with sessions() as session:
            oauth_client = await session.scalar(
                select(OAuthClient).where(OAuthClient.id == rows[0].oauth_client_id)
            )
        assert oauth_client is not None
        for row in rows:
            assert row.actor == "llm"
            assert row.oauth_client_id == oauth_client.id
            assert row.client == f"oauth:{oauth_client.client_id}"

        failed, history = await call_tool(client, token, "get_history", {"limit": 1})
        assert not failed
        [newest] = history["changes"]
        assert (newest["version"], newest["kind"], newest["by"]) == (2, "do", "Test client")
        assert newest["operations"] == ["add_module ladder as prisma-1"]
        assert newest["on_undo_stack"] is True
        assert history["next_before_version"] == 2
        failed, older = await call_tool(client, token, "get_history", {"before_version": 2})
        assert [c["version"] for c in older["changes"]] == [1]


async def test_operation_errors_name_the_operation_and_change_nothing(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        await call_tool(client, token, "add_module", {"module_type": "osc"})
        ops = [
            {"op": "set_param", "module": "cristallo-1", "param": "level", "value": 0.5},
            {
                "op": "connect",
                "from": {"module": "cristallo-1", "port": "nope"},
                "to": {"module": "cristallo-1", "port": "pitch"},
            },
        ]
        failed, text = await call_tool(client, token, "apply_operations", {"operations": ops})
        assert failed
        # The operation's own message, in English whatever language the page speaks.
        assert "Operation 2 of 2 (connect) failed" in text
        assert '"cristallo-1" has no output "nope"' in text
        assert "Nothing was applied" in text
        _, live = await call_tool(client, token, "get_patch")
        assert live["version"] == 1

        failed, text = await call_tool(
            client, token, "apply_operations", {"operations": ops[:1], "expected_version": 0}
        )
        assert failed and "at version 1, not 0" in text
        failed, done = await call_tool(
            client, token, "apply_operations", {"operations": ops[:1], "expected_version": 1}
        )
        assert not failed and done["version"] == 2


async def test_cable_colors_are_not_operations_any_more(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        await call_tool(client, token, "add_module", {"module_type": "osc"})
        await call_tool(client, token, "add_module", {"module_type": "vca"})
        ends = {
            "from": {"module": "cristallo-1", "port": "out"},
            "to": {"module": "valvola-1", "port": "in"},
        }
        for op in ({"op": "connect", **ends, "color": 2}, {"op": "set_cable_color", **ends}):
            failed, text = await call_tool(client, token, "apply_operations", {"operations": [op]})
            assert failed, text
        _, live = await call_tool(client, token, "get_patch")
        assert live["version"] == 2
        assert live["patch"]["cables"] == []
        # Connecting a different signal kind stays allowed: audio into a control input.
        cross = {"op": "connect", "from": ends["from"], "to": {"module": "valvola-1", "port": "cv"}}
        failed, done = await call_tool(client, token, "apply_operations", {"operations": [cross]})
        assert not failed, done
        _, live = await call_tool(client, token, "get_patch")
        assert live["patch"]["layout"] == {"modules": live["patch"]["layout"]["modules"]}


async def test_an_idempotency_key_applies_a_write_once(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions)
        once = key()
        failed, first = await call_tool(
            client, token, "add_module", {"module_type": "osc", "idempotency_key": once}
        )
        assert not failed and first["module_id"] == "cristallo-1"
        # The answer was lost: the client calls again with the same key.
        failed, again = await call_tool(
            client, token, "add_module", {"module_type": "osc", "idempotency_key": once}
        )
        assert not failed
        assert again["already_applied"] is True
        assert (again["version"], again["module_id"]) == (1, "cristallo-1")
        ops = [{"op": "set_param", "module": "cristallo-1", "param": "level", "value": 0.3}]
        args = {"operations": ops, "idempotency_key": key()}
        await call_tool(client, token, "apply_operations", args)
        failed, repeated = await call_tool(client, token, "apply_operations", args)
        assert repeated["already_applied"] is True and repeated["version"] == 2
        undo_key = key()
        await call_tool(client, token, "undo", {"idempotency_key": undo_key})
        failed, undone = await call_tool(client, token, "undo", {"idempotency_key": undo_key})
        assert undone["already_applied"] is True and undone["kind"] == "undo"
        assert [row.version for row in await history_rows(sessions, user)] == [1, 2, 3]

        # Another client choosing the same key is another write.
        other, _ = await access_token(app, sessions, user=user)
        failed, theirs = await call_tool(
            client, other, "add_module", {"module_type": "osc", "idempotency_key": once}
        )
        assert not failed and "already_applied" not in theirs


async def test_undo_and_redo_share_the_stack_and_can_be_strict(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        failed, text = await call_tool(client, token, "undo")
        assert failed and "no live patch" in text
        _, added = await call_tool(client, token, "add_module", {"module_type": "osc"})
        await call_tool(client, token, "add_module", {"module_type": "vca"})
        # Not the newest change any more: strict undo refuses instead of undoing the other one.
        failed, text = await call_tool(
            client, token, "undo", {"expected_version": added["version"]}
        )
        assert failed and "at version 2, not 1" in text
        failed, undone = await call_tool(client, token, "undo", {"expected_version": 2})
        assert not failed and undone["kind"] == "undo" and undone["can_redo"] is True
        assert undone["operations_applied"] == [{"op": "remove_module", "id": "valvola-1"}]
        failed, redone = await call_tool(client, token, "redo")
        assert not failed and redone["kind"] == "redo" and redone["can_redo"] is False
        failed, text = await call_tool(client, token, "redo")
        assert failed and "there is nothing to redo" in text


async def test_writes_reach_the_open_page_with_the_client_name(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions)
        async with page(client, user) as ws:
            failed, added = await call_tool(client, token, "add_module", {"module_type": "osc"})
            assert not failed
            change = await receive(ws)
            assert change["type"] == "change"
            assert (change["version"], change["kind"], change["actor"]) == (1, "do", "llm")
            assert change["client_name"] == "Test client"
            assert change["client"].startswith("oauth:")
            assert change["ops"][0]["op"] == "add_module"
            assert change["ops"][0]["id"] == added["module_id"]

            await call_tool(client, token, "undo")
            undo = await receive(ws)
            assert (undo["kind"], undo["client_name"]) == ("undo", "Test client")

            failed, played = await call_tool(
                client, token, "play_test_note", {"note": 64, "duration_ms": 300}
            )
            assert not failed and played["played"] is True and played["pages"] == 1
            note = await receive(ws)
            assert note == {
                "type": "test_note",
                "note": 64,
                "velocity": 0.8,
                "duration_ms": 300,
                "client_name": "Test client",
            }


async def test_a_write_on_an_empty_user_sends_the_page_a_snapshot(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions)
        await log_in(client, user.email)
        async with live_socket(client) as ws:
            assert (await receive(ws))["patch"] is None
            await call_tool(client, token, "add_module", {"module_type": "keyboard"})
            snapshot = await receive(ws)
            assert snapshot["type"] == "snapshot" and snapshot["version"] == 1
            assert [m["id"] for m in snapshot["patch"]["modules"]] == ["tastiera-1"]


async def test_a_test_note_without_an_open_page_says_so(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        failed, played = await call_tool(client, token, "play_test_note")
        assert not failed and played["played"] is False
        assert "No piezo page" in played["detail"]
        failed, text = await call_tool(client, token, "play_test_note", {"note": 200})
        assert failed and "note" in text
