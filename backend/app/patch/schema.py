"""Patch v1: the single contract between engine, UI, backend and LLM.

Mirrors engine/bindings/js/patch.ts: same shape, same helpers, same messages. A change here is
a change of schema: it bumps schema_version and moves engine, frontend and backend together.
"""

import math
import re
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field

from app.engine.catalog import Catalog, ModuleSpec
from app.patch.js_number import js_number

PATCH_SCHEMA_VERSION = 1

# Lowercase ASCII: the same order in every language, which the engine relies on (ranks).
# Always used with fullmatch: Python's `$` would also accept a trailing newline.
MODULE_ID = re.compile(r"[a-z][a-z0-9_-]{0,63}")

# Number of cable colors; the UI theme defines one per index.
CABLE_COLORS = 6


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
    """Module positions and cable colors (keyed by cable_key): never part of the sound."""

    modules: dict[str, Position]
    cables: dict[str, int]


class Patch(StrictModel):
    """A whole patch: the sound (modules, cables) and its layout."""

    schema_version: Literal[1]
    modules: list[PatchModule]
    cables: list[Cable]
    layout: Layout

    def to_json(self) -> dict[str, Any]:
        """The patch as plain JSON data, as stored in JSONB and sent to clients."""
        return self.model_dump(mode="json")


class CableEnds(Protocol):
    """Anything with the two ends of a cable: a cable or a cable operation."""

    @property
    def from_(self) -> PortRef: ...

    @property
    def to(self) -> PortRef: ...


def cable_key(cable: CableEnds) -> str:
    """The id of a cable, as used for its color in the layout."""
    return f"{cable.from_.module}.{cable.from_.port}>{cable.to.module}.{cable.to.port}"


def is_cable_color(value: object) -> bool:
    """Whether a value is a color index of the palette (an integer, as in JavaScript)."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return False
    if isinstance(value, float) and not value.is_integer():
        return False
    return 0 <= value < CABLE_COLORS


def next_cable_color(patch: Patch) -> int:
    """Color for a new cable: the least used one, so neighbouring cables tend to differ."""
    uses = [0] * CABLE_COLORS
    for cable in patch.cables:
        color = patch.layout.cables.get(cable_key(cable))
        if color is not None and is_cable_color(color):
            uses[color] += 1
    start = len(patch.cables) % CABLE_COLORS
    best = start
    for k in range(1, CABLE_COLORS):
        color = (start + k) % CABLE_COLORS
        if uses[color] < uses[best]:
            best = color
    return best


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

    A patch built by parsePatch carries every parameter, a position for each module and a
    color for each cable, and nothing else in the layout. The backend receives patches from
    the network, so it checks those guarantees instead of assuming them.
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
    keys = dict.fromkeys(cable_key(c) for c in patch.cables)  # ordered, for stable messages
    for key in keys:
        color = patch.layout.cables.get(key)
        if color is None:
            errors.append(f"cable {key} has no color")
        elif not is_cable_color(color):
            errors.append(f"cable {key} has color {color}, outside 0..{CABLE_COLORS - 1}")
    errors += [f"color of missing cable {k}" for k in patch.layout.cables if k not in keys]
    return errors
