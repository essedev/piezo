"""The data migration to patch schema v4 on real Postgres: v3 rows in, v4 rows out, and back.

Up, every stored patch only changes its version, songs' track patches included. Down, what v3
cannot hold goes: definitions, sub-patch instances with their cables, module names, and the
history operations only v4 has, whose changes leave the undo stack.
"""

import asyncio
import copy
import json
import uuid
from typing import Any

from alembic import command
from sqlalchemy import URL, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.engine.catalog import Catalog
from app.patch.schema import Patch, patch_errors
from tests.conftest import alembic_config, recreate_database, server_url
from tests.test_migration_patch_v3 import BASE, _rows, _seed, moved

BEFORE = "fe8c18d53fc8"
AFTER = "0eeaf3c3c69c"


def at(version: int) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(BASE.read_text())
    data["schema_version"] = version
    return data


def song_of(patch: dict[str, Any]) -> dict[str, Any]:
    return {"schema_version": 1, "tempo_bpm": 120, "tracks": [{"id": "a", "patch": patch}]}


async def _add_song(url: URL, document: dict[str, Any]) -> None:
    engine = create_async_engine(url)
    try:
        async with engine.begin() as conn:
            user = (await conn.execute(text('SELECT id FROM "user"'))).scalar_one()
            await conn.execute(
                text(
                    "INSERT INTO song (id, user_id, title, document, schema_version, version)"
                    " VALUES (:id, :user, 'Brano', CAST(:doc AS jsonb), 1, 1)"
                ),
                {"id": uuid.uuid4(), "user": user, "doc": json.dumps(document)},
            )
    finally:
        await engine.dispose()


async def _song_patch(url: URL) -> Any:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            document = (await conn.execute(text("SELECT document FROM song"))).scalar_one()
    finally:
        await engine.dispose()
    return document["tracks"][0]["patch"]


def with_sub_patch(patch: dict[str, Any]) -> dict[str, Any]:
    """The patch with a named module, a definition and an instance cabled to the output."""
    out = copy.deepcopy(patch)
    out["modules"][1]["label"] = "Voce"
    out["modules"].append({"id": "filo-1", "type": "sub:filo", "params": {}})
    out["layout"]["modules"]["filo-1"] = {"x": 800, "y": 0}
    out["cables"].append(
        {"from": {"module": "filo-1", "port": "fuori"}, "to": {"module": "prisma-1", "port": "in"}}
    )
    out["definitions"] = {
        "filo": {
            "name": "Filo",
            "patch": {
                "modules": [
                    {"id": "dentro", "type": "inlet", "params": {}},
                    {"id": "fuori", "type": "outlet", "params": {}},
                ],
                "cables": [
                    {
                        "from": {"module": "dentro", "port": "out"},
                        "to": {"module": "fuori", "port": "in"},
                    }
                ],
                "layout": {"modules": {"dentro": {"x": 0, "y": 0}, "fuori": {"x": 260, "y": 0}}},
            },
        }
    }
    return out


def test_upgrade_only_changes_the_version(catalog: Catalog) -> None:
    url = recreate_database(f"{server_url().database}_test_patch_v4")
    config = alembic_config(url)
    command.upgrade(config, BEFORE)
    old = at(3)
    replace = {
        "ops": [{"op": "replace_patch", "patch": moved(old)}],
        "inverse": [{"op": "replace_patch", "patch": old}],
    }
    asyncio.run(_seed(url, old, [replace]))
    asyncio.run(_add_song(url, song_of(old)))

    command.upgrade(config, AFTER)
    after = asyncio.run(_rows(url))
    assert after["live"] == [at(4)]
    assert patch_errors(Patch.model_validate(after["live"][0]), catalog) == []
    assert after["saved"] == [(at(4), 4)]
    assert after["moments"] == [(at(4), 4)]
    assert after["history"][0]["ops"] == [{"op": "replace_patch", "patch": moved(at(4))}]
    assert after["history"][0]["inverse"] == [{"op": "replace_patch", "patch": at(4)}]
    assert asyncio.run(_song_patch(url)) == at(4)


def test_downgrade_drops_what_v3_cannot_hold(catalog: Catalog) -> None:
    url = recreate_database(f"{server_url().database}_test_patch_v4_down")
    config = alembic_config(url)
    command.upgrade(config, AFTER)
    rich = with_sub_patch(at(4))
    assert patch_errors(Patch.model_validate(rich), catalog) == []
    named = {
        "ops": [{"op": "set_label", "module": "cristallo-1", "label": "Voce"}],
        "inverse": [{"op": "set_label", "module": "cristallo-1", "label": None}],
    }
    plain = {
        "ops": [{"op": "move_module", "id": "tastiera-1", "position": {"x": -400, "y": 0}}],
        "inverse": [{"op": "move_module", "id": "tastiera-1", "position": {"x": -260, "y": 0}}],
    }
    asyncio.run(_seed(url, rich, [named, plain]))
    asyncio.run(_add_song(url, song_of(rich)))

    command.downgrade(config, BEFORE)
    down = asyncio.run(_rows(url))
    assert down["live"] == [at(3)]
    assert down["saved"] == [(at(3), 3)]
    assert asyncio.run(_song_patch(url)) == at(3)
    assert down["history"][0] == {"ops": [], "inverse": [], "stack": None}
    assert down["history"][1] == {**plain, "stack": "undo"}
