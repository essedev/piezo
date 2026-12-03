"""The data migration to patch schema v2 on real Postgres: v1 rows in, v2 rows out.

Rows are written as the previous revision left them (v1 patches with cable colors, history with
colors and recolorings), then upgraded; the app must then read them and undo through the old
history. Downgrade gives back v1 data that the previous code accepts.
"""

import asyncio
import copy
import json
import uuid
from pathlib import Path
from typing import Any

from alembic import command
from sqlalchemy import URL, select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.engine.catalog import Catalog
from app.patch.models import LivePatch
from app.patch.operation_models import OPERATIONS
from app.patch.schema import Patch, patch_errors
from app.patch.service import Author, undo_change
from tests.conftest import alembic_config, recreate_database, server_url

BEFORE = "67d90144ac91"
V2 = "4169556093b0"
BASE = Path(__file__).resolve().parents[2] / "contracts" / "patches" / "base.json"
GATE = {
    "from": {"module": "tastiera-1", "port": "gate"},
    "to": {"module": "prisma-1", "port": "cutoff_cv"},
}
GATE_KEY = "tastiera-1.gate>prisma-1.cutoff_cv"
COLORS = {
    "cristallo-1.out>prisma-1.in": 3,
    "prisma-1.out>altoparlante-1.left": 4,
    "prisma-1.out>altoparlante-1.right": 4,
}


def v2_base() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(BASE.read_text())
    data["schema_version"] = 2
    for module in data["modules"]:
        module["params"].pop("voices", None)
    return data


def current(patch: dict[str, Any]) -> dict[str, Any]:
    """The v2 patch at the current schema: v3's one voice, nothing more since."""
    return {**v3(patch), "schema_version": 4}


def v3(patch: dict[str, Any]) -> dict[str, Any]:
    """The v2 patch as the v3 migration leaves it: the keyboard plays one voice."""
    new = copy.deepcopy(patch)
    new["schema_version"] = 3
    for module in new["modules"]:
        if module["type"] == "keyboard":
            module["params"]["voices"] = 1
    return new


def v1(patch: dict[str, Any], colors: dict[str, int]) -> dict[str, Any]:
    old = copy.deepcopy(patch)
    old["schema_version"] = 1
    old["layout"]["cables"] = colors
    return old


def with_gate(patch: dict[str, Any], x: float = 0) -> dict[str, Any]:
    out = copy.deepcopy(patch)
    out["cables"].append(copy.deepcopy(GATE))
    out["layout"]["modules"]["tastiera-1"] = {"x": x, "y": 0}
    return out


# The live patch went: base, + gate cable (v1), gate recolored (v2), tastiera moved by a
# replace_patch (v3). A removal stays off the stacks with colors in its inverse (v4 is not a
# step of this patch, only a row to rewrite).
BEFORE_REPLACE = with_gate(v2_base())
AFTER_REPLACE = with_gate(v2_base(), x=-400)
ROWS: list[dict[str, Any]] = [
    {
        "version": 1,
        "stack": "undo",
        "ops": [{"op": "connect", **GATE, "color": 5}],
        "inverse": [{"op": "disconnect", **GATE}],
    },
    {
        "version": 2,
        "stack": "undo",
        "ops": [{"op": "set_cable_color", **GATE, "color": 2}],
        "inverse": [{"op": "set_cable_color", **GATE, "color": 5}],
    },
    {
        "version": 3,
        "stack": "undo",
        "ops": [{"op": "replace_patch", "patch": v1(AFTER_REPLACE, {**COLORS, GATE_KEY: 2})}],
        "inverse": [{"op": "replace_patch", "patch": v1(BEFORE_REPLACE, {**COLORS, GATE_KEY: 2})}],
    },
    {
        "version": 4,
        "stack": None,
        "ops": [{"op": "remove_module", "id": "prisma-1"}],
        "inverse": [
            {
                "op": "add_module",
                "id": "prisma-1",
                "type": "ladder",
                "position": {"x": 0, "y": 0},
                "index": 2,
            },
            {"op": "connect", **GATE, "color": 2, "index": 3},
        ],
    },
]


