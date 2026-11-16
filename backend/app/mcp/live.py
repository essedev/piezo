"""How an MCP client changes the live patch: the page's path, under the same lock and broadcast.

A write holds the user's hub lock (app/live/hub.py), runs in one transaction through the patch
service, and queues its change message to every open page of the user before releasing the
lock, exactly as a page's own apply does: pages see every change in version order. A write
on a user without a live patch first creates it from an empty patch, in the same transaction,
and the pages get a snapshot instead of a change.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.catalog import get_catalog
from app.live.protocol import change_message, snapshot_message
from app.mcp.context import McpCall
from app.patch.history import History, history_of
from app.patch.models import LivePatch, PatchChange
from app.patch.schema import PATCH_SCHEMA_VERSION, Patch
from app.patch.service import Committed, create_live_patch, find_live_patch

type Change = Callable[[AsyncSession], Awaitable[Committed]]


@dataclass(frozen=True)
class Outcome:
    """A change written by an MCP client, as its tool reports it."""

    version: int
    kind: str
    ops: list[dict[str, Any]]
    history: History
    created: bool = False


def empty_patch() -> Patch:
    """The patch a write starts from when the user has no live patch yet."""
    return Patch.model_validate(
        {
            "schema_version": PATCH_SCHEMA_VERSION,
            "modules": [],
            "cables": [],
            "layout": {"modules": {}, "cables": {}},
        }
    )


def request_id(call: McpCall, key: str) -> str:
    """The patch_change.request_id of a client's idempotency key, unique to that client.

    Keys are chosen by each client, so two clients may pick the same one: the OAuth client id
    keeps them apart.
    """
    return f"mcp:{call.access.oauth_client_id}:{key}"


async def commit(call: McpCall, change: Change, *, create: bool = False) -> Outcome:
    """Runs a change for the call's user and broadcasts it; create makes a missing live patch.

    The exceptions of the patch service propagate, with nothing written.
    """
    user_id = call.access.user_id
    async with call.hub.lock(user_id):
        async with call.sessions() as session, session.begin():
            created = False
            if create and await find_live_patch(session, user_id) is None:
                await create_live_patch(session, user_id, empty_patch(), get_catalog())
                created = True
            committed = await change(session)
            outcome = Outcome(
                version=committed.change.version,
                kind=committed.kind,
                ops=list(committed.change.ops),
                history=committed.history,
                created=created,
            )
            live = await find_live_patch(session, user_id)
            assert live is not None
            patch = dict(live.patch)
        if created:
            # The pages had no patch to apply a change to: they start from the new one.
            for connection in call.hub.connections(user_id):
                connection.send(
                    snapshot_message(patch, outcome.version, outcome.history, connection.client)
                )
        else:
            call.hub.broadcast(user_id, change_message(committed, call.client_name))
    return outcome


async def earlier_change(call: McpCall, key: str) -> PatchChange | None:
    """The change a client already made with this idempotency key, if any."""
    async with call.sessions() as session:
        found: PatchChange | None = await session.scalar(
            select(PatchChange)
            .join(LivePatch, LivePatch.id == PatchChange.live_patch_id)
            .where(
                LivePatch.user_id == call.access.user_id,
                LivePatch.deleted_at.is_(None),
                PatchChange.request_id == request_id(call, key),
            )
        )
    return found


async def live_state(call: McpCall) -> tuple[LivePatch, History] | None:
    """The user's live patch with the state of its stacks, None when there is none yet."""
    async with call.sessions() as session:
        live = await find_live_patch(session, call.access.user_id)
        if live is None:
            return None
        return live, await history_of(session, live)


def kind_of(change: PatchChange) -> str:
    """Whether a history row is a change, an undo or a redo."""
    if change.undoes is not None:
        return "undo"
    return "redo" if change.redoes is not None else "do"
