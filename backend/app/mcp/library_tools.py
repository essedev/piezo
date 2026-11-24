"""The MCP tools on the user's library: list saved patches and demos, open one, save.

Opening goes through the same document service as the page (app/library/documents.py): one
replace_patch change, undoable, under the hub lock, broadcast to the pages. Opening over unsaved
changes is refused until the client says to discard them, after asking the user: the work is
still in the history, but the user decides. Saving is not a change of the patch: the pages get
a `document` message.
"""

import uuid
from typing import Annotated, Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.catalog import get_catalog
from app.library.demos import DemoNotFound, get_demos
from app.library.documents import (
    NoDocument,
    Source,
    UnsavedChanges,
    replace_live,
    save_as,
    save_document,
)
from app.library.given import given_patch
from app.library.names import InvalidName, checked_name
from app.library.service import (
    MAX_PATCHES_PER_USER,
    InvalidPatch,
    LibraryFull,
    PatchNotFound,
    create_patch,
    list_patches,
)
from app.live.protocol import document_message
from app.mcp.context import McpCall, current_call
from app.mcp.live import commit, earlier_change
from app.mcp.live import request_id as request_id_of
from app.mcp.read_tools import as_text
from app.mcp.write_tools import IdempotencyKey, Note, already, result
from app.moments.service import MomentNotFound
from app.oauth import scopes
from app.patch.document import document_state
from app.patch.service import AlreadyApplied, Committed, find_live_patch


