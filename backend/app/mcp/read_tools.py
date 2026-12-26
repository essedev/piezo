"""The read tools of the MCP server (patch:read): catalog, live patch, Studio pages, history.

Each tool returns JSON text written for a model; failures raise ToolError with what is wrong
and what to do. Descriptions are the model's documentation, so they say when to use the tool.
"""

import json
import uuid
from typing import Annotated, Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field
from sqlalchemy import select

from app.engine.catalog import get_catalog
from app.library.service import PatchNotFound, get_patch
from app.mcp.context import UNNAMED_CLIENT, McpCall, current_call
from app.mcp.describe import (
    catalog_entry,
    catalog_line,
    footprint_note,
    module_boxes,
    operation_summary,
    patch_summary,
)
from app.mcp.live import kind_of
from app.mcp.study import Language, guide_ids, study_page
from app.oauth import scopes
from app.oauth.clients import metadata_of
from app.oauth.models import OAuthClient
from app.patch.document import document_state
from app.patch.history import history_of
from app.patch.models import LivePatch, PatchChange
from app.patch.operation_models import OPERATIONS
from app.patch.schema import SUB_PREFIX, Patch, inside_as_patch, patch_catalog
from app.patch.service import find_live_patch

NO_LIVE_PATCH = (
    "The user has no live patch yet: the first page they open creates one from a template. "
    "You can also start now: apply_operations or add_module creates it from an empty patch."
)
FAMILIES = {
    "sound": "makes the raw sound",
    "timbre": "shapes its color",
    "dynamics": "shapes its loudness over time",
    "space": "puts it in a place: echoes and reverb",
    "time": "keeps time and triggers events",
    "chance": "brings randomness",
    "modulation": "moves, scales and shifts control signals",
    "io": "connects the patch to the outside: the user's playing, the speakers",
}
BEHAVIORS = {
    "active": "produces something by itself",
    "passive": "acts on what it receives",
    "live": "played by the user",
}
SIGNALS = {
    "audio": "sound, to hear or to shape: oscillators, filters, amplifiers, the output",
    "control": "a value that moves slowly or holds: pitch (1 unit per octave, 0 is middle C), "
    "envelopes, random values, velocity",
    "gate": "on (1) or off (0): a gate open while a note is held, triggers, clock ticks",
    "connecting": "Every port declares its signal, inputs the one they expect. Any output may "
    "feed any input, as on a modular: an audio output into a control input modulates at "
    "audio rate. The page colors each cable by the signal of its output.",
}


def as_text(data: Any) -> str:
    """The JSON text of a tool result."""
    return json.dumps(data, ensure_ascii=False)


async def get_catalog_tool(
    types: Annotated[
        list[str] | None,
        Field(
            description="Only these module types, in full: also the jargon, the behavior, the "
            "labels and steps of ports and parameters, and the footprint, the module's size on "
            "the canvas and where its jacks are."
        ),
    ] = None,
) -> str:
    """Every module type piezo has, in short: character name (label) and technical kind, the name
    the page shows when the user has it in Italian (label_it), family, input and output ports with
    the signal each carries or expects (audio, control, gate), and each parameter with its range
    and default. Use the `type`, port and parameter ids in operations and patches, and the label
    and kind when you talk to the user. The catalog does not change while you work: read it once,
    and `types` for the details of a few. To make music with ready voices you do not need it."""
    current_call(scopes.READ)
    catalog = get_catalog()
    if types is None:
        return as_text(
            {
                "modules": [catalog_line(spec) for spec in catalog.modules],
                "families": FAMILIES,
                "signals": SIGNALS,
            }
        )
    specs = []
    for module_type in types:
        spec = catalog.module(module_type)
        if spec is None:
            raise ToolError(f'No module type "{module_type}": call get_catalog without types.')
        specs.append(catalog_entry(spec))
    return as_text({"modules": specs, "behaviors": BEHAVIORS, "footprint": footprint_note()})


