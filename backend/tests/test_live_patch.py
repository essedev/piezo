"""The live patch on Postgres: changes persist with their history, all or nothing."""

import json
import uuid
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.catalog import Catalog
from app.patch.models import LivePatch, PatchChange
from app.patch.operation_models import OPERATIONS, Operation
from app.patch.operations import OperationError
from app.patch.schema import Patch
from app.patch.service import (
    AlreadyApplied,
    Author,
    LivePatchExists,
    VersionConflict,
    apply_change,
    create_live_patch,
)
from app.users.models import User

BASE = Path(__file__).resolve().parents[2] / "contracts" / "patches" / "base.json"
PAGE = Author("user", client="page:a")


def ops(*data: object) -> list[Operation]:
    return OPERATIONS.validate_python(list(data))


def base_patch() -> Patch:
    return Patch.model_validate(json.loads(BASE.read_text()))


async def new_user(session: AsyncSession) -> User:
    user = User(
        email=f"{uuid.uuid4().hex}@example.com", password_hash="not-a-hash", display_name="Test"
    )
    session.add(user)
    await session.flush()
    return user


async def new_live_patch(session: AsyncSession, catalog: Catalog) -> tuple[User, LivePatch]:
    user = await new_user(session)
    live = await create_live_patch(session, user.id, base_patch(), catalog)
    return user, live


async def history(session: AsyncSession, live: LivePatch) -> list[PatchChange]:
    rows = await session.scalars(
        select(PatchChange)
        .where(PatchChange.live_patch_id == live.id)
        .order_by(PatchChange.version)
    )
    return list(rows)


async def test_changes_persist_patch_and_history(session: AsyncSession, catalog: Catalog) -> None:
    user, live = await new_live_patch(session, catalog)
    move = {"op": "move_module", "id": "prisma-1", "position": {"x": 1, "y": 2}}
    first = await apply_change(session, user.id, ops(move), PAGE, catalog, request_id="r1")
    cutoff = {"op": "set_param", "module": "prisma-1", "param": "cutoff", "value": 3000}
    second = await apply_change(session, user.id, ops(cutoff), Author("llm"), catalog)

    await session.refresh(live)
    assert (first.change.version, second.change.version, live.version) == (1, 2, 2)
    assert (first.kind, second.history.can_undo, second.history.can_redo) == ("do", True, False)
    assert live.patch["layout"]["modules"]["prisma-1"] == {"x": 1, "y": 2}
    assert live.patch["modules"][2]["params"]["cutoff"] == 3000
    changes = await history(session, live)
    assert [(c.version, c.actor, c.client, c.request_id, c.stack) for c in changes] == [
        (1, "user", "page:a", "r1", "undo"),
        (2, "llm", None, None, "undo"),
    ]
    assert all(c.user_id == user.id for c in changes)
    assert changes[1].ops == [cutoff]
    assert changes[1].inverse == [
        {"op": "set_param", "module": "prisma-1", "param": "cutoff", "value": 1000}
    ]


async def test_rejected_changes_leave_no_trace(session: AsyncSession, catalog: Catalog) -> None:
    user, live = await new_live_patch(session, catalog)
    before = dict(live.patch)
    remove = ops({"op": "remove_module", "id": "prisma-1"})

    with pytest.raises(OperationError, match="there is no module"):
        await apply_change(
            session, user.id, ops({"op": "remove_module", "id": "nope"}), PAGE, catalog
        )
    with pytest.raises(OperationError):
        await apply_change(session, user.id, [], PAGE, catalog)
    # Patch and history are written in the caller's transaction: rolling it back drops both.
    async with session.begin_nested() as nested:
        await apply_change(session, user.id, remove, PAGE, catalog)
        await nested.rollback()

    await session.refresh(live)
    assert (live.version, live.patch) == (0, before)
    assert await history(session, live) == []


async def test_changes_apply_on_the_current_version(
    session: AsyncSession, catalog: Catalog
) -> None:
    user, live = await new_live_patch(session, catalog)
    knob = {"op": "set_param", "module": "prisma-1", "param": "cutoff", "value": 2000}
    await apply_change(session, user.id, ops(knob), PAGE, catalog)
    # A client still at version 0 edits another knob: it applies, on version 1.
    other = {"op": "set_param", "module": "prisma-1", "param": "resonance", "value": 0.5}
    committed = await apply_change(session, user.id, ops(other), Author("llm"), catalog)
    assert committed.change.version == 2
    # The strict check is there for the clients that ask for it.
    with pytest.raises(VersionConflict):
        await apply_change(session, user.id, ops(knob), PAGE, catalog, expected_version=0)
    await session.refresh(live)
    assert live.version == 2


async def test_a_resent_apply_is_not_applied_twice(session: AsyncSession, catalog: Catalog) -> None:
    user, live = await new_live_patch(session, catalog)
    add = {"op": "add_module", "id": "cristallo-2", "type": "osc", "position": {"x": 0, "y": 0}}
    await apply_change(session, user.id, ops(add), PAGE, catalog, request_id="same")
    with pytest.raises(AlreadyApplied):
        await apply_change(session, user.id, ops(add), PAGE, catalog, request_id="same")
    await session.refresh(live)
    assert live.version == 1


async def test_one_live_patch_per_user(session: AsyncSession, catalog: Catalog) -> None:
    user, _ = await new_live_patch(session, catalog)
    with pytest.raises(LivePatchExists):
        await create_live_patch(session, user.id, base_patch(), catalog)
    # The partial unique index is the backstop for a caller that skips the check.
    with pytest.raises(IntegrityError):
        async with session.begin_nested():
            session.add(LivePatch(user_id=user.id, patch=base_patch().to_json(), version=0))
            await session.flush()


async def test_init_refuses_an_invalid_patch(session: AsyncSession, catalog: Catalog) -> None:
    user = await new_user(session)
    data = json.loads(BASE.read_text())
    del data["modules"][2]["params"]["cutoff"]
    with pytest.raises(OperationError, match="lacks parameter"):
        await create_live_patch(session, user.id, Patch.model_validate(data), catalog)


async def test_emails_are_lowercase_and_unique(session: AsyncSession) -> None:
    session.add(User(email="ada@example.com", password_hash="x", display_name="Ada"))
    await session.flush()
    for email in ("Ada@Example.com", "ada@example.com"):
        with pytest.raises(IntegrityError):
            async with session.begin_nested():
                session.add(User(email=email, password_hash="x", display_name="Ada"))
                await session.flush()
