"""The write tools of the MCP server (patch:write): operations, add_module, undo, redo, a note.

Every change goes through the patch service like the page's (app/mcp/live.py): one history row
with actor llm and the OAuth client, one undo step, broadcast to the user's open pages. Errors
carry the operation's own message (the same in TypeScript and Python) and what to do next.
"""

from typing import Annotated, Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.catalog import get_catalog
from app.live.protocol import play_note_message
from app.mcp.context import McpCall, current_call
from app.mcp.describe import free_position, module_names
from app.mcp.live import Outcome, commit, earlier_change, kind_of, live_state
from app.mcp.live import request_id as request_id_of
from app.mcp.read_tools import as_text
from app.oauth import scopes
from app.patch.models import MAX_NOTE, PatchChange
from app.patch.operation_models import OPERATIONS, AddModule, Operation
from app.patch.operations import OperationError, free_module_id
from app.patch.schema import SUB_PREFIX, Patch, empty_patch, inside_as_patch, patch_catalog
from app.patch.service import (
    AlreadyApplied,
    Committed,
    LivePatchNotFound,
    VersionConflict,
    apply_change,
    find_live_patch,
    redo_change,
    undo_change,
)

IdempotencyKey = Annotated[
    str | None,
    Field(
        min_length=1,
        max_length=64,
        description="A key you choose for this write, new for each one. If the answer is lost "
        "and you call again with the same key, the write is not applied twice.",
    ),
]
ExpectedVersion = Annotated[
    int | None,
    Field(
        ge=0,
        description="Refuse instead of applying if the live patch is no longer at this "
        "version (strict mode). Leave it out to apply on the current patch.",
    ),
]

Note = Annotated[
    str | None,
    Field(
        min_length=1,
        max_length=MAX_NOTE,
        description="Why you make this change, in one short sentence in the user's language: "
        "the page shows it next to your client's name, and get_history keeps it.",
    ),
]

TEST_NOTE_DEFAULT = 60


def result(outcome: Outcome, **extra: Any) -> str:
    """The JSON text a write tool returns: version, stacks, document."""
    data: dict[str, Any] = {
        "version": outcome.version,
        "kind": outcome.kind,
        "can_undo": outcome.history.can_undo,
        "can_redo": outcome.history.can_redo,
        "document": outcome.document.to_json(),
        **extra,
    }
    if outcome.created:
        data["detail"] = "The user had no live patch: it was created from an empty patch."
    return as_text(data)


def already(change: PatchChange, **extra: Any) -> str:
    """The answer to a write retried with a key already applied."""
    return as_text(
        {
            "version": change.version,
            "kind": kind_of(change),
            "already_applied": True,
            "detail": "A write with this idempotency key was already applied: nothing changed.",
            **extra,
        }
    )


def _operation_error(error: OperationError, ops: list[Operation]) -> ToolError:
    if error.index is None or len(ops) == 0:
        return ToolError(f"{error}. Nothing was applied.")
    op = ops[error.index]
    return ToolError(
        f"Operation {error.index + 1} of {len(ops)} ({op.op}) failed: {error}. Nothing was "
        "applied. Check ids and ports with get_patch and get_catalog, then send the fixed list."
    )


def conflict(error: VersionConflict) -> ToolError:
    """The error of a write refused by expected_version."""
    return ToolError(
        f"The live patch is at version {error.actual}, not {error.expected}: someone changed "
        "it meanwhile. Read it again with get_patch and decide whether your change still fits."
    )


async def write(
    call: McpCall,
    ops: list[Operation],
    key: str | None,
    expected_version: int | None,
    note: str | None,
) -> Outcome:
    """Applies operations for an MCP client, as one change; ToolError with what to do."""

    async def change(session: AsyncSession) -> Committed:
        return await apply_change(
            session,
            call.access.user_id,
            ops,
            call.author,
            get_catalog(),
            request_id=None if key is None else request_id_of(call, key),
            expected_version=expected_version,
            note=note,
        )

    try:
        return await commit(call, change, create=expected_version is None)
    except OperationError as error:
        raise _operation_error(error, ops) from error
    except VersionConflict as error:
        raise conflict(error) from error
    except LivePatchNotFound as error:
        raise ToolError(
            "The user has no live patch yet, so no version can match expected_version: "
            "leave it out to start from an empty patch."
        ) from error


