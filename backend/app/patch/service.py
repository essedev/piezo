"""The live patch on the server: the backend applies every change and keeps its history.

Each change runs inside the caller's transaction: the patch, its version, the history row and
the undo stacks (app/patch/history.py) are written together or not at all. The row lock on
live_patch serializes the changes to one patch. Changes apply on the current version, not on
the one the client saw (docs/features/live-session.md); the strict check is opt-in.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.locale import say
from app.engine.catalog import Catalog
from app.patch.document import (
    DocumentState,
    document_state,
    open_document,
    settle_after_step,
    switch_from,
)
from app.patch.history import (
    History,
    clear_redo,
    history_of,
    merges_with_last,
    top_of,
    trim_undo,
)
from app.patch.models import LivePatch, PatchChange
from app.patch.operation_models import OPERATIONS, Actor, Operation, operations_json
from app.patch.operations import OperationError, apply_operations
from app.patch.schema import Patch, patch_errors

type ChangeKind = Literal["do", "undo", "redo"]


class LivePatchNotFound(Exception):
    """The user has no live patch."""


class LivePatchExists(Exception):
    """The user already has a live patch: init is only for the first one."""


class NothingToUndo(OperationError):
    """The undo stack is empty."""

    def __init__(self) -> None:
        super().__init__(say("there is nothing to undo", "non c'è niente da annullare"))


class NothingToRedo(OperationError):
    """The redo stack is empty."""

    def __init__(self) -> None:
        super().__init__(say("there is nothing to redo", "non c'è niente da ripetere"))


class AlreadyApplied(Exception):
    """A change whose request id is already in the history: a resend after a lost answer."""


class VersionConflict(Exception):
    """The client asked for the strict check and edited an older version than the server's."""

    def __init__(self, expected: int, actual: int) -> None:
        super().__init__(f"the client is at version {expected}, the live patch at {actual}")
        self.expected = expected
        self.actual = actual


@dataclass(frozen=True)
class Opens:
    """A change that opens a document, or starts a new untitled patch when document_id is None,
    with the title it shows (a demo's or a moment's) if it has one."""

    document_id: uuid.UUID | None
    title: str | None = None


@dataclass(frozen=True)
class Author:
    """Who makes a change: the actor, and the connection it comes through."""

    actor: Actor
    client: str | None = None
    oauth_client_id: uuid.UUID | None = None


@dataclass(frozen=True)
class Committed:
    """A change written to the live patch, with the state of the stacks and the document after
    it."""

    change: PatchChange
    kind: ChangeKind
    history: History
    document: DocumentState


async def create_live_patch(
    session: AsyncSession, user_id: uuid.UUID, patch: Patch, catalog: Catalog
) -> LivePatch:
    """Gives a user their live patch, at version 0; LivePatchExists if they have one."""
    errors = patch_errors(patch, catalog)
    if errors:
        raise OperationError(
            say(f"invalid patch: {'; '.join(errors)}", f"patch non valida: {'; '.join(errors)}")
        )
    if await find_live_patch(session, user_id) is not None:
        raise LivePatchExists(str(user_id))
    # A new patch is untitled and clean: nothing in it is the user's work yet.
    live = LivePatch(user_id=user_id, patch=patch.to_json(), version=0, saved_version=0)
    session.add(live)
    await session.flush()
    return live


async def find_live_patch(session: AsyncSession, user_id: uuid.UUID) -> LivePatch | None:
    """The user's live patch, without locking it; None if they have none yet."""
    live: LivePatch | None = await session.scalar(
        select(LivePatch).where(LivePatch.user_id == user_id, LivePatch.deleted_at.is_(None))
    )
    return live


async def apply_change(
    session: AsyncSession,
    user_id: uuid.UUID,
    ops: list[Operation],
    author: Author,
    catalog: Catalog,
    *,
    request_id: str | None = None,
    coalesce_key: str | None = None,
    expected_version: int | None = None,
    note: str | None = None,
    opens: Opens | None = None,
    now: datetime | None = None,
) -> Committed:
    """Applies operations to the current live patch and records them with their inverse.

    expected_version turns on the strict check (VersionConflict when the patch moved on), for
    the clients that ask for it; the page does not. request_id makes a resend harmless:
    AlreadyApplied when the history has it. note is the reason an MCP client gives. opens makes
    the change open a document or start a new patch (app/patch/document.py). OperationError
    leaves no trace, as long as the caller rolls back.
    """
    now = now or datetime.now(UTC)
    live = await _guard(session, user_id, request_id, expected_version)
    if not ops:
        raise OperationError(say("no operations to apply", "nessuna operazione da applicare"))
    applied = apply_operations(Patch.model_validate(live.patch), ops, catalog)
    switch = None if opens is None else switch_from(live, opens.document_id, opens.title)
    merge = coalesce_key is not None and await merges_with_last(
        session,
        live,
        actor=author.actor,
        client=author.client,
        coalesce_key=coalesce_key,
        now=now,
    )
    change = _record(session, live, applied.patch, ops, applied.inverse, author, now)
    change.request_id = request_id
    change.coalesce_key = coalesce_key
    change.note = note
    if opens is not None:
        change.document_switch = switch
        open_document(live, opens.document_id, opens.title)
    if not merge:
        await clear_redo(session, live)
        change.stack = "undo"
    await session.flush()
    await trim_undo(session, live)
    return await _committed(session, live, change, "do")


