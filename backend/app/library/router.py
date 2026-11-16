"""HTTP endpoints of the user's saved patches, under /api/patches (cookie session, CSRF guard).

Another user's patch and a deleted one answer 404, like a patch that never existed. Problems
the user can fix (an invalid graph or name, a full library) answer 422 or 409 with a readable
message in `detail`, as the operations do on the live session.
"""

import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.engine.catalog import Catalog, get_catalog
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
from app.patch.models import SavedPatch

router = APIRouter(prefix="/api/patches")

SessionDep = Annotated[AsyncSession, Depends(get_session)]
CatalogDep = Annotated[Catalog, Depends(get_catalog)]

MAX_NAME_LENGTH = 120
NOT_FOUND = "patch non trovata"


class PatchSummary(BaseModel):
    """A saved patch in the list: everything but the graph."""

    id: uuid.UUID
    name: str
    origin: Origin
    parent_id: uuid.UUID | None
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


def _clean_name(name: str) -> str:
    cleaned = " ".join(name.split())
    if not cleaned:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "il nome non può essere vuoto")
    if len(cleaned) > MAX_NAME_LENGTH:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"il nome supera i {MAX_NAME_LENGTH} caratteri",
        )
    return cleaned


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
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND) from None


@router.post("", status_code=status.HTTP_201_CREATED)
async def post_patch(
    body: NewPatch, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> PatchDetail:
    """Saves a patch in the user's library; 422 if the graph is not a valid patch."""
    name = _clean_name(body.name)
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
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"hai già {MAX_PATCHES_PER_USER} patch salvate: eliminane qualcuna",
        ) from None
    await session.commit()
    return PatchDetail.of(row)


@router.patch("/{patch_id}")
async def patch_name(
    patch_id: uuid.UUID, body: Rename, user: CurrentUser, session: SessionDep
) -> PatchDetail:
    """Renames one of the user's patches."""
    name = _clean_name(body.name)
    try:
        row = await rename_patch(session, user.id, patch_id, name)
    except PatchNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND) from None
    await session.commit()
    return PatchDetail.of(row)


@router.delete("/{patch_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_one(patch_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> None:
    """Soft deletes one of the user's patches."""
    try:
        await delete_patch(session, user.id, patch_id)
    except PatchNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND) from None
    await session.commit()