async def apply_operations_tool(
    operations: Annotated[
        list[Operation],
        Field(min_length=1, max_length=200, description="Applied in order, all or nothing."),
    ],
    idempotency_key: IdempotencyKey = None,
    expected_version: ExpectedVersion = None,
    note: Note = None,
) -> str:
    """Changes the live patch with the same operations the page uses: add_module,
    remove_module, move_module, connect, disconnect, set_amount, set_param, set_frame,
    remove_frame, replace_patch. A
    connect into a parameter needs its amount (-1 to 1); set_amount changes it. The list
    applies in order as one step, all or nothing, and is one undo step. The user sees and
    hears it at once. Module ids are `<label_it>-<n>` in lowercase ASCII (cristallo-2); a
    new module needs a free id and a canvas position. add_module fills in every parameter you
    leave out with its default."""
    call = current_call(scopes.WRITE)
    if idempotency_key is not None and (earlier := await earlier_change(call, idempotency_key)):
        return already(earlier)
    try:
        outcome = await write(call, operations, idempotency_key, expected_version, note)
    except AlreadyApplied:
        earlier = await earlier_change(call, idempotency_key or "")
        assert earlier is not None
        return already(earlier)
    return result(outcome)


async def add_module_tool(
    module_type: Annotated[str, Field(description="A module type id from get_catalog.")],
    params: Annotated[
        dict[str, float] | None,
        Field(description="Parameter values to set; the others take their default."),
    ] = None,
    near: Annotated[
        str | None,
        Field(description="The id of a module to place it beside, usually the one it connects to."),
    ] = None,
    definition: Annotated[
        str | None,
        Field(
            description="Add it inside this sub-patch definition instead of the patch: an "
            "inner module, or an inlet or an outlet (types inlet and outlet), the jacks of "
            "its instances."
        ),
    ] = None,
    idempotency_key: IdempotencyKey = None,
    expected_version: ExpectedVersion = None,
    note: Note = None,
) -> str:
    """Adds one module, picking its id (the next free `<label_it>-<n>`) and a free spot on the
    canvas: beside `near`, or to the right of the patch. Returns the new id, to use in connect
    and set_param with apply_operations. Same step, history and undo as apply_operations. A
    sub-patch instance is a module of type sub:<definition id>; with `definition` the module
    goes inside that definition."""
    call = current_call(scopes.WRITE)
    if idempotency_key is not None and (earlier := await earlier_change(call, idempotency_key)):
        return already(earlier, module_id=_added_id(earlier))
    catalog = get_catalog()
    async with call.sessions() as session:
        live = await find_live_patch(session, call.access.user_id)
    patch = Patch.model_validate(live.patch) if live else empty_patch()
    target = patch
    if definition is not None:
        found = (patch.definitions or {}).get(definition)
        if found is None:
            raise ToolError(f'There is no definition "{definition}": see get_patch.')
        target = inside_as_patch(found.patch)
    scope = patch_catalog(catalog, target)
    spec = scope.module(module_type)
    if spec is None or (definition is not None and module_type.startswith(SUB_PREFIX)):
        known = ", ".join(
            s.type for s in scope.modules if not (definition and s.type.startswith(SUB_PREFIX))
        )
        raise ToolError(f'Unknown module type "{module_type}" here. The types are: {known}.')
    if near is not None and all(m.id != near for m in target.modules):
        raise ToolError(f'There is no module "{near}" to place it near: see get_patch.')
    op = AddModule(
        id=free_module_id(target, catalog, module_type),
        type=module_type,
        position=free_position(target, catalog, module_type, near),
        params=params,
        definition=definition,
    )
    try:
        outcome = await write(call, [op], idempotency_key, expected_version, note)
    except AlreadyApplied:
        earlier = await earlier_change(call, idempotency_key or "")
        assert earlier is not None
        return already(earlier, module_id=_added_id(earlier))
    return result(outcome, module_id=op.id, **module_names(spec))