async def get_patch_tool(
    definition: Annotated[
        str | None,
        Field(
            description="Read the inside of this sub-patch definition instead: its modules, "
            "cables, boxes, summary and the jacks its instances show."
        ),
    ] = None,
    patch_id: Annotated[
        uuid.UUID | None,
        Field(
            description="Read this saved patch (list_patches) instead of the live one, without "
            "opening it."
        ),
    ] = None,
) -> str:
    """The user's live patch as it is now: its version, the document it edits (the saved
    patch's name, or untitled, and whether there are unsaved changes), the whole patch JSON
    (modules with every parameter, cables, layout, sub-patch definitions), each module's box on
    the canvas and a short readable summary. Read it before changing things, and again when an
    operation fails: the user may have changed it meanwhile. With `definition`, the inside of
    a sub-patch, to change it with operations that carry the same `definition`. With
    `patch_id`, a saved patch: the user's page stays as it is."""
    call = current_call(scopes.READ)
    if patch_id is not None:
        if definition is not None:
            raise ToolError("Pass definition or patch_id, not both.")
        return await _saved_patch(call, patch_id)
    async with call.sessions() as session:
        live = await find_live_patch(session, call.access.user_id)
        if live is None:
            return as_text({"version": None, "patch": None, "guidance": NO_LIVE_PATCH})
        history = await history_of(session, live)
        document = await document_state(session, live)
    patch = Patch.model_validate(live.patch)
    catalog = get_catalog()
    if definition is not None:
        found = (patch.definitions or {}).get(definition)
        if found is None:
            known = ", ".join(patch.definitions or {}) or "none"
            raise ToolError(f'No definition "{definition}". The definitions are: {known}.')
        inside = inside_as_patch(found.patch)
        face = patch_catalog(catalog, patch).module(f"{SUB_PREFIX}{definition}")
        return as_text(
            {
                "version": live.version,
                "definition": definition,
                "name": found.name,
                "source_patch_id": found.source_patch_id,
                "inputs": [p.model_dump() for p in face.inputs] if face else [],
                "outputs": [p.model_dump() for p in face.outputs] if face else [],
                "instances": [m.id for m in patch.modules if m.type == f"{SUB_PREFIX}{definition}"],
                "summary": patch_summary(inside, catalog),
                "patch": found.patch.model_dump(mode="json", by_alias=True, exclude_none=True),
                "boxes": module_boxes(inside, catalog),
            }
        )
    return as_text(
        {
            "version": live.version,
            "document": document.to_json(),
            "can_undo": history.can_undo,
            "can_redo": history.can_redo,
            "summary": patch_summary(patch, catalog),
            "patch": live.patch,
            "boxes": module_boxes(patch, catalog),
        }
    )


async def _saved_patch(call: McpCall, patch_id: uuid.UUID) -> str:
    async with call.sessions() as session:
        try:
            row = await get_patch(session, call.access.user_id, patch_id)
        except PatchNotFound:
            raise ToolError(f"No saved patch {patch_id}: see list_patches.") from None
        name, graph = row.name, row.graph
    patch = Patch.model_validate(graph)
    return as_text(
        {
            "patch_id": str(patch_id),
            "name": name,
            "summary": patch_summary(patch, get_catalog()),
            "patch": patch.to_json(),
        }
    )


async def get_study_page_tool(
    page: Annotated[
        str,
        Field(
            description="A module type id from get_catalog (osc, ladder...), a guide page id "
            "(introduzione, segnali...), or index for the list of every page."
        ),
    ],
    language: Annotated[
        Language,
        Field(description="The language of the page: en (default) or it. Ids do not change."),
    ] = "en",
) -> str:
    """A page of Studio in Markdown, the same the user reads in the page, in English or, with
    `language` it, in Italian: read it in the language you talk to the user in. A module type's
    page says what the module is, how it works, every control and port, things to try;
    the guide pages explain piezo in general (signals, families, playing, documents, working
    with you, a glossary). `index` lists every page with its id. Read a module's page before
    using a module you do not know, and quote or link the pages when you explain to the user.
    Links inside a page, like [Signals](segnali), point to other page ids."""
    current_call(scopes.READ)
    catalog = get_catalog()
    source = study_page(page, catalog, language)
    if source is None:
        known = ", ".join([*guide_ids(), *(spec.type for spec in catalog.modules)])
        raise ToolError(f'Unknown page "{page}". The pages are: index, {known}.')
    return source


async def get_history_tool(
    limit: Annotated[int, Field(ge=1, le=100, description="How many changes, newest first.")] = 20,
    before_version: Annotated[
        int | None,
        Field(ge=1, description="Only changes older than this version: next_before_version."),
    ] = None,
) -> str:
    """The recent changes of the live patch, newest first: version, whether it was a change,
    an undo or a redo, who made it (the user in the page, or an MCP client by name), when, its
    operations and the note its client gave. `on_undo_stack` marks the changes undo can still
    reach, newest first. Page back with `before_version`."""
    call = current_call(scopes.READ)
    query = (
        select(PatchChange, OAuthClient)
        .join(LivePatch, LivePatch.id == PatchChange.live_patch_id)
        .outerjoin(OAuthClient, OAuthClient.id == PatchChange.oauth_client_id)
        .where(
            LivePatch.user_id == call.access.user_id,
            LivePatch.deleted_at.is_(None),
            PatchChange.deleted_at.is_(None),
        )
        .order_by(PatchChange.version.desc())
        .limit(limit + 1)
    )
    if before_version is not None:
        query = query.where(PatchChange.version < before_version)
    async with call.sessions() as session:
        rows = (await session.execute(query)).all()
    changes = [_history_entry(change, client) for change, client in rows[:limit]]
    more = len(rows) > limit
    return as_text(
        {
            "changes": changes,
            "next_before_version": changes[-1]["version"] if more else None,
        }
    )


def _history_entry(change: PatchChange, client: OAuthClient | None) -> dict[str, Any]:
    if client is not None:
        by = metadata_of(client)["client_name"] or UNNAMED_CLIENT
    else:
        by = "the user, in the page"
    return {
        "version": change.version,
        "kind": kind_of(change),
        "actor": change.actor,
        "by": by,
        "at": change.created_at.isoformat(),
        "on_undo_stack": change.stack == "undo",
        "operations": [operation_summary(op) for op in OPERATIONS.validate_python(change.ops)],
        "note": change.note,
    }
