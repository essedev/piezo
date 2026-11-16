"""The shared undo stack of the live patch on Postgres, mirroring history.test.ts.

One stack per patch for every client and author, coalescing of keyed edits, 500 steps, and
nothing kept in memory: every test reads the stacks back from the database.
"""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.catalog import Catalog
from app.patch import history as history_module
from app.patch.history import history_of
from app.patch.models import LivePatch
from app.patch.service import (
    Author,
    NothingToRedo,
    NothingToUndo,
    apply_change,
    redo_change,
    undo_change,
)
from app.users.models import User
from tests.test_live_patch import history, new_live_patch, ops

PAGE = Author("user", client="page:a")
OTHER_PAGE = Author("user", client="page:b")
LLM = Author("llm", client="mcp:x")
T0 = datetime(2026, 11, 16, 12, 0, tzinfo=UTC)
KEY = "param:prisma-1.cutoff"


def at(ms: int) -> datetime:
    return T0 + timedelta(milliseconds=ms)


async def cutoff(
    session: AsyncSession,
    user: User,
    catalog: Catalog,
    value: float,
    ms: int,
    author: Author = PAGE,
    key: str | None = KEY,
) -> None:
    op = {"op": "set_param", "module": "prisma-1", "param": "cutoff", "value": value}
    await apply_change(session, user.id, ops(op), author, catalog, coalesce_key=key, now=at(ms))


async def cutoff_of(session: AsyncSession, live: LivePatch) -> float:
    await session.refresh(live)
    value: float = live.patch["modules"][2]["params"]["cutoff"]
    return value


async def test_undo_and_redo_walk_the_steps(session: AsyncSession, catalog: Catalog) -> None:
    user, live = await new_live_patch(session, catalog)
    start = dict(live.patch)
    move = {"op": "move_module", "id": "cristallo-1", "position": {"x": 5, "y": 5}}
    await apply_change(session, user.id, ops(move), PAGE, catalog)
    await session.refresh(live)
    moved = dict(live.patch)

    undone = await undo_change(session, user.id, PAGE, catalog)
    await session.refresh(live)
    assert live.patch == start
    assert (undone.kind, undone.history.can_undo, undone.history.can_redo) == ("undo", False, True)
    redone = await redo_change(session, user.id, PAGE, catalog)
    await session.refresh(live)
    assert live.patch == moved
    assert (redone.kind, redone.history.can_undo, redone.history.can_redo) == ("redo", True, False)

    rows = await history(session, live)
    assert [(r.undoes, r.redoes) for r in rows] == [
        (None, None),
        (rows[0].id, None),
        (None, rows[0].id),
    ]
    assert live.version == 3


async def test_a_drag_is_one_step_undone_to_the_value_before(
    session: AsyncSession, catalog: Catalog
) -> None:
    user, live = await new_live_patch(session, catalog)
    before = await cutoff_of(session, live)
    for value, ms in ((700, 0), (900, 100), (1500, 200)):
        await cutoff(session, user, catalog, value, ms)
    assert await cutoff_of(session, live) == 1500
    # Every tick is its own version and history row, but one step on the stack.
    assert [r.stack for r in await history(session, live)] == ["undo", None, None]

    await undo_change(session, user.id, PAGE, catalog)
    assert await cutoff_of(session, live) == before
    assert not (await history_of(session, live)).can_undo
    await redo_change(session, user.id, PAGE, catalog)
    assert await cutoff_of(session, live) == 1500


async def test_coalescing_needs_key_author_client_time_and_nothing_between(
    session: AsyncSession, catalog: Catalog
) -> None:
    user, live = await new_live_patch(session, catalog)
    await cutoff(session, user, catalog, 700, 0)
    await cutoff(session, user, catalog, 800, 900)  # a pause of 800 ms or more
    await cutoff(session, user, catalog, 900, 1000, author=OTHER_PAGE)  # another client
    await cutoff(session, user, catalog, 950, 1100, author=Author("llm", client="page:b"))
    await cutoff(session, user, catalog, 1000, 1200, key="param:prisma-1.other")
    await cutoff(session, user, catalog, 1100, 1300, key=None)
    await cutoff(session, user, catalog, 1200, 1350)
    move = {"op": "move_module", "id": "prisma-1", "position": {"x": 0, "y": 0}}
    await apply_change(session, user.id, ops(move), PAGE, catalog, now=at(1400))
    await cutoff(session, user, catalog, 1300, 1450)  # something in between
    assert [r.stack for r in await history(session, live)] == ["undo"] * 9


