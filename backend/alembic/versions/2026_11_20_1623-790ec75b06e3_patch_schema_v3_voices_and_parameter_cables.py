"""Patch schema v3: the keyboard has a Voices knob, cables can end on a parameter.

Data only, no DDL. Every stored patch becomes schema_version 3 and its keyboards get voices 1,
the one voice they played with: the live patches, the saved patches (graph and schema_version),
the moments (patch and schema_version) and the patches inside the history (replace_patch
operations, in ops and in inverse). Other operations need nothing: add_module fills missing
parameters with their defaults, and v2 had no cables into parameters.

The transforms are written here, not imported from the app: a migration must keep doing what
it did when the app code moves on. They mirror migrate_patch in app/patch/schema.py.

Downgrade writes v2 data back: keyboards lose their Voices knob (a polyphonic patch plays one
voice again) and cables into parameters are dropped, since v2 cannot hold them. In the history,
set_amount operations and connections with an amount are dropped, and a change that touched
them leaves the undo and redo stacks: undoing it in v2 would not give back what the user did.

Revision ID: 790ec75b06e3
Revises: 42a6ed867165
Create Date: 2026-11-20 16:23:15

"""

import uuid
from collections.abc import Callable, Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "790ec75b06e3"
down_revision: str | Sequence[str] | None = "42a6ed867165"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BATCH = 500

live_patch = sa.table(
    "live_patch", sa.column("id", sa.Uuid()), sa.column("patch", JSONB(none_as_null=True))
)
saved_patch = sa.table(
    "patch",
    sa.column("id", sa.Uuid()),
    sa.column("graph", JSONB(none_as_null=True)),
    sa.column("schema_version", sa.Integer()),
)
moment = sa.table(
    "moment",
    sa.column("id", sa.Uuid()),
    sa.column("patch", JSONB(none_as_null=True)),
    sa.column("schema_version", sa.Integer()),
)
patch_change = sa.table(
    "patch_change",
    sa.column("id", sa.Uuid()),
    sa.column("ops", JSONB(none_as_null=True)),
    sa.column("inverse", JSONB(none_as_null=True)),
    sa.column("stack", sa.Text()),
)

# The history rows with something to rewrite on the way up, and on the way down.
UP_OPS = '$[*] ? (@.op == "replace_patch")'
DOWN_OPS = (
    '$[*] ? (@.op == "replace_patch" || @.op == "set_amount"'
    ' || (@.op == "connect" && exists(@.amount)))'
)


def _patch_v3(data: Any) -> Any:
    if not isinstance(data, dict) or data.get("schema_version") != 2:
        return data
    migrated = {**data, "schema_version": 3}
    modules = data.get("modules")
    if isinstance(modules, list):
        migrated["modules"] = [_with_voices(m) for m in modules]
    return migrated


def _with_voices(module: Any) -> Any:
    if not isinstance(module, dict) or module.get("type") != "keyboard":
        return module
    params = module.get("params")
    if not isinstance(params, dict) or "voices" in params:
        return module
    return {**module, "params": {**params, "voices": 1}}


def _patch_v2(data: Any) -> Any:
    if not isinstance(data, dict) or data.get("schema_version") != 3:
        return data
    downgraded = {**data, "schema_version": 2}
    modules = data.get("modules")
    if isinstance(modules, list):
        downgraded["modules"] = [_without_voices(m) for m in modules]
    cables = data.get("cables")
    if isinstance(cables, list):
        downgraded["cables"] = [c for c in cables if not (isinstance(c, dict) and "amount" in c)]
    return downgraded


def _without_voices(module: Any) -> Any:
    if not isinstance(module, dict) or module.get("type") != "keyboard":
        return module
    params = module.get("params")
    if not isinstance(params, dict):
        return module
    return {**module, "params": {k: v for k, v in params.items() if k != "voices"}}


def _ops_v3(ops: list[Any]) -> tuple[list[Any], bool]:
    return [
        {**item, "patch": _patch_v3(item.get("patch"))}
        if isinstance(item, dict) and item.get("op") == "replace_patch"
        else item
        for item in ops
    ], False


def _touches_amount(item: Any) -> bool:
    if not isinstance(item, dict):
        return False
    return item.get("op") == "set_amount" or (item.get("op") == "connect" and "amount" in item)


def _ops_v2(ops: list[Any]) -> tuple[list[Any], bool]:
    out: list[Any] = []
    lossy = False
    for item in ops:
        if _touches_amount(item):
            lossy = True
            continue
        if isinstance(item, dict) and item.get("op") == "replace_patch":
            item = {**item, "patch": _patch_v2(item.get("patch"))}
        out.append(item)
    return out, lossy


def _batches(ids: list[uuid.UUID]) -> list[list[uuid.UUID]]:
    return [ids[i : i + BATCH] for i in range(0, len(ids), BATCH)]


def _rewrite_patches(conn: sa.Connection, change: Callable[[Any], Any], version: int) -> None:
    tables = (
        (live_patch, live_patch.c.patch),
        (saved_patch, saved_patch.c.graph),
        (moment, moment.c.patch),
    )
    for table, column in tables:
        stale = column["schema_version"].astext != str(version)
        ids = list(conn.scalars(sa.select(table.c.id).where(stale)))
        for batch in _batches(ids):
            for row_id, data in conn.execute(
                sa.select(table.c.id, column).where(table.c.id.in_(batch))
            ):
                values: dict[str, Any] = {column.name: change(data)}
                if table is not live_patch:
                    values["schema_version"] = version
                conn.execute(table.update().where(table.c.id == row_id).values(**values))
    # A row whose column disagrees with its patch: the patch is the truth.
    for table in (saved_patch, moment):
        conn.execute(
            table.update().where(table.c.schema_version != version).values(schema_version=version)
        )


def _rewrite_history(
    conn: sa.Connection, path: str, change: Callable[[list[Any]], tuple[list[Any], bool]]
) -> None:
    # The path is a constant of this file, never user data: written inline as a jsonpath.
    matches = sa.text(
        f"jsonb_path_exists(ops, '{path}'::jsonpath)"
        f" OR jsonb_path_exists(inverse, '{path}'::jsonpath)"
    )
    ids = list(conn.scalars(sa.select(patch_change.c.id).where(matches)))
    for batch in _batches(ids):
        rows = conn.execute(
            sa.select(patch_change.c.id, patch_change.c.ops, patch_change.c.inverse).where(
                patch_change.c.id.in_(batch)
            )
        )
        for row_id, ops, inverse in rows:
            new_ops, lossy_ops = change(ops)
            new_inverse, lossy_inverse = change(inverse)
            values: dict[str, Any] = {"ops": new_ops, "inverse": new_inverse}
            if lossy_ops or lossy_inverse:
                values["stack"] = None
            conn.execute(patch_change.update().where(patch_change.c.id == row_id).values(**values))


def upgrade() -> None:
    """Rewrites every stored patch and history patch to schema v3."""
    conn = op.get_bind()
    _rewrite_patches(conn, _patch_v3, 3)
    _rewrite_history(conn, UP_OPS, _ops_v3)


def downgrade() -> None:
    """Back to v2 data, without voices and cables into parameters: those are lost."""
    conn = op.get_bind()
    _rewrite_patches(conn, _patch_v2, 2)
    _rewrite_history(conn, DOWN_OPS, _ops_v2)
