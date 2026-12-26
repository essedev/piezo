"""Folders of the user's library: one level, to group saved patches ("My patches").

Like the patches, every query filters on the owner and on deleted_at, so another user's folder
and a deleted one look like a missing folder. Deleting a folder (soft) takes its patches out of
it, never deletes them. Moving patches is not a save: their updated_at stays, and so does the
order of the library. Used by the page's API (app/library/folders_router.py) and the MCP tools.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.locale import say
from app.library.service import PatchNotFound
from app.patch.models import PatchFolder, SavedPatch

# Past this the library is no tidier for another folder.
MAX_FOLDERS_PER_USER = 100
# Folder names are short labels, shorter than a patch's name.
MAX_FOLDER_NAME = 60


class FolderNotFound(Exception):
    """No active folder with this id (or name) belongs to the user."""


class FolderExists(Exception):
    """The user already has an active folder with this name, whatever its case."""


class TooManyFolders(Exception):
    """The user already has MAX_FOLDERS_PER_USER folders."""


class InvalidFolderName(ValueError):
    """A folder name that is empty or too long; the message is for the user."""


def checked_folder_name(name: str) -> str:
    """The name with its spaces collapsed; InvalidFolderName when empty or too long."""
    cleaned = " ".join(name.split())
    if not cleaned:
        raise InvalidFolderName(
            say("the folder name cannot be empty", "il nome della cartella non può essere vuoto")
        )
    if len(cleaned) > MAX_FOLDER_NAME:
        raise InvalidFolderName(
            say(
                f"the folder name is longer than {MAX_FOLDER_NAME} characters",
                f"il nome della cartella supera i {MAX_FOLDER_NAME} caratteri",
            )
        )
    return cleaned


def _active(user_id: uuid.UUID) -> list[Any]:
    return [PatchFolder.user_id == user_id, PatchFolder.deleted_at.is_(None)]


async def list_folders(session: AsyncSession, user_id: uuid.UUID) -> Sequence[PatchFolder]:
    """The user's folders, by name."""
    result = await session.scalars(
        select(PatchFolder).where(*_active(user_id)).order_by(func.lower(PatchFolder.name))
    )
    return result.all()


async def get_folder(
    session: AsyncSession, user_id: uuid.UUID, folder_id: uuid.UUID
) -> PatchFolder:
    """One of the user's active folders; FolderNotFound otherwise."""
    row: PatchFolder | None = await session.scalar(
        select(PatchFolder).where(PatchFolder.id == folder_id, *_active(user_id))
    )
    if row is None:
        raise FolderNotFound(str(folder_id))
    return row


async def find_folder_by_name(
    session: AsyncSession, user_id: uuid.UUID, name: str
) -> PatchFolder | None:
    """The user's active folder with this name, whatever its case."""
    row: PatchFolder | None = await session.scalar(
        select(PatchFolder).where(func.lower(PatchFolder.name) == name.lower(), *_active(user_id))
    )
    return row


async def create_folder(session: AsyncSession, user_id: uuid.UUID, name: str) -> PatchFolder:
    """A new folder with a checked name; FolderExists or TooManyFolders otherwise."""
    cleaned = checked_folder_name(name)
    if await find_folder_by_name(session, user_id, cleaned) is not None:
        raise FolderExists(cleaned)
    count = await session.scalar(
        select(func.count()).select_from(PatchFolder).where(*_active(user_id))
    )
    if (count or 0) >= MAX_FOLDERS_PER_USER:
        raise TooManyFolders(str(user_id))
    now = datetime.now(UTC)
    row = PatchFolder(user_id=user_id, name=cleaned, created_at=now, updated_at=now)
    session.add(row)
    await session.flush()
    await session.refresh(row)
    return row


async def folder_named(session: AsyncSession, user_id: uuid.UUID, name: str) -> PatchFolder:
    """The user's folder with this name, created if there is none (for the MCP tools)."""
    cleaned = checked_folder_name(name)
    existing = await find_folder_by_name(session, user_id, cleaned)
    return existing if existing is not None else await create_folder(session, user_id, cleaned)


async def rename_folder(
    session: AsyncSession, user_id: uuid.UUID, folder_id: uuid.UUID, name: str
) -> PatchFolder:
    """Gives one of the user's folders a new name; FolderExists if another one has it."""
    row = await get_folder(session, user_id, folder_id)
    cleaned = checked_folder_name(name)
    other = await find_folder_by_name(session, user_id, cleaned)
    if other is not None and other.id != row.id:
        raise FolderExists(cleaned)
    row.name = cleaned
    row.updated_at = datetime.now(UTC)
    await session.flush()
    await session.refresh(row)
    return row


async def delete_folder(session: AsyncSession, user_id: uuid.UUID, folder_id: uuid.UUID) -> int:
    """Soft deletes one of the user's folders; its patches stay, out of any folder. Returns how
    many patches it held."""
    row = await get_folder(session, user_id, folder_id)
    now = datetime.now(UTC)
    result = await session.execute(
        update(SavedPatch)
        .where(SavedPatch.user_id == user_id, SavedPatch.folder_id == row.id)
        # Not a save: onupdate would set updated_at, and reorder the library.
        .values(folder_id=None, updated_at=SavedPatch.updated_at)
    )
    row.deleted_at = now
    row.updated_at = now
    await session.flush()
    return int(getattr(result, "rowcount", 0) or 0)


async def move_patches(
    session: AsyncSession,
    user_id: uuid.UUID,
    patch_ids: Sequence[uuid.UUID],
    folder_id: uuid.UUID | None,
) -> None:
    """Puts some of the user's patches in a folder, or out of every folder with None. All or
    nothing: PatchNotFound or FolderNotFound and no patch moves."""
    if folder_id is not None:
        await get_folder(session, user_id, folder_id)
    wanted = set(patch_ids)
    found = set(
        await session.scalars(
            select(SavedPatch.id).where(
                SavedPatch.id.in_(wanted),
                SavedPatch.user_id == user_id,
                SavedPatch.deleted_at.is_(None),
            )
        )
    )
    missing = wanted - found
    if missing:
        raise PatchNotFound(", ".join(sorted(str(m) for m in missing)))
    await session.execute(
        update(SavedPatch)
        .where(SavedPatch.id.in_(found))
        # Not a save: onupdate would set updated_at, and reorder the library.
        .values(folder_id=folder_id, updated_at=SavedPatch.updated_at)
    )
    await session.flush()
