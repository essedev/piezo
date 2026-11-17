"""Patch v2: the single contract between engine, UI, backend and LLM.

Mirrors engine/bindings/js/patch.ts: same shape, same helpers, same messages. A change here is
a change of schema: it bumps schema_version and moves engine, frontend and backend together.
"""

import math
import re
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.engine.catalog import Catalog, ModuleSpec
from app.patch.js_number import js_number

PATCH_SCHEMA_VERSION = 2

# Lowercase ASCII: the same order in every language, which the engine relies on (ranks).
# Always used with fullmatch: Python's `$` would also accept a trailing newline.
MODULE_ID = re.compile(r"[a-z][a-z0-9_-]{0,63}")


class StrictModel(BaseModel):
    """Base of the patch models: no coercion, no unknown keys, immutable."""

    model_config = ConfigDict(
        strict=True,
        extra="forbid",
        frozen=True,
        validate_by_name=True,
        validate_by_alias=True,
        serialize_by_alias=True,
    )


class PortRef(StrictModel):
    """A jack: module id and port id."""

    module: str
    port: str


class PatchModule(StrictModel):
    """A module instance with all its parameter values."""

    id: str
    type: str
    params: dict[str, float]


class Cable(StrictModel):
    """A cable from an output to an input."""

    from_: PortRef = Field(alias="from")
    to: PortRef


class Position(StrictModel):
    """Where a module sits on the canvas."""

    x: float
    y: float


class Layout(StrictModel):
    """Module positions: never part of the sound. Cable colors come from the signal kind."""

    modules: dict[str, Position]


def migrate_patch(data: object) -> object:
    """An older patch brought up to the current schema, as plain JSON; anything else unchanged.

    v1 -> v2 drops layout.cables: cable colors were a user choice in v1 and are now derived from
    the signal kind of the source output. Mirrors migratePatch in TypeScript; the shared cases
    in contracts/migrations keep the two aligned.
    """
    if not isinstance(data, dict) or not _is_version(data.get("schema_version"), 1):
        return data
    migrated = {**data, "schema_version": 2}
    layout = data.get("layout")
    if isinstance(layout, dict):
        migrated["layout"] = {k: v for k, v in layout.items() if k != "cables"}
    return migrated


def _is_version(value: object, version: int) -> bool:
    # As JavaScript's ===: 1.0 is 1, true is not.
    return not isinstance(value, bool) and isinstance(value, int | float) and value == version


class Patch(StrictModel):
    """A whole patch: the sound (modules, cables) and its layout.

    Validating older data migrates it first (migrate_patch), wherever it comes from: a client,
    a saved patch, an operation in the history.
    """

    schema_version: Literal[2]
    modules: list[PatchModule]
    cables: list[Cable]
    layout: Layout

    @model_validator(mode="before")
    @classmethod
    def _migrate(cls, data: object) -> object:
        return migrate_patch(data)

    def to_json(self) -> dict[str, Any]:
        """The patch as plain JSON data, as stored in JSONB and sent to clients."""
        return self.model_dump(mode="json")


def empty_patch() -> Patch:
    """A patch with nothing in it: where a new patch starts."""
    return Patch.model_validate(
        {
            "schema_version": PATCH_SCHEMA_VERSION,
            "modules": [],
            "cables": [],
            "layout": {"modules": {}},
        }
    )


class CableEnds(Protocol):
    """Anything with the two ends of a cable: a cable or a cable operation."""

    @property
    def from_(self) -> PortRef: ...

    @property
    def to(self) -> PortRef: ...


def cable_key(cable: CableEnds) -> str:
    """The id of a cable: its two ends, as "module.port>module.port"."""
    return f"{cable.from_.module}.{cable.from_.port}>{cable.to.module}.{cable.to.port}"


def with_all_params(module: PatchModule, catalog: Catalog) -> PatchModule:
    """The module with every catalog parameter, in catalog order, defaults where missing."""
    spec = catalog.module(module.type)
    params = {p.id: module.params.get(p.id, p.default) for p in (spec.params if spec else [])}
    return module.model_copy(update={"params": params})


def sound_errors(modules: list[PatchModule], cables: list[Cable], catalog: Catalog) -> list[str]:
    """Every problem in the sound part, as readable sentences; empty when it is valid."""
    errors: list[str] = []
    specs: dict[str, ModuleSpec] = {}
    for m in modules:
        if not MODULE_ID.fullmatch(m.id):
            errors.append(f'invalid module id "{m.id}"')
        if m.id in specs:
            errors.append(f'duplicate module id "{m.id}"')
        spec = catalog.module(m.type)
        if spec is None:
            errors.append(f'module "{m.id}" has unknown type "{m.type}"')
            continue
        specs[m.id] = spec
        for param, value in m.params.items():
            p = spec.param(param)
            if p is None:
                errors.append(f'module "{m.id}" has no parameter "{param}"')
            elif not math.isfinite(value) or value < p.min or value > p.max:
                errors.append(
                    f'parameter "{m.id}.{param}" is {js_number(value)}, '
                    f"outside {js_number(p.min)}..{js_number(p.max)}"
                )
    seen: set[str] = set()
    for cable in cables:
        key = cable_key(cable)
        if key in seen:
            errors.append(f"duplicate cable {key}")
        seen.add(key)
        src = specs.get(cable.from_.module)
        dst = specs.get(cable.to.module)
        if src is None:
            errors.append(f"cable {key} starts from a missing module")
        elif not any(p.id == cable.from_.port for p in src.outputs):
            errors.append(f'cable {key}: "{cable.from_.module}" has no output "{cable.from_.port}"')
        if dst is None:
            errors.append(f"cable {key} ends on a missing module")
        elif not any(p.id == cable.to.port for p in dst.inputs):
            errors.append(f'cable {key}: "{cable.to.module}" has no input "{cable.to.port}"')
    return errors


def patch_errors(patch: Patch, catalog: Catalog) -> list[str]:
    """Every problem in a whole patch: the sound, plus what parsePatch guarantees in TypeScript.

    A patch built by parsePatch carries every parameter and a position for each module, and
    nothing else in the layout. The backend receives patches from the network, so it checks
    those guarantees instead of assuming them.
    """
    errors = sound_errors(patch.modules, patch.cables, catalog)
    ids = {m.id for m in patch.modules}
    for m in patch.modules:
        spec = catalog.module(m.type)
        for p in spec.params if spec else []:
            if p.id not in m.params:
                errors.append(f'module "{m.id}" lacks parameter "{p.id}"')
        position = patch.layout.modules.get(m.id)
        if position is None:
            errors.append(f'module "{m.id}" has no position')
        elif not (math.isfinite(position.x) and math.isfinite(position.y)):
            errors.append(f'module "{m.id}" has an invalid position')
    errors += [f'position of missing module "{i}"' for i in patch.layout.modules if i not in ids]
    return errors
