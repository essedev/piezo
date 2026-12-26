"""HTTP endpoints of the library's folders, under /api/folders, and the move of patches into
them, POST /api/patches/move (cookie session, CSRF guard).

Another user's folder and a deleted one answer 404. A name the user can fix answers 422, a
name already taken or a full set of folders 409, with a readable message in `detail`.
"""

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import Text, read, say
from app.library.folders import (
    MAX_FOLDER_NAME,
    MAX_FOLDERS_PER_USER,
    FolderExists,
    FolderNotFound,
    InvalidFolderName,
    TooManyFolders,
    create_folder,
    delete_folder,
    list_folders,
    move_patches,
    rename_folder,
)
from app.library.service import PatchNotFound
from app.live.hub import hub_of
from app.live.protocol import document_message
from app.patch.document import document_state
from app.patch.models import PatchFolder
from app.patch.service import find_live_patch

router = APIRouter(prefix="/api")

SessionDep = Annotated[AsyncSession, Depends(get_session)]

NOT_FOUND = Text("folder not found", "cartella non trovata")
TOO_MANY = Text(
    f"you already have {MAX_FOLDERS_PER_USER} folders: delete some",
    f"hai già {MAX_FOLDERS_PER_USER} cartelle: eliminane qualcuna",
)
# A move names at most a whole library.
MAX_MOVE = 500


class Folder(BaseModel):
    """A folder of the library."""

    id: uuid.UUID
    name: str
    created_at: datetime

    @classmethod
    def of(cls, row: PatchFolder) -> Folder:
        """The public view of a row."""
        return cls.model_validate(row, from_attributes=True)


class FolderName(BaseModel):
    """The name of a new folder, or the new name of one."""

    name: str = Field(max_length=4 * MAX_FOLDER_NAME)


class Move(BaseModel):
    """Patches to put in a folder, or out of every folder with folder_id null."""

    patch_ids: list[uuid.UUID] = Field(min_length=1, max_length=MAX_MOVE)
    folder_id: uuid.UUID | None


def _name_error(error: InvalidFolderName | FolderExists | TooManyFolders) -> HTTPException:
    if isinstance(error, InvalidFolderName):
        return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error))
    if isinstance(error, FolderExists):
        return HTTPException(
            status.HTTP_409_CONFLICT,
            say(f"there is already a folder {error}", f"c'è già una cartella {error}"),
        )
    return HTTPException(status.HTTP_409_CONFLICT, read(TOO_MANY))


@router.get("/folders")
async def get_folders(user: CurrentUser, session: SessionDep) -> list[Folder]:
    """The user's folders, by name."""
    return [Folder.of(row) for row in await list_folders(session, user.id)]


@router.post("/folders", status_code=status.HTTP_201_CREATED)
async def post_folder(body: FolderName, user: CurrentUser, session: SessionDep) -> Folder:
    """A new folder; 409 if the name is taken or there are too many."""
    try:
        row = await create_folder(session, user.id, body.name)
    except (InvalidFolderName, FolderExists, TooManyFolders) as error:
        raise _name_error(error) from None
    await session.commit()
    return Folder.of(row)


@router.patch("/folders/{folder_id}")
async def patch_folder(
    folder_id: uuid.UUID, body: FolderName, user: CurrentUser, session: SessionDep
) -> Folder:
    """Renames one of the user's folders."""
    try:
        row = await rename_folder(session, user.id, folder_id, body.name)
    except FolderNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    except (InvalidFolderName, FolderExists) as error:
        raise _name_error(error) from None
    await session.commit()
    return Folder.of(row)


@router.delete("/folders/{folder_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_one(
    folder_id: uuid.UUID, request: Request, user: CurrentUser, session: SessionDep
) -> None:
    """Deletes one of the user's folders (soft); its patches stay, out of any folder."""
    try:
        await delete_folder(session, user.id, folder_id)
    except FolderNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    await _commit_and_tell(request, user.id, session)


@router.post("/patches/move", status_code=status.HTTP_204_NO_CONTENT)
async def post_move(body: Move, request: Request, user: CurrentUser, session: SessionDep) -> None:
    """Moves some of the user's patches into a folder, or out of every folder; all or none."""
    try:
        await move_patches(session, user.id, body.patch_ids, body.folder_id)
    except FolderNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    except PatchNotFound:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, say("patch not found", "patch non trovata")
        ) from None
    await _commit_and_tell(request, user.id, session)


async def _commit_and_tell(request: Request, user_id: uuid.UUID, session: AsyncSession) -> None:
    """Commits, then tells the user's other pages their library changed: the `document` message
    is how a page learns to read it again."""
    live = await find_live_patch(session, user_id)
    message = None
    if live is not None:
        message = document_message(live.version, await document_state(session, live))
    await session.commit()
    if message is not None:
        hub_of(request.app).broadcast(user_id, message)
