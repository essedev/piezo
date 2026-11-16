"""Patch schema v2: a cable's color comes from its signal, the patch no longer stores it.

Data only, no DDL. Every stored patch drops layout.cables and becomes schema_version 2: the
live patches, the saved patches (graph and schema_version) and the patches inside the history
(replace_patch operations, in ops and in inverse). The history keeps every row, so versions,
authors and the undo links stay as they were, but its operations lose what v2 no longer has:
connect loses its color, set_cable_color is dropped. A change that only recolored a cable is
left with no operations: it leaves the undo and redo stacks, because undoing it would change
nothing and the user would see an undo that does nothing. Without this rewrite the backend
could not read the old history at all (strict operation models), so undo, redo and
get_history would fail on it.

The transforms are written here, not imported from the app: a migration must keep doing what
it did when the app code moves on. They mirror migrate_patch in app/patch/schema.py.

Downgrade writes v1 data back with colors by position (cable index modulo 6), which v1 accepts:
the colors chosen before are lost, and the recolorings dropped from the history do not return.

Revision ID: 4169556093b0
Revises: 67d90144ac91
Create Date: 2026-11-16 22:02:53.416474

"""

import uuid
from collections.abc import Callable, Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "4169556093b0"
down_revision: str | Sequence[str] | None = "67d90144ac91"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

V1_COLORS = 6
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
patch_change = sa.table(
    "patch_change",
    sa.column("id", sa.Uuid()),
    sa.column("ops", JSONB(none_as_null=True)),
    sa.column("inverse", JSONB(none_as_null=True)),
    sa.column("stack", sa.Text()),
)

# The history rows with something to rewrite on the way up, and on the way down.
UP_OPS = (
    '$[*] ? (@.op == "set_cable_color" || @.op == "replace_patch"'
    ' || (@.op == "connect" && exists(@.color)))'
)
DOWN_OPS = '$[*] ? (@.op == "replace_patch")'


def _patch_v2(data: Any) -> Any:
    if not isinstance(data, dict) or data.get("schema_version") != 1:
        return data
    migrated = {**data, "schema_version": 2}
    layout = data.get("layout")
    if isinstance(layout, dict):
        migrated["layout"] = {k: v for k, v in layout.items() if k != "cables"}
    return migrated


def _cable_key(cable: dict[str, Any]) -> str:
    a, b = cable["from"], cable["to"]
    return f"{a['module']}.{a['port']}>{b['module']}.{b['port']}"


def _patch_v1(data: Any) -> Any:
    if not isinstance(data, dict) or data.get("schema_version") != 2:
        return data
    layout = data.get("layout")
    layout = layout if isinstance(layout, dict) else {}
    colors = {_cable_key(c): i % V1_COLORS for i, c in enumerate(data.get("cables", []))}
    return {**data, "schema_version": 1, "layout": {**layout, "cables": colors}}


def _ops_v2(ops: list[Any]) -> list[Any]:
    out: list[Any] = []
    for item in ops:
        kind = item.get("op") if isinstance(item, dict) else None
        if kind == "set_cable_color":
            continue
        if kind == "connect":
            item = {k: v for k, v in item.items() if k != "color"}
        elif kind == "replace_patch":
            item = {**item, "patch": _patch_v2(item.get("patch"))}
        out.append(item)
    return out


def _ops_v1(ops: list[Any]) -> list[Any]:
    return [
        {**item, "patch": _patch_v1(item.get("patch"))}
        if isinstance(item, dict) and item.get("op") == "replace_patch"
        else item
        for item in ops
    ]


def _batches(ids: list[uuid.UUID]) -> list[list[uuid.UUID]]:
    return [ids[i : i + BATCH] for i in range(0, len(ids), BATCH)]


def _rewrite_patches(conn: sa.Connection, change: Callable[[Any], Any], version: int) -> None:
    for table, column in ((live_patch, live_patch.c.patch), (saved_patch, saved_patch.c.graph)):
        stale = column["schema_version"].astext != str(version)
        ids = list(conn.scalars(sa.select(table.c.id).where(stale)))
        for batch in _batches(ids):
            for row_id, data in conn.execute(
                sa.select(table.c.id, column).where(table.c.id.in_(batch))
            ):
                values: dict[str, Any] = {column.name: change(data)}
                if table is saved_patch:
                    values["schema_version"] = version
                conn.execute(table.update().where(table.c.id == row_id).values(**values))
    # A saved patch whose column disagrees with its graph: the graph is the truth.
    conn.execute(
        saved_patch.update()
        .where(saved_patch.c.schema_version != version)
        .values(schema_version=version)
    )


def _rewrite_history(
    conn: sa.Connection, path: str, change: Callable[[list[Any]], list[Any]], unstack: bool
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
            values: dict[str, Any] = {"ops": change(ops), "inverse": change(inverse)}
            if unstack and not values["ops"] and not values["inverse"]:
                values["stack"] = None
            conn.execute(patch_change.update().where(patch_change.c.id == row_id).values(**values))


def upgrade() -> None:
    """Rewrites every stored patch and history operation to schema v2."""
    conn = op.get_bind()
    _rewrite_patches(conn, _patch_v2, 2)
    _rewrite_history(conn, UP_OPS, _ops_v2, unstack=True)


def downgrade() -> None:
    """Back to v1 data, with colors by position: the chosen ones are not recoverable."""
    conn = op.get_bind()
    _rewrite_patches(conn, _patch_v1, 1)
    _rewrite_history(conn, DOWN_OPS, _ops_v1, unstack=False)
