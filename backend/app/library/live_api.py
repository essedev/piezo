"""HTTP endpoints of the live patch as a document, and of the demos (cookie session, CSRF guard).

/api/live/document tells which saved patch the live patch edits and whether it has unsaved
changes; open, new, save and save-as change it (app/library/documents.py). Every write holds
the user's hub lock from the first read to the broadcast, as the live socket and the MCP tools
do, so the pages see changes and documents in order: a replace goes out as a `change`, a save
as a `document` message (docs/features/live-session.md#Protocol).

Problems the user can fix answer with a readable `detail`: 404 for a missing patch
or demo, 409 for unsaved changes (with the document in `document`), for a save without a
document and for a full library, 422 for an invalid name.
"""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import Locale, Text, read, say
from app.engine.catalog import Catalog, get_catalog
from app.library.demos import DemoNotFound, get_demos
from app.library.documents import (
    NoDocument,
    Source,
    UnsavedChanges,
    replace_live,
    save_as,
    save_document,
)
from app.library.names import clean_name
from app.library.service import MAX_PATCHES_PER_USER, LibraryFull, PatchNotFound
from app.live.hub import hub_of
from app.live.protocol import change_message, document_message
from app.moments.service import MomentNotFound
from app.patch.document import document_state
from app.patch.footprint import footprint
from app.patch.schema import Patch, patch_catalog
from app.patch.service import Author, find_live_patch

router = APIRouter(prefix="/api")

SessionDep = Annotated[AsyncSession, Depends(get_session)]
CatalogDep = Annotated[Catalog, Depends(get_catalog)]

UNSAVED = Text("the patch has unsaved changes", "la patch ha modifiche non salvate")
NOT_FOUND = Text("patch not found", "patch non trovata")
DEMO_NOT_FOUND = Text("demo not found", "demo non trovata")
MOMENT_NOT_FOUND = Text("moment not found", "momento non trovato")
NO_DOCUMENT = Text(
    "the patch has no name yet: use Save as", "la patch non ha ancora un nome: usa Salva come"
)
LIBRARY_FULL = Text(
    f"you already have {MAX_PATCHES_PER_USER} saved patches: delete some",
    f"hai già {MAX_PATCHES_PER_USER} patch salvate: eliminane qualcuna",
)


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DemoSummary(BaseModel):
    """A demo in the list of the main menu, its texts in every language of the page."""

    id: str
    title: dict[Locale, str]
    description: dict[Locale, str]
    module_types: list[str]


class DocumentView(BaseModel):
    """The document of the live patch: the saved patch it edits (None: untitled), its name,
    whether there are unsaved changes, and the live patch's version."""

    id: uuid.UUID | None
    name: str | None
    dirty: bool
    version: int


class OpenBody(_Body):
    """Open a saved patch, a demo or the patch of a moment, exactly one of the three."""

    patch_id: uuid.UUID | None = None
    demo_id: str | None = Field(default=None, min_length=1, max_length=64)
    moment_id: uuid.UUID | None = None
    # The page asked the user: their unsaved changes may go (they stay in the history).
    discard_unsaved: bool = False

    @model_validator(mode="after")
    def _one_source(self) -> OpenBody:
        sources = [self.patch_id, self.demo_id, self.moment_id]
        if sum(source is not None for source in sources) != 1:
            raise ValueError(
                say(
                    "pass one of patch_id, demo_id and moment_id",
                    "serve uno fra patch_id, demo_id e moment_id",
                )
            )
        return self


class NewBody(_Body):
    """Start an untitled patch: empty, or from a demo."""

    demo_id: str | None = Field(default=None, min_length=1, max_length=64)
    discard_unsaved: bool = False


class SaveAsBody(_Body):
    """The name of the new saved patch."""

    name: str = Field(max_length=480)


def _author() -> Author:
    # The HTTP request is not one of the page's sockets: its change reaches every tab alike.
    return Author(actor="user")


@router.get("/demos")
async def list_demos(_user: CurrentUser) -> list[DemoSummary]:
    """The demos, in the order of their manifest."""
    return [
        DemoSummary(
            id=d.id,
            title=d.title.by_locale(),
            description=d.description.by_locale(),
            module_types=d.module_types(),
        )
        for d in get_demos()
    ]


@router.get("/live/document")
async def get_document(user: CurrentUser, session: SessionDep) -> DocumentView:
    """The document of the user's live patch; untitled and clean when there is none yet."""
    live = await find_live_patch(session, user.id)
    state = await document_state(session, live)
    return DocumentView(
        id=state.id, name=state.name, dirty=state.dirty, version=live.version if live else 0
    )


