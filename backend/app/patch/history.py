"""The shared undo and redo stacks of a live patch, kept in patch_change.stack.

Undo and redo follow frontend/src/features/patch/lib/history.ts, with one stack per patch
shared by every client and author (docs/features/live-session.md). The stacks are columns of
the history rows, not memory, so a restart of the backend loses nothing:

- a new change goes on the undo stack and clears the redo stack, unless it merges into the
  previous one (same coalesce key, actor and client, less than COALESCE_WINDOW apart, nothing in
  between): then it stays off the stacks, and the step still undoes to before its first change;
- undo applies the inverse of the top of the undo stack, and its own row goes on the redo stack;
- redo applies the inverse of the top of the redo stack (an undo row), and its own row goes back
  on the undo stack;
- the undo stack keeps the newest MAX_UNDO steps; older ones stay in the history only.

The top of a stack is its row with the highest version. Every function runs in the caller's
transaction, with the live_patch row already locked.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal

from sqlalchemy import exists, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.patch.models import LivePatch, PatchChange

MAX_UNDO = 500
COALESCE_WINDOW = timedelta(milliseconds=800)

type Stack = Literal["undo", "redo"]


@dataclass(frozen=True)
class History:
    """Whether the shared stacks have something to undo and to redo."""

    can_undo: bool
    can_redo: bool


async def history_of(session: AsyncSession, live: LivePatch) -> History:
    """Whether the live patch has something to undo and to redo."""

    def on(stack: Stack) -> Any:
        return exists().where(PatchChange.live_patch_id == live.id, PatchChange.stack == stack)

    row = (await session.execute(select(on("undo"), on("redo")))).one()
    return History(can_undo=bool(row[0]), can_redo=bool(row[1]))


async def merges_with_last(
    session: AsyncSession,
    live: LivePatch,
    *,
    actor: str,
    client: str | None,
    coalesce_key: str,
    now: datetime,
) -> bool:
    """Whether a keyed change merges into the step of the previous change of the patch."""
    last = await session.scalar(
        select(PatchChange)
        .where(PatchChange.live_patch_id == live.id)
        .order_by(PatchChange.version.desc())
        .limit(1)
    )
    return (
        last is not None
        and last.undoes is None
        and last.redoes is None
        and last.coalesce_key == coalesce_key
        and last.actor == actor
        and last.client == client
        and timedelta(0) <= now - last.created_at < COALESCE_WINDOW
    )


async def top_of(session: AsyncSession, live: LivePatch, stack: Stack) -> PatchChange | None:
    """The newest change on a stack, or None when the stack is empty."""
    top: PatchChange | None = await session.scalar(
        select(PatchChange)
        .where(PatchChange.live_patch_id == live.id, PatchChange.stack == stack)
        .order_by(PatchChange.version.desc())
        .limit(1)
    )
    return top


async def clear_redo(session: AsyncSession, live: LivePatch) -> None:
    """Empties the redo stack: a new change makes the undone steps unreachable."""
    await session.execute(
        update(PatchChange)
        .where(PatchChange.live_patch_id == live.id, PatchChange.stack == "redo")
        .values(stack=None)
    )


async def trim_undo(session: AsyncSession, live: LivePatch) -> None:
    """Drops the oldest steps beyond MAX_UNDO from the undo stack."""
    beyond = (
        select(PatchChange.id)
        .where(PatchChange.live_patch_id == live.id, PatchChange.stack == "undo")
        .order_by(PatchChange.version.desc())
        .offset(MAX_UNDO)
    )
    await session.execute(update(PatchChange).where(PatchChange.id.in_(beyond)).values(stack=None))
