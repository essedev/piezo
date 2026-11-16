"""The live patch on the server: the backend applies every change and keeps its history.

Each change runs inside the caller's transaction: the patch, its version and the history row
are written together or not at all.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.catalog import Catalog
from app.patch.models import LivePatch, PatchChange
from app.patch.operation_models import Actor, Operation, operations_json
from app.patch.operations import OperationError, apply_operations
from app.patch.schema import Patch, patch_errors


class LivePatchNotFound(Exception):
    """The user has no live patch."""


class VersionConflict(Exception):
    """The client edited an older version than the server's: it must realign first."""

    def __init__(self, expected: int, actual: int) -> None:
        super().__init__(f"the client is at version {expected}, the live patch at {actual}")
        self.expected = expected
        self.actual = actual


async def create_live_patch(
    session: AsyncSession, user_id: uuid.UUID, patch: Patch, catalog: Catalog
) -> LivePatch:
    """Gives a user their live patch, at version 0."""
    errors = patch_errors(patch, catalog)
    if errors:
        raise OperationError(f"patch non valida: {'; '.join(errors)}")
    live = LivePatch(user_id=user_id, patch=patch.to_json(), version=0)
    session.add(live)
    await session.flush()
    return live


async def apply_change(
    session: AsyncSession,
    user_id: uuid.UUID,
    ops: list[Operation],
    actor: Actor,
    catalog: Catalog,
    base_version: int | None = None,
    oauth_client_id: uuid.UUID | None = None,
) -> PatchChange:
    """Applies operations to the user's live patch and records them with their inverse.

    base_version is the version the client edited; None skips the check. The row lock
    serializes concurrent changes to the same patch, and the unique (live_patch_id, version)
    is the backstop if a caller forgets it.
    """
    live = await session.scalar(
        select(LivePatch)
        .where(LivePatch.user_id == user_id, LivePatch.deleted_at.is_(None))
        .with_for_update()
    )
    if live is None:
        raise LivePatchNotFound(str(user_id))
    if base_version is not None and base_version != live.version:
        raise VersionConflict(base_version, live.version)
    applied = apply_operations(Patch.model_validate(live.patch), ops, catalog)
    live.patch = applied.patch.to_json()
    live.version += 1
    change = PatchChange(
        live_patch_id=live.id,
        user_id=user_id,
        version=live.version,
        actor=actor,
        oauth_client_id=oauth_client_id,
        ops=operations_json(ops),
        inverse=operations_json(applied.inverse),
    )
    session.add(change)
    await session.flush()
    return change