async def _seed(url: URL) -> uuid.UUID:
    engine = create_async_engine(url)
    user_id, live_id = uuid.uuid4(), uuid.uuid4()
    try:
        async with engine.begin() as conn:
            await conn.execute(
                text(
                    'INSERT INTO "user" (id, email, password_hash, display_name)'
                    " VALUES (:id, 'v1@example.com', 'not-a-hash', 'V1')"
                ),
                {"id": user_id},
            )
            await conn.execute(
                text(
                    "INSERT INTO live_patch (id, user_id, patch, version)"
                    " VALUES (:id, :user, CAST(:patch AS jsonb), 4)"
                ),
                {
                    "id": live_id,
                    "user": user_id,
                    "patch": json.dumps(v1(AFTER_REPLACE, {**COLORS, GATE_KEY: 2})),
                },
            )
            for row in ROWS:
                await conn.execute(
                    text(
                        "INSERT INTO patch_change"
                        " (id, live_patch_id, user_id, version, actor, ops, inverse, stack)"
                        " VALUES (:id, :live, :user, :version, 'user', CAST(:ops AS jsonb),"
                        " CAST(:inverse AS jsonb), :stack)"
                    ),
                    {
                        "id": uuid.uuid4(),
                        "live": live_id,
                        "user": user_id,
                        "version": row["version"],
                        "ops": json.dumps(row["ops"]),
                        "inverse": json.dumps(row["inverse"]),
                        "stack": row["stack"],
                    },
                )
            await conn.execute(
                text(
                    "INSERT INTO patch (id, user_id, name, graph, schema_version, origin)"
                    " VALUES (:id, :user, 'Vecchia', CAST(:graph AS jsonb), 1, 'user')"
                ),
                {"id": uuid.uuid4(), "user": user_id, "graph": json.dumps(v1(v2_base(), COLORS))},
            )
    finally:
        await engine.dispose()
    return user_id


async def _rows(url: URL) -> dict[str, Any]:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            live = (await conn.execute(text("SELECT patch FROM live_patch"))).scalar_one()
            saved = (await conn.execute(text("SELECT graph, schema_version FROM patch"))).one()
            history = (
                await conn.execute(
                    text("SELECT version, ops, inverse, stack FROM patch_change ORDER BY version")
                )
            ).all()
    finally:
        await engine.dispose()
    return {
        "live": live,
        "saved": (saved[0], saved[1]),
        "history": {v: {"ops": o, "inverse": i, "stack": s} for v, o, i, s in history},
    }


async def _undo_through_old_history(url: URL, user_id: uuid.UUID, catalog: Catalog) -> None:
    engine = create_async_engine(url)
    try:
        async with AsyncSession(engine, expire_on_commit=False) as session:
            page = Author("user", client="page:a")
            await undo_change(session, user_id, page, catalog)  # the replace_patch, now v4
            live = await session.scalar(select(LivePatch))
            assert live is not None
            assert live.patch == current(BEFORE_REPLACE)
            # The recoloring is off the stack: the next undo removes the gate cable.
            await undo_change(session, user_id, page, catalog)
            await session.refresh(live)
            unplugged = current(BEFORE_REPLACE)
            unplugged["cables"] = v2_base()["cables"]
            assert live.patch == unplugged
            await session.rollback()
    finally:
        await engine.dispose()


def test_upgrade_rewrites_v1_data_and_downgrade_restores_it(catalog: Catalog) -> None:
    url = recreate_database(f"{server_url().database}_test_patch_v2")
    config = alembic_config(url)
    command.upgrade(config, BEFORE)
    user_id = asyncio.run(_seed(url))

    command.upgrade(config, V2)
    after = asyncio.run(_rows(url))
    assert after["live"] == AFTER_REPLACE
    assert patch_errors(Patch.model_validate(after["live"]), catalog) == []
    assert after["saved"] == (v2_base(), 2)
    history = after["history"]
    assert history[1] == {
        "ops": [{"op": "connect", **GATE}],
        "inverse": [{"op": "disconnect", **GATE}],
        "stack": "undo",
    }
    # Only a recoloring: nothing left to apply, so it leaves the stack.
    assert history[2] == {"ops": [], "inverse": [], "stack": None}
    assert history[3]["ops"] == [{"op": "replace_patch", "patch": AFTER_REPLACE}]
    assert history[3]["inverse"] == [{"op": "replace_patch", "patch": BEFORE_REPLACE}]
    assert history[4]["inverse"][1] == {"op": "connect", **GATE, "index": 3}
    for row in history.values():
        OPERATIONS.validate_python(row["ops"])
        OPERATIONS.validate_python(row["inverse"])

    command.downgrade(config, BEFORE)
    down = asyncio.run(_rows(url))
    # Colors by position: valid v1, though not the ones chosen before the upgrade.
    gate_colors = {**{k: i for i, k in enumerate(COLORS)}, GATE_KEY: 3}
    assert down["live"] == v1(AFTER_REPLACE, gate_colors)
    assert down["saved"] == (v1(v2_base(), {k: i for i, k in enumerate(COLORS)}), 1)
    assert down["history"][3]["inverse"] == [
        {"op": "replace_patch", "patch": v1(BEFORE_REPLACE, gate_colors)}
    ]
    assert down["history"][1]["ops"] == [{"op": "connect", **GATE}]

    command.upgrade(config, V2)
    assert asyncio.run(_rows(url))["live"] == AFTER_REPLACE
    # On to the current schema, the old history still undoes.
    command.upgrade(config, "head")
    assert asyncio.run(_rows(url))["live"] == current(AFTER_REPLACE)
    asyncio.run(_undo_through_old_history(url, user_id, catalog))