async def undo_change(
    session: AsyncSession,
    user_id: uuid.UUID,
    author: Author,
    catalog: Catalog,
    now: datetime | None = None,
    *,
    request_id: str | None = None,
    expected_version: int | None = None,
    note: str | None = None,
) -> Committed:
    """Undoes the newest step on the shared stack, whoever made it; NothingToUndo if none.

    request_id and expected_version work as in apply_change: an MCP client retries safely, and
    makes sure it undoes its own last change and not one made after it.
    """
    live = await _guard(session, user_id, request_id, expected_version)
    top = await top_of(session, live, "undo")
    if top is None:
        raise NothingToUndo
    change = _step(session, live, top, author, catalog, now)
    change.request_id = request_id
    change.note = note
    change.undoes = top.id
    change.stack = "redo"
    await settle_after_step(session, live, top, "undo")
    await session.flush()
    return await _committed(session, live, change, "undo")


async def redo_change(
    session: AsyncSession,
    user_id: uuid.UUID,
    author: Author,
    catalog: Catalog,
    now: datetime | None = None,
    *,
    request_id: str | None = None,
    expected_version: int | None = None,
    note: str | None = None,
) -> Committed:
    """Redoes the newest undone step; NothingToRedo if a new change cleared the stack."""
    live = await _guard(session, user_id, request_id, expected_version)
    top = await top_of(session, live, "redo")
    if top is None:
        raise NothingToRedo
    change = _step(session, live, top, author, catalog, now)
    change.request_id = request_id
    change.note = note
    # The top is an undo row: the change it undid is the one this repeats.
    change.redoes = top.undoes
    change.stack = "undo"
    await settle_after_step(session, live, top, "redo")
    await session.flush()
    await trim_undo(session, live)
    return await _committed(session, live, change, "redo")


async def _committed(
    session: AsyncSession, live: LivePatch, change: PatchChange, kind: ChangeKind
) -> Committed:
    return Committed(
        change, kind, await history_of(session, live), await document_state(session, live)
    )


async def lock_live_patch(session: AsyncSession, user_id: uuid.UUID) -> LivePatch:
    """The user's live patch, locked until the transaction ends; LivePatchNotFound if none."""
    live: LivePatch | None = await session.scalar(
        select(LivePatch)
        .where(LivePatch.user_id == user_id, LivePatch.deleted_at.is_(None))
        .with_for_update()
    )
    if live is None:
        raise LivePatchNotFound(str(user_id))
    return live


async def _guard(
    session: AsyncSession,
    user_id: uuid.UUID,
    request_id: str | None,
    expected_version: int | None,
) -> LivePatch:
    """The locked live patch, once the resend and the strict version checks have passed."""
    live = await lock_live_patch(session, user_id)
    if request_id is not None and await has_request(session, live, request_id):
        raise AlreadyApplied(request_id)
    if expected_version is not None and expected_version != live.version:
        raise VersionConflict(expected_version, live.version)
    return live


async def has_request(session: AsyncSession, live: LivePatch, request_id: str) -> bool:
    """Whether the history of the live patch has a change with this request id."""
    found = await session.scalar(
        select(
            exists().where(
                PatchChange.live_patch_id == live.id, PatchChange.request_id == request_id
            )
        )
    )
    return bool(found)


def _step(
    session: AsyncSession,
    live: LivePatch,
    top: PatchChange,
    author: Author,
    catalog: Catalog,
    now: datetime | None,
) -> PatchChange:
    """Applies the inverse of the top of a stack and records it; the top leaves its stack.

    With one stack for everyone the inverse of the top always applies, because every change
    passes through the stack, whole patch replacements included.
    """
    ops = OPERATIONS.validate_python(top.inverse)
    applied = apply_operations(Patch.model_validate(live.patch), ops, catalog)
    top.stack = None
    change = _record(
        session, live, applied.patch, ops, applied.inverse, author, now or datetime.now(UTC)
    )
    # Undo and redo rows keep the switch: stepping back over them moves the document again.
    change.document_switch = top.document_switch
    return change


def _record(
    session: AsyncSession,
    live: LivePatch,
    patch: Patch,
    ops: list[Operation],
    inverse: list[Operation],
    author: Author,
    now: datetime,
) -> PatchChange:
    live.patch = patch.to_json()
    live.version += 1
    change = PatchChange(
        live_patch_id=live.id,
        user_id=live.user_id,
        version=live.version,
        actor=author.actor,
        client=author.client,
        oauth_client_id=author.oauth_client_id,
        ops=operations_json(ops),
        inverse=operations_json(inverse),
        created_at=now,
    )
    session.add(change)
    return change
