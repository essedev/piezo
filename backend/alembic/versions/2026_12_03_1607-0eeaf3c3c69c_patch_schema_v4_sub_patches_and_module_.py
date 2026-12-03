"""Patch schema v4: sub-patches (definitions and their instances) and module names.

Data only, no DDL. Every stored patch becomes schema_version 4, nothing else changes: sub-patches
and names are new in v4. The live patches, the saved patches (graph and schema_version), the
moments (patch and schema_version), the patches of the songs' tracks (in song.document and in
the copies of song_render.document) and the patches inside the history (replace_patch
operations, in ops and in inverse).

The transforms are written here, not imported from the app: a migration must keep doing what it
did when the app code moves on. They mirror migrate_patch in app/patch/schema.py.

Downgrade writes v3 data back: definitions, sub-patch instances with their cables and module
names are dropped, since v3 cannot hold them. In the history the operations that only v4 has
(set_definition, remove_definition, set_label, and any operation inside a definition) are
dropped, and a change that held them leaves the undo and redo stacks: undoing it in v3 would not
give back what the user did.

Revision ID: 0eeaf3c3c69c
Revises: fe8c18d53fc8
Create Date: 2026-12-03 16:07:05.269919

"""

import uuid
from collections.abc import Callable, Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "0eeaf3c3c69c"
down_revision: str | Sequence[str] | None = "fe8c18d53fc8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BATCH = 500
SUB_PREFIX = "sub:"
V4_ONLY = ("set_definition", "remove_definition", "set_label", "set_macro", "remove_macro")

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
song = sa.table("song", sa.column("id", sa.Uuid()), sa.column("document", JSONB()))
song_render = sa.table("song_render", sa.column("id", sa.Uuid()), sa.column("document", JSONB()))
patch_change = sa.table(
    "patch_change",
    sa.column("id", sa.Uuid()),
    sa.column("ops", JSONB(none_as_null=True)),
    sa.column("inverse", JSONB(none_as_null=True)),
    sa.column("stack", sa.Text()),
)

UP_OPS = '$[*] ? (@.op == "replace_patch")'
DOWN_OPS = (
    '$[*] ? (@.op == "replace_patch" || @.op == "set_definition" || @.op == "remove_definition"'
    ' || @.op == "set_label" || @.op == "set_macro" || @.op == "remove_macro"'
    ' || exists(@.definition) || (@.op == "add_module" && @.type like_regex "^sub:"))'
)


def _patch_v4(data: Any) -> Any:
    if not isinstance(data, dict) or data.get("schema_version") != 3:
        return data
    return {**data, "schema_version": 4}


def _patch_v3(data: Any) -> Any:
    if not isinstance(data, dict) or data.get("schema_version") != 4:
        return data
    found_modules = data.get("modules")
    modules: list[Any] = found_modules if isinstance(found_modules, list) else []
    gone = {
        m.get("id")
        for m in modules
        if isinstance(m, dict) and str(m.get("type", "")).startswith(SUB_PREFIX)
    }
    kept = [
        {k: v for k, v in m.items() if k != "label"} if isinstance(m, dict) else m
        for m in modules
        if not (isinstance(m, dict) and m.get("id") in gone)
    ]
    found_cables = data.get("cables")
    cables: list[Any] = found_cables if isinstance(found_cables, list) else []
    linked = [
        c
        for c in cables
        if not (
            isinstance(c, dict)
            and (c.get("from", {}).get("module") in gone or c.get("to", {}).get("module") in gone)
        )
    ]
    downgraded = {
        k: v for k, v in data.items() if k not in ("definitions", "macros", "scenes", "tempo")
    }
    downgraded.update(schema_version=3, modules=kept, cables=linked)
    layout = data.get("layout")
    if isinstance(layout, dict) and isinstance(layout.get("modules"), dict):
        positions = {k: v for k, v in layout["modules"].items() if k not in gone}
        downgraded["layout"] = {**layout, "modules": positions}
    return downgraded


def _song(document: Any, change: Callable[[Any], Any]) -> Any:
    if not isinstance(document, dict) or not isinstance(document.get("tracks"), list):
        return document
    tracks = [
        {**t, "patch": change(t.get("patch"))} if isinstance(t, dict) else t
        for t in document["tracks"]
    ]
    return {**document, "tracks": tracks}


def _ops_v4(ops: list[Any]) -> tuple[list[Any], bool]:
    return [
        {**item, "patch": _patch_v4(item.get("patch"))}
        if isinstance(item, dict) and item.get("op") == "replace_patch"
        else item
        for item in ops
    ], False


def _v4_only(item: Any) -> bool:
    if not isinstance(item, dict):
        return False
    return (
        item.get("op") in V4_ONLY
        or "definition" in item
        or (item.get("op") == "add_module" and str(item.get("type", "")).startswith(SUB_PREFIX))
    )


def _ops_v3(ops: list[Any]) -> tuple[list[Any], bool]:
    out: list[Any] = []
    lossy = False
    for item in ops:
        if _v4_only(item):
            lossy = True
            continue
        if isinstance(item, dict) and item.get("op") == "replace_patch":
            item = {**item, "patch": _patch_v3(item.get("patch"))}
        if isinstance(item, dict) and item.get("op") == "add_module" and "label" in item:
            item = {k: v for k, v in item.items() if k != "label"}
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
    for table in (saved_patch, moment):
        conn.execute(
            table.update().where(table.c.schema_version != version).values(schema_version=version)
        )
    for table in (song, song_render):
        ids = list(conn.scalars(sa.select(table.c.id)))
        for batch in _batches(ids):
            for row_id, document in conn.execute(
                sa.select(table.c.id, table.c.document).where(table.c.id.in_(batch))
            ):
                conn.execute(
                    table.update()
                    .where(table.c.id == row_id)
                    .values(document=_song(document, change))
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
    """Rewrites every stored patch and history patch to schema v4."""
    conn = op.get_bind()
    _rewrite_patches(conn, _patch_v4, 4)
    _rewrite_history(conn, UP_OPS, _ops_v4)


def downgrade() -> None:
    """Back to v3 data, without sub-patches and names: those are lost."""
    conn = op.get_bind()
    _rewrite_patches(conn, _patch_v3, 3)
    _rewrite_history(conn, DOWN_OPS, _ops_v3)