async def _replace(
    request: Request,
    user: CurrentUser,
    session: AsyncSession,
    catalog: Catalog,
    source: Source,
    discard_unsaved: bool,
) -> Any:
    hub = hub_of(request.app)
    async with hub.lock(user.id):
        try:
            committed = await replace_live(
                session, user.id, source, _author(), catalog, discard_unsaved=discard_unsaved
            )
        except UnsavedChanges as error:
            await session.rollback()
            return JSONResponse(
                {"detail": read(UNSAVED), "document": error.document.to_json()},
                status_code=status.HTTP_409_CONFLICT,
            )
        except PatchNotFound:
            await session.rollback()
            raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
        except DemoNotFound:
            await session.rollback()
            raise HTTPException(status.HTTP_404_NOT_FOUND, read(DEMO_NOT_FOUND)) from None
        except MomentNotFound:
            await session.rollback()
            raise HTTPException(status.HTTP_404_NOT_FOUND, read(MOMENT_NOT_FOUND)) from None
        await session.commit()
        hub.broadcast(user.id, change_message(committed))
    state = committed.document
    return DocumentView(
        id=state.id, name=state.name, dirty=state.dirty, version=committed.change.version
    )


@router.post("/live/open", response_model=DocumentView)
async def open_patch(
    body: OpenBody, request: Request, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> Any:
    """Opens a saved patch (it becomes the document), a demo or the patch of a moment (both
    untitled, with their title) in the live patch.

    409 with the current document if there are unsaved changes and discard_unsaved is false.
    """
    source = Source(patch_id=body.patch_id, demo_id=body.demo_id, moment_id=body.moment_id)
    return await _replace(request, user, session, catalog, source, body.discard_unsaved)


@router.post("/live/new", response_model=DocumentView)
async def new_patch(
    body: NewBody, request: Request, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> Any:
    """Starts an untitled live patch, empty or from a demo; 409 as open."""
    source = Source(demo_id=body.demo_id)
    return await _replace(request, user, session, catalog, source, body.discard_unsaved)


@router.post("/live/save")
async def save(
    request: Request, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> DocumentView:
    """Overwrites the open document with the live patch; 409 when the patch is untitled."""
    hub = hub_of(request.app)
    async with hub.lock(user.id):
        try:
            await save_document(session, user.id, catalog)
        except NoDocument:
            # A document deleted meanwhile was just detached: tell the pages, then refuse.
            await _publish(request, user, session)
            raise HTTPException(status.HTTP_409_CONFLICT, read(NO_DOCUMENT)) from None
        return await _publish(request, user, session)


@router.post("/live/save-as")
async def save_as_new(
    body: SaveAsBody,
    request: Request,
    user: CurrentUser,
    session: SessionDep,
    catalog: CatalogDep,
) -> DocumentView:
    """Saves the live patch as a new saved patch (child of the open document) and opens it."""
    name = clean_name(body.name)
    hub = hub_of(request.app)
    async with hub.lock(user.id):
        try:
            await save_as(session, user.id, name, catalog)
        except LibraryFull:
            await session.rollback()
            raise HTTPException(status.HTTP_409_CONFLICT, read(LIBRARY_FULL)) from None
        return await _publish(request, user, session)


async def _publish(request: Request, user: CurrentUser, session: AsyncSession) -> DocumentView:
    """Commits, then sends the new document to every page of the user (hub lock held)."""
    live = await find_live_patch(session, user.id)
    assert live is not None
    state = await document_state(session, live)
    version = live.version
    await session.commit()
    hub_of(request.app).broadcast(user.id, document_message(version, state))
    return DocumentView(id=state.id, name=state.name, dirty=state.dirty, version=version)


@router.get("/live/footprints")
async def footprints(
    user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> dict[str, dict[str, Any]]:
    """The footprint of every module of the live patch, by id: size and jack centers in canvas
    units, from the module's top left corner (app/patch/footprint.py)."""
    live = await find_live_patch(session, user.id)
    if live is None:
        return {"modules": {}}
    result: dict[str, Any] = {}
    patch = Patch.model_validate(live.patch)
    scope = patch_catalog(catalog, patch)
    for module in patch.modules:
        spec = scope.module(module.type)
        if spec is not None:
            result[module.id] = footprint(spec, module.id).to_json()
    return {"modules": result}
