"""The live patch as a document: open a saved patch or a demo, start a new one, save, save as.

The model is in app/patch/document.py and docs/ARCHITECTURE.md: opening and starting replace
the live patch with one replace_patch change (undoable, in the history) and set its document in
the same transaction; saving overwrites the document's graph, saving as creates a new saved
patch whose parent is the document. Opening over unsaved changes is refused unless the caller
says to discard them: the page asks the user first, an MCP client says so explicitly.

Every function runs in the caller's transaction and expects the caller to hold the user's hub
lock, and to broadcast the change or the document once committed (app/library/live_api.py,
app/mcp/library_tools.py).
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.locale import Text, read
from app.engine.catalog import Catalog
from app.library.demos import demo_patch, find_demo
from app.library.service import Origin, PatchNotFound, create_patch, get_patch
from app.moments.service import get_moment, moment_title
from app.patch.document import (
    DocumentState,
    detach_document,
    document_state,
    is_dirty,
    open_document,
)
from app.patch.models import LivePatch, SavedPatch
from app.patch.operation_models import ReplacePatch
from app.patch.schema import Patch, empty_patch
from app.patch.service import (
    Author,
    Committed,
    Opens,
    apply_change,
    create_live_patch,
    find_live_patch,
    lock_live_patch,
)

COPY_SUFFIX = Text(" (copy)", " (copia)")


class UnsavedChanges(Exception):
    """The live patch has unsaved changes and the caller did not say to discard them."""

    def __init__(self, document: DocumentState) -> None:
        super().__init__("the live patch has unsaved changes")
        self.document = document


class NoDocument(Exception):
    """Save needs a document: the live patch is untitled."""


@dataclass(frozen=True)
class Source:
    """What to put in the live patch: a saved patch, a demo, the patch of a moment, or nothing
    (an empty patch)."""

    patch_id: uuid.UUID | None = None
    demo_id: str | None = None
    moment_id: uuid.UUID | None = None


async def live_for_update(session: AsyncSession, user_id: uuid.UUID, catalog: Catalog) -> LivePatch:
    """The user's live patch, locked; created empty (and clean) if they have none yet."""
    if await find_live_patch(session, user_id) is None:
        await create_live_patch(session, user_id, empty_patch(), catalog)
    return await lock_live_patch(session, user_id)


async def replace_live(
    session: AsyncSession,
    user_id: uuid.UUID,
    source: Source,
    author: Author,
    catalog: Catalog,
    *,
    discard_unsaved: bool,
    request_id: str | None = None,
    note: str | None = None,
) -> Committed:
    """Opens a saved patch (its document), a demo or the patch of a moment (both untitled, with
    their title), or starts an empty patch (untitled).

    UnsavedChanges when the live patch is dirty and discard_unsaved is false; PatchNotFound,
    DemoNotFound and MomentNotFound for a source that does not exist. Nothing is written when
    it raises.
    """
    live = await live_for_update(session, user_id, catalog)
    patch, document_id, title = await _source_patch(session, user_id, source, catalog)
    if is_dirty(live) and not discard_unsaved:
        raise UnsavedChanges(await document_state(session, live))
    return await apply_change(
        session,
        user_id,
        [ReplacePatch(patch=patch)],
        author,
        catalog,
        request_id=request_id,
        note=note,
        opens=Opens(document_id, title),
    )


async def _source_patch(
    session: AsyncSession, user_id: uuid.UUID, source: Source, catalog: Catalog
) -> tuple[Patch, uuid.UUID | None, str | None]:
    """The patch to open, its document and, for an untitled one, the title it shows."""
    if source.patch_id is not None:
        row = await get_patch(session, user_id, source.patch_id)
        return Patch.model_validate(row.graph), row.id, None
    if source.demo_id is not None:
        demo = find_demo(source.demo_id)
        return demo_patch(demo, catalog), None, read(demo.title)
    if source.moment_id is not None:
        moment = await get_moment(session, user_id, source.moment_id)
        return Patch.model_validate(moment.patch), None, moment_title(moment)
    return empty_patch(), None, None


async def save_document(session: AsyncSession, user_id: uuid.UUID, catalog: Catalog) -> SavedPatch:
    """Overwrites the open document with the live patch; NoDocument when it is untitled."""
    live = await live_for_update(session, user_id, catalog)
    if live.document_id is None:
        raise NoDocument(str(user_id))
    try:
        row = await get_patch(session, user_id, live.document_id)
    except PatchNotFound:
        detach_document(live)
        raise NoDocument(str(user_id)) from None
    row.graph = dict(live.patch)
    row.schema_version = Patch.model_validate(live.patch).schema_version
    row.updated_at = datetime.now(UTC)
    open_document(live, row.id)
    await session.flush()
    await session.refresh(row)
    return row


async def save_as(
    session: AsyncSession,
    user_id: uuid.UUID,
    name: str,
    catalog: Catalog,
    origin: Origin = "user",
) -> SavedPatch:
    """Saves the live patch as a new saved patch, child of the open document, and opens it."""
    live = await live_for_update(session, user_id, catalog)
    parent = live.document_id
    if parent is not None:
        try:
            await get_patch(session, user_id, parent)
        except PatchNotFound:
            parent = None
    row = await create_patch(
        session,
        user_id,
        name=name,
        graph=dict(live.patch),
        catalog=catalog,
        parent_id=parent,
        origin=origin,
    )
    open_document(live, row.id)
    await session.flush()
    return row


async def duplicate(
    session: AsyncSession,
    user_id: uuid.UUID,
    patch_id: uuid.UUID,
    catalog: Catalog,
    name: str | None = None,
    max_name: int = 120,
) -> SavedPatch:
    """A copy of a saved patch, its child, named "<name> (copia)" unless a name is given."""
    original = await get_patch(session, user_id, patch_id)
    copy_name = name or original.name[: max_name - len(read(COPY_SUFFIX))] + read(COPY_SUFFIX)
    return await create_patch(
        session,
        user_id,
        name=copy_name,
        graph=dict(original.graph),
        catalog=catalog,
        parent_id=original.id,
        origin=cast(Origin, original.origin),
    )


async def detach_if_open(
    session: AsyncSession, user_id: uuid.UUID, patch_id: uuid.UUID
) -> LivePatch | None:
    """After deleting a saved patch: the live patch that had it open, now untitled and dirty."""
    live = await find_live_patch(session, user_id)
    if live is None or live.document_id != patch_id:
        return None
    live = await lock_live_patch(session, user_id)
    detach_document(live)
    await session.flush()
    return live
