"""The MCP tools about the session around the patch: who is there and what they hear
(get_session), what is wrong with the patch without hearing it (check_patch), and a tidy
layout (arrange).

Presence is what the open pages report over the live socket (app/live/hub.py), held in memory
by this process; the checks and the layout are pure functions in app/patch.
"""

from typing import Any

from mcp.server.mcpserver.exceptions import ToolError

from app.engine.catalog import get_catalog
from app.mcp.context import current_call
from app.mcp.live import earlier_change
from app.mcp.read_tools import NO_LIVE_PATCH, as_text
from app.mcp.write_tools import IdempotencyKey, Note, already, result, write
from app.oauth import scopes
from app.patch.arrange import arrange_operations
from app.patch.check import check_patch
from app.patch.document import document_state
from app.patch.history import history_of
from app.patch.operation_models import Operation
from app.patch.schema import Patch
from app.patch.service import AlreadyApplied, find_live_patch


async def get_session_tool() -> str:
    """What is happening around the live patch right now: how many piezo pages of the user
    are open, whether the audio runs on any of them, which notes the user is holding (MIDI
    numbers), the document (the saved patch's name or untitled, and whether there are unsaved
    changes) and the patch version. Use it before play_test_note, and to know whether the user
    can hear your changes."""
    call = current_call(scopes.READ)
    pages = call.hub.connections(call.access.user_id)
    async with call.sessions() as session:
        live = await find_live_patch(session, call.access.user_id)
        document = await document_state(session, live)
        history = await history_of(session, live) if live is not None else None
    data: dict[str, Any] = {
        "pages_open": len(pages),
        "audio_running": any(p.audio for p in pages),
        "held_notes": sorted({n for p in pages for n in p.notes}),
        "document": document.to_json(),
        "version": live.version if live is not None else None,
        "can_undo": history.can_undo if history else False,
        "can_redo": history.can_redo if history else False,
    }
    if not pages:
        data["detail"] = "No piezo page is open: nobody hears the patch now."
    elif not data["audio_running"]:
        data["detail"] = "The page is open but its audio is off: ask the user to switch it on."
    return as_text(data)


async def check_patch_tool() -> str:
    """Checks the live patch without rendering it: no output, nothing connected to the
    output, no sound source reaching it, modules with no cables or off the path to the
    output, levels at zero on the way, an amplifier closed by an empty control input, a
    sequencer with every step off, cables between different signal kinds (allowed, worth a
    look), a keyboard nobody can play. Each finding has a severity (error: nothing will be
    heard; warning; info), the modules, what is wrong and a suggested fix. Instant: run it
    after your changes, then render_patch to measure what the patch actually sounds like."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        live = await find_live_patch(session, call.access.user_id)
    if live is None:
        return as_text({"findings": [], "guidance": NO_LIVE_PATCH})
    pages = len(call.hub.connections(call.access.user_id))
    findings = check_patch(Patch.model_validate(live.patch), get_catalog(), pages_open=pages)
    errors = sum(1 for f in findings if f.severity == "error")
    return as_text(
        {
            "version": live.version,
            "ok": errors == 0,
            "findings": [f.to_json() for f in findings],
        }
    )


async def arrange_tool(idempotency_key: IdempotencyKey = None, note: Note = None) -> str:
    """Lays the modules out by signal flow, as the page's "Arrange modules" does: columns left
    to right (sources and time, then sound, timbre, dynamics, the output last), modules in a
    column stacked without overlaps. Only positions change, never the sound; one undo step. Use
    it after adding several modules, or when the user asks for order."""
    call = current_call(scopes.WRITE)
    if idempotency_key is not None and (earlier := await earlier_change(call, idempotency_key)):
        return already(earlier)
    async with call.sessions() as session:
        live = await find_live_patch(session, call.access.user_id)
    if live is None:
        raise ToolError("The user has no live patch yet: there is nothing to arrange.")
    moves: list[Operation] = [*arrange_operations(Patch.model_validate(live.patch), get_catalog())]
    if not moves:
        return as_text({"version": live.version, "moved": 0, "detail": "Already arranged."})
    try:
        # Strict on the version read: the layout was computed on it.
        outcome = await write(call, moves, idempotency_key, live.version, note)
    except AlreadyApplied:
        earlier = await earlier_change(call, idempotency_key or "")
        assert earlier is not None
        return already(earlier)
    return result(outcome, moved=len(moves))
