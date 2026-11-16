"""The live patch and its changes as a model reads them: compact, named, with the jargon.

Pure functions over the patch schema and the catalog, used by the MCP tools. The page draws the
same modules (frontend/src/features/canvas/components/module-node.tsx): the width rule here
follows moduleUnits there, so a module added by an MCP client lands beside its neighbour
instead of on top of it.
"""

import math
from typing import Any

from app.engine.catalog import Catalog, ModuleSpec
from app.patch.operation_models import (
    AddModule,
    Connect,
    Disconnect,
    MoveModule,
    Operation,
    RemoveModule,
    ReplacePatch,
    SetCableColor,
    SetParam,
)
from app.patch.schema import Patch, Position, cable_key

# Canvas geometry of the page: one knob or jack is UNIT px wide, plus the faceplate padding.
UNIT = 60
PADDING = 16
GAP = 48
# Heights are not declared anywhere; this is a generous estimate of a module with one row of
# controls, enough to keep a new module from covering an existing one.
ROW_HEIGHT = 96
BASE_HEIGHT = 150


def _control_columns(spec: ModuleSpec) -> int:
    if spec.columns > 0:
        return spec.columns
    return len(spec.params) if len(spec.params) <= 4 else 3


def module_size(spec: ModuleSpec | None) -> tuple[float, float]:
    """Width and estimated height of a module on the canvas, in px."""
    if spec is None:
        return 3 * UNIT + PADDING, BASE_HEIGHT
    columns = _control_columns(spec)
    units = max(3, columns, len(spec.inputs) + len(spec.outputs))
    rows = math.ceil(len(spec.params) / max(1, min(units, columns))) if spec.params else 0
    return units * UNIT + PADDING, BASE_HEIGHT + rows * ROW_HEIGHT


def free_position(
    patch: Patch, catalog: Catalog, module_type: str, near: str | None = None
) -> Position:
    """Where a new module goes: right of `near` (or of the whole patch), below any overlap."""
    boxes = []
    for module in patch.modules:
        at = patch.layout.modules.get(module.id)
        if at is not None:
            width, height = module_size(catalog.module(module.type))
            boxes.append((module.id, at.x, at.y, width, height))
    if not boxes:
        return Position(x=0, y=0)
    anchor = next((b for b in boxes if b[0] == near), None)
    if anchor is not None:
        x, y = anchor[1] + anchor[3] + GAP, anchor[2]
    else:
        x = max(b[1] + b[3] for b in boxes) + GAP
        y = min(b[2] for b in boxes)
    width, height = module_size(catalog.module(module_type))

    def overlaps(top: float) -> bool:
        return any(
            x < bx + bw and bx < x + width and top < by + bh and by < top + height
            for _, bx, by, bw, bh in boxes
        )

    while overlaps(y):
        y += ROW_HEIGHT
    return Position(x=round(x), y=round(y))


def catalog_entry(spec: ModuleSpec) -> dict[str, Any]:
    """A module type as get_catalog shows it."""
    return {
        "type": spec.type,
        "label": spec.label,
        "kind": spec.kind,
        "jargon": spec.jargon,
        "family": spec.family,
        "behavior": spec.behavior,
        "inputs": [{"id": p.id, "label": p.label} for p in spec.inputs],
        "outputs": [{"id": p.id, "label": p.label} for p in spec.outputs],
        "params": [
            {
                "id": p.id,
                "label": p.label,
                "unit": p.unit,
                "min": p.min,
                "max": p.max,
                "default": p.default,
                "step": p.step,
                "scale": p.scale,
            }
            for p in spec.params
        ],
    }


def _name(catalog: Catalog, module_type: str) -> str:
    spec = catalog.module(module_type)
    return f"{spec.label} ({spec.kind})" if spec else module_type


def patch_summary(patch: Patch, catalog: Catalog) -> list[str]:
    """The patch in a few lines: modules with their kind, cables, what plays it."""
    lines = [f"{m.id}: {_name(catalog, m.type)}, type {m.type}" for m in patch.modules]
    lines += [
        f"cable {c.from_.module}.{c.from_.port} -> {c.to.module}.{c.to.port}" for c in patch.cables
    ]
    specs = [catalog.module(m.type) for m in patch.modules]
    if not patch.modules:
        lines.append("The patch is empty.")
    elif not any(s and s.type == "output" for s in specs):
        lines.append("No output module (Altoparlante): nothing can be heard.")
    if any(s and s.family == "time" and s.behavior == "active" for s in specs):
        lines.append("It moves by itself: it has an active time module, a clock.")
    elif any(s and s.behavior == "live" for s in specs):
        lines.append("It sounds when the user plays its keyboard.")
    return lines


def _ends(op: Connect | Disconnect | SetCableColor) -> str:
    return cable_key(op).replace(">", " -> ")


def operation_summary(op: Operation) -> str:
    """One operation in a few words."""
    match op:
        case AddModule():
            return f"add_module {op.type} as {op.id}"
        case RemoveModule():
            return f"remove_module {op.id}"
        case MoveModule():
            return f"move_module {op.id}"
        case Connect():
            return f"connect {_ends(op)}"
        case Disconnect():
            return f"disconnect {_ends(op)}"
        case SetCableColor():
            return f"set_cable_color {_ends(op)} to {op.color}"
        case SetParam():
            return f"set_param {op.module}.{op.param} = {op.value:g}"
        case ReplacePatch():
            return f"replace_patch with {len(op.patch.modules)} modules"