async def list_patches_tool() -> str:
    """The user's saved patches ("Le mie patch"), last saved first, with their id, name, when
    they were saved and which one is open in the live patch; and the demos, with id, title and
    description. Open either with open_patch."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        rows = await list_patches(session, call.access.user_id)
        document = await document_state(
            session, await find_live_patch(session, call.access.user_id)
        )
    return as_text(
        {
            "patches": [
                {
                    "id": str(row.id),
                    "name": row.name,
                    "updated_at": row.updated_at.isoformat(),
                    "open": row.id == document.id,
                    "modules": row.module_types,
                }
                for row in rows
            ],
            "demos": [
                {"id": d.id, "title": d.title, "description": d.description} for d in get_demos()
            ],
            "document": document.to_json(),
        }
    )


async def open_patch_tool(
    patch_id: Annotated[
        str | None, Field(description="The id of a saved patch, from list_patches.")
    ] = None,
    demo_id: Annotated[
        str | None, Field(max_length=64, description="The id of a demo, from list_patches.")
    ] = None,
    moment_id: Annotated[
        uuid.UUID | None, Field(description="The id of a saved moment, from list_moments.")
    ] = None,
    discard_unsaved: Annotated[
        bool,
        Field(
            description="Set it only after the user agreed to drop the unsaved changes of the "
            "live patch (they stay in the history, and undo brings them back)."
        ),
    ] = False,
    idempotency_key: IdempotencyKey = None,
    note: Note = None,
) -> str:
    """Opens a saved patch, a demo or the patch of a moment in the live patch, replacing what
    the user has open: one change, undoable. A saved patch becomes the document that save_patch
    overwrites; a demo or a moment opens untitled, named after its title. If the live patch has
    unsaved changes, nothing happens and the result says so: ask the user, then call again with
    discard_unsaved, or save first."""
    call = current_call(scopes.WRITE)
    if sum(source is not None for source in (patch_id, demo_id, moment_id)) != 1:
        raise ToolError(
            "Pass exactly one of patch_id, demo_id (see list_patches) and moment_id "
            "(see list_moments)."
        )
    try:
        source = Source(
            patch_id=None if patch_id is None else uuid.UUID(patch_id),
            demo_id=demo_id,
            moment_id=moment_id,
        )
    except ValueError:
        raise ToolError(f'"{patch_id}" is not a patch id: see list_patches.') from None
    if idempotency_key is not None and (earlier := await earlier_change(call, idempotency_key)):
        return already(earlier)

    async def change(session: AsyncSession) -> Committed:
        return await replace_live(
            session,
            call.access.user_id,
            source,
            call.author,
            get_catalog(),
            discard_unsaved=discard_unsaved,
            request_id=None if idempotency_key is None else request_id_of(call, idempotency_key),
            note=note,
        )

    try:
        outcome = await commit(call, change, create=True)
    except UnsavedChanges as error:
        return as_text(
            {
                "opened": False,
                "document": error.document.to_json(),
                "detail": "The live patch has unsaved changes: nothing was opened. Ask the user "
                "whether to save them first (save_patch) or drop them; then call again, with "
                "discard_unsaved: true if they agree to drop them.",
            }
        )
    except PatchNotFound:
        raise ToolError(f"No saved patch {patch_id}: see list_patches.") from None
    except DemoNotFound:
        raise ToolError(f'No demo "{demo_id}": see list_patches.') from None
    except MomentNotFound:
        raise ToolError(f"No moment {moment_id}: see list_moments.") from None
    except AlreadyApplied:
        earlier = await earlier_change(call, idempotency_key or "")
        assert earlier is not None
        return already(earlier)
    return result(outcome, opened=True)


async def save_patch_tool(
    name: Annotated[
        str | None,
        Field(
            max_length=480,
            description="Save as a new patch with this name, child of the open one. Leave it "
            "out to overwrite the open document.",
        ),
    ] = None,
    patch: Annotated[
        dict[str, Any] | None,
        Field(
            description="A patch as JSON to save as a new patch named `name`, instead of the "
            "live patch, which stays as it is: modules and cables as in get_patch, parameters "
            "left out take their default, the layout may be left out."
        ),
    ] = None,
) -> str:
    """Saves a patch in the user's library. Without `patch`, the live patch: over the open
    document, or as a new saved patch with `name` (which then becomes the open document); an
    untitled patch needs a name. With `patch` and `name`, that patch as a new saved patch,
    without opening it. Save only when the user asks, or agrees: the library is theirs."""
    call = current_call(scopes.WRITE)
    catalog = get_catalog()
    user_id = call.access.user_id
    if patch is not None:
        return await _save_given(call, user_id, name, patch)
    async with call.hub.lock(user_id):
        async with call.sessions() as session, session.begin():
            try:
                if name is None:
                    row = await save_document(session, user_id, catalog)
                else:
                    row = await save_as(session, user_id, checked_name(name), catalog, "llm")
            except NoDocument:
                raise ToolError(
                    "The live patch is untitled: pass a name to save it as a new patch."
                ) from None
            except InvalidName as error:
                raise ToolError(f"Invalid name: {error}.") from None
            except LibraryFull:
                raise ToolError(
                    f"The library is full ({MAX_PATCHES_PER_USER} patches): ask the user to "
                    "delete some."
                ) from None
            live = await find_live_patch(session, user_id)
            assert live is not None
            document = await document_state(session, live)
            version = live.version
        call.hub.broadcast(user_id, document_message(version, document))
    data: dict[str, Any] = {"saved": True, "patch_id": str(row.id), "name": row.name}
    return as_text({**data, "version": version, "document": document.to_json()})


async def _save_given(
    call: McpCall, user_id: uuid.UUID, name: str | None, graph: dict[str, Any]
) -> str:
    if name is None:
        raise ToolError("A patch passed as JSON is saved as a new patch: pass its name too.")
    catalog = get_catalog()
    try:
        cleaned = checked_name(name)
        patch = given_patch(graph, catalog)
    except InvalidName as error:
        raise ToolError(f"Invalid name: {error}.") from None
    except InvalidPatch as error:
        raise ToolError(f"{error}. Check types and ports with get_catalog.") from None
    async with call.sessions() as session, session.begin():
        try:
            row = await create_patch(
                session,
                user_id,
                name=cleaned,
                graph=patch.to_json(),
                catalog=catalog,
                origin="llm",
            )
        except LibraryFull:
            raise ToolError(
                f"The library is full ({MAX_PATCHES_PER_USER} patches): ask the user to "
                "delete some."
            ) from None
    return as_text(
        {
            "saved": True,
            "patch_id": str(row.id),
            "name": row.name,
            "detail": "Saved as a new patch; the live patch was not touched.",
        }
    )
