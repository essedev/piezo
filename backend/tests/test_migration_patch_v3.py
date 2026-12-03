"""The data migration to patch schema v3 on real Postgres: v2 rows in, v3 rows out, and back.

Rows are written as the previous revision left them (v2 patches: keyboards without Voices),
then upgraded; the app must read every one of them. Downgrade drops what v2 cannot hold (the
Voices knob, cables into parameters and their history) and leaves data the v2 code accepts.
"""

import asyncio
import copy
import json
import uuid
from pathlib import Path
from typing import Any

from alembic import command
from sqlalchemy import URL, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.engine.catalog import Catalog
from app.patch.operation_models import OPERATIONS
from app.patch.schema import Patch, patch_errors
from tests.conftest import alembic_config, recreate_database, server_url

BEFORE = "42a6ed867165"
# The revision of this migration: the later ones move the schema on.
AFTER = "790ec75b06e3"
BASE = Path(__file__).resolve().parents[2] / "contracts" / "patches" / "base.json"
MOD = {
    "from": {"module": "tastiera-1", "port": "velocity"},
    "to": {"module": "prisma-1", "port": "cutoff"},
}


def v3_base() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(BASE.read_text())
    data["schema_version"] = 3
    return data


def v2(patch: dict[str, Any]) -> dict[str, Any]:
    old = copy.deepcopy(patch)
    old["schema_version"] = 2
    for module in old["modules"]:
        module["params"].pop("voices", None)
    return old


def moved(patch: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(patch)
    out["layout"]["modules"]["tastiera-1"] = {"x": -400, "y": 0}
    return out


async def _seed(url: URL, patch: dict[str, Any], history: list[dict[str, Any]]) -> None:
    engine = create_async_engine(url)
    user_id, live_id = uuid.uuid4(), uuid.uuid4()
    version = patch["schema_version"]
    try:
        async with engine.begin() as conn:
            await conn.execute(
                text(
                    'INSERT INTO "user" (id, email, password_hash, display_name)'
                    " VALUES (:id, :email, 'not-a-hash', 'V')"
                ),
                {"id": user_id, "email": f"{user_id}@example.com"},
            )
            await conn.execute(
                text(
                    "INSERT INTO live_patch (id, user_id, patch, version)"
                    " VALUES (:id, :user, CAST(:patch AS jsonb), :version)"
                ),
                {"id": live_id, "user": user_id, "patch": json.dumps(patch), "version": 9},
            )
            for index, row in enumerate(history, start=1):
                await conn.execute(
                    text(
                        "INSERT INTO patch_change"
                        " (id, live_patch_id, user_id, version, actor, ops, inverse, stack)"
                        " VALUES (:id, :live, :user, :version, 'user', CAST(:ops AS jsonb),"
                        " CAST(:inverse AS jsonb), 'undo')"
                    ),
                    {
                        "id": uuid.uuid4(),
                        "live": live_id,
                        "user": user_id,
                        "version": index,
                        "ops": json.dumps(row["ops"]),
                        "inverse": json.dumps(row["inverse"]),
                    },
                )
            await conn.execute(
                text(
                    "INSERT INTO patch (id, user_id, name, graph, schema_version, origin)"
                    " VALUES (:id, :user, 'Salvata', CAST(:graph AS jsonb), :version, 'user')"
                ),
                {
                    "id": uuid.uuid4(),
                    "user": user_id,
                    "graph": json.dumps(patch),
                    "version": version,
                },
            )
            await conn.execute(
                text(
                    "INSERT INTO moment (id, user_id, patch, schema_version, notes, duration_s)"
                    " VALUES (:id, :user, CAST(:patch AS jsonb), :version, '[]', 2)"
                ),
                {
                    "id": uuid.uuid4(),
                    "user": user_id,
                    "patch": json.dumps(patch),
                    "version": version,
                },
            )
    finally:
        await engine.dispose()


async def _rows(url: URL) -> dict[str, Any]:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            live = (await conn.execute(text("SELECT patch FROM live_patch"))).scalars().all()
            saved = (await conn.execute(text("SELECT graph, schema_version FROM patch"))).all()
            moments = (await conn.execute(text("SELECT patch, schema_version FROM moment"))).all()
            history = (
                await conn.execute(
                    text("SELECT version, ops, inverse, stack FROM patch_change ORDER BY version")
                )
            ).all()
    finally:
        await engine.dispose()
    return {
        "live": list(live),
        "saved": [tuple(r) for r in saved],
        "moments": [tuple(r) for r in moments],
        "history": [{"ops": o, "inverse": i, "stack": s} for _, o, i, s in history],
    }


def test_upgrade_gives_keyboards_one_voice_everywhere(catalog: Catalog) -> None:
    url = recreate_database(f"{server_url().database}_test_patch_v3")
    config = alembic_config(url)
    command.upgrade(config, BEFORE)
    old = v2(v3_base())
    replace = {
        "ops": [{"op": "replace_patch", "patch": v2(moved(v3_base()))}],
        "inverse": [{"op": "replace_patch", "patch": old}],
    }
    asyncio.run(_seed(url, old, [replace]))

    command.upgrade(config, AFTER)
    after = asyncio.run(_rows(url))
    assert after["live"] == [v3_base()]
    assert patch_errors(Patch.model_validate(after["live"][0]), catalog) == []
    assert after["saved"] == [(v3_base(), 3)]
    assert after["moments"] == [(v3_base(), 3)]
    assert after["history"] == [
        {
            "ops": [{"op": "replace_patch", "patch": moved(v3_base())}],
            "inverse": [{"op": "replace_patch", "patch": v3_base()}],
            "stack": "undo",
        }
    ]
    OPERATIONS.validate_python(after["history"][0]["ops"])


def test_downgrade_drops_what_v2_cannot_hold() -> None:
    url = recreate_database(f"{server_url().database}_test_patch_v3_down")
    config = alembic_config(url)
    command.upgrade(config, AFTER)
    poly = v3_base()
    poly["modules"][0]["params"]["voices"] = 6
    poly["cables"].append({**MOD, "amount": 0.5})
    plain_move = {
        "ops": [{"op": "move_module", "id": "prisma-1", "position": {"x": 1, "y": 2}}],
        "inverse": [{"op": "move_module", "id": "prisma-1", "position": {"x": 260.5, "y": -40}}],
    }
    plug = {
        "ops": [{"op": "connect", **MOD, "amount": 0.25}],
        "inverse": [{"op": "disconnect", **MOD}],
    }
    deepen = {
        "ops": [{"op": "set_amount", **MOD, "amount": 0.5}],
        "inverse": [{"op": "set_amount", **MOD, "amount": 0.25}],
    }
    asyncio.run(_seed(url, poly, [plain_move, plug, deepen]))

    command.downgrade(config, BEFORE)
    down = asyncio.run(_rows(url))
    assert down["live"] == [v2(v3_base())]
    assert down["saved"] == [(v2(v3_base()), 2)]
    assert down["moments"] == [(v2(v3_base()), 2)]
    assert down["history"][0] == {**plain_move, "stack": "undo"}
    # Undoing these in v2 would not give back what the user did: off the stacks.
    assert down["history"][1] == {
        "ops": [],
        "inverse": [{"op": "disconnect", **MOD}],
        "stack": None,
    }
    assert down["history"][2] == {"ops": [], "inverse": [], "stack": None}
