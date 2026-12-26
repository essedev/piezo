"""The user's library of saved patches ("My patches"): table `patch`, one owner per row.

Every query filters on the owner and on deleted_at, so a user never reaches another user's
rows nor their own deleted ones: both look like a missing patch. A graph is checked like the
patch of a replace_patch (schema and catalog) before it is stored. A saved patch is a
document: saving the live patch over it replaces its graph (app/library/documents.py).
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import ValidationError
from sqlalchemy import Row, cast, func, literal, select
from sqlalchemy.dialects.postgresql import JSONB, JSONPATH
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.locale import say
from app.engine.catalog import Catalog
from app.patch.models import SavedPatch
from app.patch.schema import Patch, patch_errors

type Origin = Literal["user", "llm"]

# Past this the user deletes some, instead of the server dropping old ones on its own.
MAX_PATCHES_PER_USER = 500


class PatchNotFound(Exception):
    """No active patch with this id belongs to the user."""


class InvalidPatch(Exception):
    """The graph is not a valid patch; the message is for the user."""


class LibraryFull(Exception):
    """The user already has MAX_PATCHES_PER_USER saved patches."""


def parse_graph(graph: dict[str, Any], catalog: Catalog) -> Patch:
    """The graph as a valid patch, or InvalidPatch with every problem found."""
    try:
        patch = Patch.model_validate(graph)
    except ValidationError as error:
        problems = [
            f"{'.'.join(str(part) for part in e['loc']) or 'patch'}: {e['msg']}"
            for e in error.errors()
        ]
        raise InvalidPatch(
            say(f"invalid patch: {'; '.join(problems)}", f"patch non valida: {'; '.join(problems)}")
        ) from None
    errors = patch_errors(patch, catalog)
    if errors:
        raise InvalidPatch(
            say(f"invalid patch: {'; '.join(errors)}", f"patch non valida: {'; '.join(errors)}")
        )
    return patch


def _active(user_id: uuid.UUID) -> list[Any]:
    return [SavedPatch.user_id == user_id, SavedPatch.deleted_at.is_(None)]


async def list_patches(session: AsyncSession, user_id: uuid.UUID) -> Sequence[Row[Any]]:
    """The user's patches, the last saved first, without their graphs.

    Each row carries the module types of its graph, read inside Postgres: enough for the menu
    to tell whether a patch plays on its own, without shipping every graph.
    """
    module_types = func.jsonb_path_query_array(
        SavedPatch.graph, cast(literal("$.modules[*].type"), JSONPATH), type_=JSONB
    )
    result = await session.execute(
        select(
            SavedPatch.id,
            SavedPatch.name,
            SavedPatch.origin,
            SavedPatch.parent_id,
            SavedPatch.folder_id,
            SavedPatch.created_at,
            SavedPatch.updated_at,
            module_types.label("module_types"),
        )
        .where(*_active(user_id))
        .order_by(SavedPatch.updated_at.desc(), SavedPatch.id.desc())
    )
    return result.all()


async def get_patch(session: AsyncSession, user_id: uuid.UUID, patch_id: uuid.UUID) -> SavedPatch:
    """One of the user's active patches; PatchNotFound otherwise."""
    row: SavedPatch | None = await session.scalar(
        select(SavedPatch).where(SavedPatch.id == patch_id, *_active(user_id))
    )
    if row is None:
        raise PatchNotFound(str(patch_id))
    return row


async def create_patch(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    name: str,
    graph: dict[str, Any],
    catalog: Catalog,
    parent_id: uuid.UUID | None = None,
    origin: Origin = "user",
) -> SavedPatch:
    """Saves a valid patch in the user's library; the parent must be one of their own."""
    patch = parse_graph(graph, catalog)
    if parent_id is not None:
        try:
            await get_patch(session, user_id, parent_id)
        except PatchNotFound:
            raise InvalidPatch(
                say("the patch it comes from does not exist", "la patch di partenza non esiste")
            ) from None
    count = await session.scalar(
        select(func.count()).select_from(SavedPatch).where(*_active(user_id))
    )
    if (count or 0) >= MAX_PATCHES_PER_USER:
        raise LibraryFull(str(user_id))
    now = datetime.now(UTC)
    row = SavedPatch(
        user_id=user_id,
        name=name,
        graph=patch.to_json(),
        schema_version=patch.schema_version,
        parent_id=parent_id,
        origin=origin,
        # The clock, not now(): the list follows the order of saving, even within a transaction.
        created_at=now,
        updated_at=now,
    )
    session.add(row)
    await session.flush()
    await session.refresh(row)
    return row


async def rename_patch(
    session: AsyncSession, user_id: uuid.UUID, patch_id: uuid.UUID, name: str
) -> SavedPatch:
    """Gives one of the user's patches a new name."""
    row = await get_patch(session, user_id, patch_id)
    row.name = name
    row.updated_at = datetime.now(UTC)
    await session.flush()
    await session.refresh(row)
    return row


async def delete_patch(session: AsyncSession, user_id: uuid.UUID, patch_id: uuid.UUID) -> None:
    """Soft deletes one of the user's patches; patches derived from it keep their parent_id."""
    row = await get_patch(session, user_id, patch_id)
    row.deleted_at = datetime.now(UTC)
    await session.flush()