def _added_id(change: PatchChange) -> str | None:
    ops = OPERATIONS.validate_python(change.ops)
    return next((op.id for op in ops if isinstance(op, AddModule)), None)


async def _step(kind: str, key: str | None, expected_version: int | None, note: str | None) -> str:
    call = current_call(scopes.WRITE)
    if key is not None and (earlier := await earlier_change(call, key)):
        return already(earlier)
    step = undo_change if kind == "undo" else redo_change

    async def change(session: AsyncSession) -> Committed:
        return await step(
            session,
            call.access.user_id,
            call.author,
            get_catalog(),
            request_id=None if key is None else request_id_of(call, key),
            expected_version=expected_version,
            note=note,
        )

    try:
        outcome = await commit(call, change)
    except LivePatchNotFound as error:
        raise ToolError(f"The user has no live patch yet: nothing to {kind}.") from error
    except VersionConflict as error:
        raise conflict(error) from error
    except OperationError as error:
        raise ToolError(f"{error}.") from error
    except AlreadyApplied:
        earlier = await earlier_change(call, key or "")
        assert earlier is not None
        return already(earlier)
    return result(outcome, operations_applied=outcome.ops)


async def undo_tool(
    idempotency_key: IdempotencyKey = None,
    expected_version: ExpectedVersion = None,
    note: Note = None,
) -> str:
    """Undoes the newest change of the live patch, whoever made it: the stack is shared with
    the user. To undo your own last change and nothing else, pass the version your change
    returned as expected_version: if the user changed something after it, the undo is refused
    and you can look at get_history."""
    return await _step("undo", idempotency_key, expected_version, note)


async def redo_tool(
    idempotency_key: IdempotencyKey = None,
    expected_version: ExpectedVersion = None,
    note: Note = None,
) -> str:
    """Redoes the newest undone change. Any new change clears what can be redone."""
    return await _step("redo", idempotency_key, expected_version, note)


async def play_test_note_tool(
    note: Annotated[
        int, Field(ge=0, le=127, description="MIDI note number: 60 is middle C, 69 is A 440.")
    ] = TEST_NOTE_DEFAULT,
    velocity: Annotated[float, Field(ge=0, le=1, description="How hard, from 0 to 1.")] = 0.8,
    duration_ms: Annotated[int, Field(ge=50, le=4000, description="How long it is held.")] = 600,
) -> str:
    """Asks the user's open piezo pages to play a short note on the patch's keyboard modules
    (Keyboard), as if the user pressed a key: the way to make a patch without a clock sound.
    The audio plays in the user's browser: ask the user what they hear. To measure the sound
    yourself, use render_patch. Nothing is written to the patch or its history."""
    call = current_call(scopes.WRITE)
    pages = call.hub.connections(call.access.user_id)
    if not pages:
        return as_text(
            {
                "played": False,
                "detail": "No piezo page of the user is open, so nothing played. Ask the user "
                "to open piezo and switch the audio on.",
            }
        )
    message = play_note_message(note, velocity, duration_ms, call.access.client_name)
    for page in pages:
        page.send(message)
    detail = (
        f"Sent to {len(pages)} open page(s). A page plays it only while its audio is on; "
        "ask the user what they heard."
    )
    state = await live_state(call)
    modules = Patch.model_validate(state[0].patch).modules if state else []
    if not any(m.type == "keyboard" for m in modules):
        detail += " The patch has no keyboard module, so the note reaches nothing: add one."
    return as_text({"played": True, "pages": len(pages), "detail": detail})