async def test_a_new_change_clears_redo(session: AsyncSession, catalog: Catalog) -> None:
    user, live = await new_live_patch(session, catalog)
    await cutoff(session, user, catalog, 700, 0)
    await undo_change(session, user.id, PAGE, catalog, now=at(10))
    assert (await history_of(session, live)).can_redo
    await cutoff(session, user, catalog, 800, 9000)
    assert not (await history_of(session, live)).can_redo
    with pytest.raises(NothingToRedo):
        await redo_change(session, user.id, PAGE, catalog)


async def test_an_edit_right_after_an_undo_does_not_merge(
    session: AsyncSession, catalog: Catalog
) -> None:
    user, live = await new_live_patch(session, catalog)
    before = await cutoff_of(session, live)
    await cutoff(session, user, catalog, 700, 0)
    await cutoff(session, user, catalog, 900, 100)
    await undo_change(session, user.id, PAGE, catalog, now=at(150))
    await cutoff(session, user, catalog, 1000, 200)
    await undo_change(session, user.id, PAGE, catalog)
    assert await cutoff_of(session, live) == before


async def test_one_stack_for_every_client_and_author(
    session: AsyncSession, catalog: Catalog
) -> None:
    user, live = await new_live_patch(session, catalog)
    add = {"op": "add_module", "id": "cristallo-2", "type": "osc", "position": {"x": 0, "y": 0}}
    await cutoff(session, user, catalog, 700, 0)
    await apply_change(session, user.id, ops(add), LLM, catalog)
    # The page undoes what the LLM just added, then its own knob, then redoes both.
    await undo_change(session, user.id, OTHER_PAGE, catalog)
    await session.refresh(live)
    assert [m["id"] for m in live.patch["modules"]] == [
        "tastiera-1",
        "cristallo-1",
        "prisma-1",
        "altoparlante-1",
    ]
    await undo_change(session, user.id, OTHER_PAGE, catalog)
    assert await cutoff_of(session, live) == 1000
    with pytest.raises(NothingToUndo):
        await undo_change(session, user.id, PAGE, catalog)
    await redo_change(session, user.id, PAGE, catalog)
    await redo_change(session, user.id, LLM, catalog)
    await session.refresh(live)
    assert live.patch["modules"][-1]["id"] == "cristallo-2"
    assert await cutoff_of(session, live) == 700
    rows = await history(session, live)
    assert [(r.actor, r.client) for r in rows[2:]] == [
        ("user", "page:b"),
        ("user", "page:b"),
        ("user", "page:a"),
        ("llm", "mcp:x"),
    ]


async def test_replacing_the_patch_undoes_like_any_change(
    session: AsyncSession, catalog: Catalog
) -> None:
    user, live = await new_live_patch(session, catalog)
    start = dict(live.patch)
    empty = {
        "schema_version": 1,
        "modules": [],
        "cables": [],
        "layout": {"modules": {}, "cables": {}},
    }
    await apply_change(
        session, user.id, ops({"op": "replace_patch", "patch": empty}), PAGE, catalog
    )
    await undo_change(session, user.id, PAGE, catalog)
    await session.refresh(live)
    assert live.patch == start


async def test_the_stack_keeps_the_newest_steps(
    session: AsyncSession, catalog: Catalog, monkeypatch: pytest.MonkeyPatch
) -> None:
    # The cap is MAX_UNDO (500); a small one shows the same rule without 500 rows.
    monkeypatch.setattr(history_module, "MAX_UNDO", 3)
    user, live = await new_live_patch(session, catalog)
    for step in range(5):
        await cutoff(session, user, catalog, 100 + step, step * 1000)
    assert [r.stack for r in await history(session, live)] == [None, None, "undo", "undo", "undo"]
    for _ in range(3):
        await undo_change(session, user.id, PAGE, catalog)
    assert await cutoff_of(session, live) == 101
    with pytest.raises(NothingToUndo):
        await undo_change(session, user.id, PAGE, catalog)
    # Redo puts steps back on the undo stack, under the same cap.
    for _ in range(3):
        await redo_change(session, user.id, PAGE, catalog)
    assert await cutoff_of(session, live) == 104
    assert len([r for r in await history(session, live) if r.stack == "undo"]) == 3
