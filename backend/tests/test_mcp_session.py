"""The MCP tools added around the live patch: notes on writes, get_session with the page's
presence, check_patch, arrange, and the library (list_patches, open_patch, save_patch), with an
open page socket receiving what they do. Real Postgres, real OAuth tokens.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.patch.models import SavedPatch
from tests.mcp_support import access_token, browser, call_tool, key, mcp_app
from tests.test_mcp_tools import history_rows, page, receive, sessions

__all__ = ["sessions"]  # fixture

CUTOFF = {"op": "set_param", "module": "prisma-1", "param": "cutoff", "value": 650}


async def test_a_note_is_stored_broadcast_and_in_the_history(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions)
        async with page(client, user) as ws:
            note = "Abbasso il taglio per un suono più scuro"
            failed, done = await call_tool(
                client, token, "apply_operations", {"operations": [CUTOFF], "note": note}
            )
            assert not failed, done
            change = await receive(ws)
            assert (change["note"], change["client_name"]) == (note, "Test client")
            assert change["document"]["dirty"] is True
            failed, _ = await call_tool(client, token, "undo", {"note": "Ci ho ripensato"})
            assert not failed
            assert (await receive(ws))["note"] == "Ci ho ripensato"
        failed, history = await call_tool(client, token, "get_history")
        assert [c["note"] for c in history["changes"]] == ["Ci ho ripensato", note]
        rows = await history_rows(sessions, user)
        assert rows[-2].note == note
        failed, error = await call_tool(
            client, token, "apply_operations", {"operations": [CUTOFF], "note": "x" * 161}
        )
        assert failed and "160" in error


async def test_get_session_reports_pages_audio_and_notes(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:read"])
        failed, alone = await call_tool(client, token, "get_session")
        assert not failed
        assert (alone["pages_open"], alone["audio_running"], alone["version"]) == (0, False, None)
        async with page(client, user) as ws:
            failed, quiet = await call_tool(client, token, "get_session")
            assert (quiet["pages_open"], quiet["audio_running"]) == (1, False)
            assert "audio is off" in quiet["detail"]
            await ws.send_json({"type": "presence", "audio": True, "notes": [67, 60]})
            # The presence has no answer: a reject of a bad message proves it was read.
            await ws.send_json({"type": "nonsense"})
            assert (await receive(ws))["type"] == "reject"
            failed, playing = await call_tool(client, token, "get_session")
            assert (playing["audio_running"], playing["held_notes"]) == (True, [60, 67])
            assert playing["document"] == {"id": None, "name": None, "dirty": False}
            assert playing["version"] == 0 and "detail" not in playing


async def test_check_patch_and_arrange(sessions: async_sessionmaker[AsyncSession]) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions)
        failed, nothing = await call_tool(client, token, "check_patch")
        assert not failed and nothing["findings"] == []
        failed, error = await call_tool(client, token, "arrange")
        assert failed and "nothing to arrange" in error
        async with page(client, user) as ws:
            failed, checked = await call_tool(client, token, "check_patch")
            assert not failed
            codes = {f["code"]: f for f in checked["findings"]}
            # The base patch: keyboard to oscillator to filter to output, nothing gates it.
            assert checked["ok"] is True
            assert "keyboard_without_page" not in codes
            for finding in checked["findings"]:
                assert set(finding) == {"severity", "code", "modules", "message", "fix"}

            arrange_key = key()
            failed, arranged = await call_tool(
                client, token, "arrange", {"idempotency_key": arrange_key, "note": "In ordine"}
            )
            assert not failed, arranged
            assert arranged["moved"] > 0
            change = await receive(ws)
            assert {op["op"] for op in change["ops"]} == {"move_module"}
            assert change["note"] == "In ordine"
            failed, again = await call_tool(client, token, "arrange")
            assert again == {
                "version": arranged["version"],
                "moved": 0,
                "detail": "Already arranged.",
            }
            failed, retried = await call_tool(
                client, token, "arrange", {"idempotency_key": arrange_key}
            )
            assert retried["already_applied"] is True

            failed, live = await call_tool(client, token, "get_patch")
            boxes = live["boxes"]
            assert set(boxes) == {m["id"] for m in live["patch"]["modules"]}
            assert boxes["cristallo-1"]["width"] == 256
        failed, catalog = await call_tool(client, token, "get_catalog", {"types": ["osc"]})
        osc = next(m for m in catalog["modules"] if m["type"] == "osc")
        assert osc["footprint"]["outputs"]["out"] == {"x": 217, "y": 169.5}


async def _patch_row(sessions: async_sessionmaker[AsyncSession], patch_id: str) -> SavedPatch:
    async with sessions() as session:
        row = await session.scalar(select(SavedPatch).where(SavedPatch.id == patch_id))
        assert row is not None
        return row


async def test_list_open_and_save(sessions: async_sessionmaker[AsyncSession]) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions)
        failed, empty = await call_tool(client, token, "list_patches")
        assert not failed and empty["patches"] == []
        assert empty["demos"][0]["id"] == "primo-giro"

        async with page(client, user) as ws:
            # Saving needs a name while untitled.
            failed, error = await call_tool(client, token, "save_patch")
            assert failed and "untitled" in error
            failed, saved = await call_tool(client, token, "save_patch", {"name": "Dal modello"})
            assert not failed, saved
            message = await receive(ws)
            assert message["type"] == "document"
            assert message["document"] == {
                "id": saved["patch_id"],
                "name": "Dal modello",
                "dirty": False,
            }
            row = await _patch_row(sessions, saved["patch_id"])
            assert (row.origin, row.parent_id) == ("llm", None)

            # Open a demo over unsaved changes: refused until discard_unsaved.
            await call_tool(client, token, "apply_operations", {"operations": [CUTOFF]})
            await receive(ws)
            failed, refused = await call_tool(
                client, token, "open_patch", {"demo_id": "basso-acido"}
            )
            assert not failed and refused["opened"] is False
            assert refused["document"]["dirty"] is True
            failed, opened = await call_tool(
                client,
                token,
                "open_patch",
                {"demo_id": "basso-acido", "discard_unsaved": True, "note": "Apro il basso"},
            )
            assert not failed and opened["opened"] is True
            change = await receive(ws)
            assert change["ops"][0]["op"] == "replace_patch"
            assert (change["note"], change["document"]["id"]) == ("Apro il basso", None)

            # Open the saved patch (clean now: a demo just opened), edit, save over it.
            failed, back = await call_tool(
                client, token, "open_patch", {"patch_id": saved["patch_id"]}
            )
            assert back["document"] == {
                "id": saved["patch_id"],
                "name": "Dal modello",
                "dirty": False,
            }
            await receive(ws)
            await call_tool(client, token, "apply_operations", {"operations": [CUTOFF]})
            await receive(ws)
            failed, overwritten = await call_tool(client, token, "save_patch")
            assert not failed and overwritten["patch_id"] == saved["patch_id"]
            assert (await receive(ws))["document"]["dirty"] is False
            row = await _patch_row(sessions, saved["patch_id"])
            prisma = next(m for m in row.graph["modules"] if m["id"] == "prisma-1")
            assert prisma["params"]["cutoff"] == 650

            failed, listed = await call_tool(client, token, "list_patches")
            (entry,) = listed["patches"]
            assert (entry["name"], entry["open"]) == ("Dal modello", True)

        for arguments, text in [
            ({}, "exactly one"),
            ({"patch_id": "nope"}, "not a patch id"),
            ({"demo_id": "nessuna"}, 'No demo "nessuna"'),
            ({"patch_id": "00000000-0000-0000-0000-000000000000"}, "No saved patch"),
        ]:
            failed, error = await call_tool(client, token, "open_patch", arguments)
            assert failed and text in error, (arguments, error)
        failed, error = await call_tool(client, token, "save_patch", {"name": "   "})
        assert failed and "cannot be empty" in error


async def test_library_reads_need_only_patch_read(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        for name in ("list_patches", "get_session", "check_patch"):
            failed, data = await call_tool(client, token, name)
            assert not failed, (name, data)
