"""HTTP endpoints of the user's saved patches, under /api/patches (cookie session, CSRF guard).

Another user's patch and a deleted one answer 404, like a patch that never existed. Problems
the user can fix (an invalid graph or name, a full library) answer 422 or 409 with a readable
message in `detail`, as the operations do on the live session.
"""

import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import Text, read
from app.engine.catalog import Catalog, get_catalog
from app.library.documents import detach_if_open, duplicate
from app.library.names import MAX_NAME_LENGTH, clean_name
from app.library.service import (
    MAX_PATCHES_PER_USER,
    InvalidPatch,
    LibraryFull,
    Origin,
    PatchNotFound,
    create_patch,
    delete_patch,
    get_patch,
    list_patches,
    rename_patch,
)
from app.live.hub import hub_of
from app.live.protocol import document_message
from app.patch.document import document_state
from app.patch.models import SavedPatch
from app.patch.service import find_live_patch

router = APIRouter(prefix="/api/patches")

SessionDep = Annotated[AsyncSession, Depends(get_session)]
CatalogDep = Annotated[Catalog, Depends(get_catalog)]

NOT_FOUND = Text("patch not found", "patch non trovata")
LIBRARY_FULL = Text(
    f"you already have {MAX_PATCHES_PER_USER} saved patches: delete some",
    f"hai già {MAX_PATCHES_PER_USER} patch salvate: eliminane qualcuna",
)


class PatchSummary(BaseModel):
    """A saved patch in the list: everything but the graph."""

    id: uuid.UUID
    name: str
    origin: Origin
    parent_id: uuid.UUID | None
    folder_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    # Enough to tell whether the patch plays on its own, without the whole graph.
    module_types: list[str]


class PatchDetail(BaseModel):
    """A saved patch with its graph."""

    id: uuid.UUID
    name: str
    origin: Origin
    parent_id: uuid.UUID | None
    folder_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    schema_version: int
    graph: dict[str, Any]

    @classmethod
    def of(cls, row: SavedPatch) -> PatchDetail:
        """The public view of a row."""
        return cls.model_validate(row, from_attributes=True)


# Names are checked by hand, not with Field constraints: the message must be readable.
class NewPatch(BaseModel):
    """What the page sends to save a patch; origin is always the user's."""

    name: str = Field(max_length=4 * MAX_NAME_LENGTH)
    graph: dict[str, Any]
    parent_id: uuid.UUID | None = None


class Rename(BaseModel):
    """A new name for a saved patch."""

    name: str = Field(max_length=4 * MAX_NAME_LENGTH)


class Duplicate(BaseModel):
    """The name of a copy; "<name> (copia)" when left out."""

    name: str | None = Field(default=None, max_length=4 * MAX_NAME_LENGTH)


@router.get("")
async def get_patches(user: CurrentUser, session: SessionDep) -> list[PatchSummary]:
    """The user's saved patches, newest first."""
    rows = await list_patches(session, user.id)
    return [PatchSummary.model_validate(row, from_attributes=True) for row in rows]


@router.get("/{patch_id}")
async def get_one(patch_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> PatchDetail:
    """One saved patch with its graph; 404 if it is not the user's or is deleted."""
    try:
        return PatchDetail.of(await get_patch(session, user.id, patch_id))
    except PatchNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None


@router.post("", status_code=status.HTTP_201_CREATED)
async def post_patch(
    body: NewPatch, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> PatchDetail:
    """Saves a patch in the user's library; 422 if the graph is not a valid patch."""
    name = clean_name(body.name)
    try:
        row = await create_patch(
            session,
            user.id,
            name=name,
            graph=body.graph,
            catalog=catalog,
            parent_id=body.parent_id,
        )
    except InvalidPatch as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from None
    except LibraryFull:
        raise HTTPException(status.HTTP_409_CONFLICT, read(LIBRARY_FULL)) from None
    await session.commit()
    return PatchDetail.of(row)


@router.post("/{patch_id}/duplicate", status_code=status.HTTP_201_CREATED)
async def duplicate_one(
    patch_id: uuid.UUID,
    body: Duplicate,
    user: CurrentUser,
    session: SessionDep,
    catalog: CatalogDep,
) -> PatchDetail:
    """A copy of one of the user's patches, its child in the genealogy."""
    name = None if body.name is None else clean_name(body.name)
    try:
        row = await duplicate(session, user.id, patch_id, catalog, name, MAX_NAME_LENGTH)
    except PatchNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    except LibraryFull:
        raise HTTPException(status.HTTP_409_CONFLICT, read(LIBRARY_FULL)) from None
    await session.commit()
    return PatchDetail.of(row)


@router.patch("/{patch_id}")
async def patch_name(
    patch_id: uuid.UUID, body: Rename, request: Request, user: CurrentUser, session: SessionDep
) -> PatchDetail:
    """Renames one of the user's patches; the pages hear of it if it is the open document."""
    name = clean_name(body.name)
    hub = hub_of(request.app)
    async with hub.lock(user.id):
        try:
            row = await rename_patch(session, user.id, patch_id, name)
        except PatchNotFound:
            raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
        live = await find_live_patch(session, user.id)
        message = None
        if live is not None and live.document_id == patch_id:
            message = document_message(live.version, await document_state(session, live))
        await session.commit()
        if message is not None:
            hub.broadcast(user.id, message)
    return PatchDetail.of(row)


@router.delete("/{patch_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_one(
    patch_id: uuid.UUID, request: Request, user: CurrentUser, session: SessionDep
) -> None:
    """Soft deletes one of the user's patches; if it was the open document, the live patch
    becomes untitled with unsaved changes, and the pages hear of it."""
    hub = hub_of(request.app)
    async with hub.lock(user.id):
        try:
            await delete_patch(session, user.id, patch_id)
        except PatchNotFound:
            raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
        live = await detach_if_open(session, user.id, patch_id)
        message = None
        if live is not None:
            message = document_message(live.version, await document_state(session, live))
        await session.commit()
        if message is not None:
            hub.broadcast(user.id, message)
