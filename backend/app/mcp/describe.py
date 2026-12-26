"""The live patch and its changes as a model reads them: compact, named, with the jargon.

Pure functions over the patch schema and the catalog, used by the MCP tools. Sizes come from
app/patch/footprint.py, the one place that knows how the page draws a device, so a module added
by an MCP client lands beside its neighbour instead of on top of it.
"""

from typing import Any

from app.engine.catalog import Catalog, ModuleSpec, ParamSpec
from app.engine.labels import in_english
from app.patch.footprint import Footprint, footprint
from app.patch.operation_models import (
    AddModule,
    Connect,
    Disconnect,
    MoveModule,
    Operation,
    RecallScene,
    RemoveDefinition,
    RemoveFrame,
    RemoveMacro,
    RemoveModule,
    RemoveScene,
    ReplacePatch,
    SetAmount,
    SetDefinition,
    SetFrame,
    SetLabel,
    SetMacro,
    SetParam,
    SetScene,
    SetTempo,
)
from app.patch.schema import SUB_PREFIX, Patch, Position, cable_key, patch_catalog
from app.patch.unroll import unroll_patch

GAP = 48
# How far a new module moves down when its spot is taken.
STEP_DOWN = 48
# A module of a type the catalog does not know: only in a broken patch.
UNKNOWN = Footprint(width=196, height=192, inputs={}, outputs={})


def module_footprint(catalog: Catalog, module_type: str, module_id: str | None = None) -> Footprint:
    """The footprint of a module, or a generic box for an unknown type."""
    spec = catalog.module(module_type)
    return UNKNOWN if spec is None else footprint(spec, module_id)


def module_boxes(patch: Patch, catalog: Catalog) -> dict[str, dict[str, float]]:
    """Every placed module's box on the canvas: x, y of its top left corner, width, height."""
    catalog = patch_catalog(catalog, patch)
    boxes: dict[str, dict[str, float]] = {}
    for module in patch.modules:
        at = patch.layout.modules.get(module.id)
        if at is None:
            continue
        size = module_footprint(catalog, module.type, module.id)
        boxes[module.id] = {
            "x": at.x,
            "y": at.y,
            "width": size.width,
            "height": round(size.height, 2),
        }
    return boxes


def free_position(
    patch: Patch, catalog: Catalog, module_type: str, near: str | None = None
) -> Position:
    """Where a new module goes: right of `near` (or of the whole patch), below any overlap."""
    boxes = [
        (module_id, b["x"], b["y"], b["width"], b["height"])
        for module_id, b in module_boxes(patch, catalog).items()
    ]
    if not boxes:
        return Position(x=0, y=0)
    anchor = next((b for b in boxes if b[0] == near), None)
    if anchor is not None:
        x, y = anchor[1] + anchor[3] + GAP, anchor[2]
    else:
        x = max(b[1] + b[3] for b in boxes) + GAP
        y = min(b[2] for b in boxes)
    size = module_footprint(catalog, module_type)
    width, height = size.width, size.height

    def overlaps(top: float) -> bool:
        return any(
            x < bx + bw and bx < x + width and top < by + bh and by < top + height
            for _, bx, by, bw, bh in boxes
        )

    while overlaps(y):
        y += STEP_DOWN
    return Position(x=round(x), y=round(y))


def module_names(spec: ModuleSpec) -> dict[str, str]:
    """What a module type is called: its English label and kind, and the label the page shows
    when the user has it in Italian."""
    english = in_english(spec)
    return {"label": english.label, "label_it": spec.label, "kind": english.kind}


def catalog_entry(spec: ModuleSpec) -> dict[str, Any]:
    """A module type as get_catalog shows it, named in English."""
    english = in_english(spec)
    return {
        "type": spec.type,
        **module_names(spec),
        "jargon": spec.jargon,
        "family": spec.family,
        "behavior": spec.behavior,
        "inputs": [{"id": p.id, "label": p.label, "signal": p.signal} for p in english.inputs],
        "outputs": [{"id": p.id, "label": p.label, "signal": p.signal} for p in english.outputs],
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
                "options": list(p.options),
            }
            for p in english.params
        ],
        # Measured on the Italian names, as arrange and free_position do.
        "footprint": footprint(spec).to_json(),
    }


def catalog_line(spec: ModuleSpec) -> dict[str, Any]:
    """A module type in short: everything needed to wire it and set it, a line per parameter."""
    english = in_english(spec)

    def param(p: ParamSpec) -> str:
        choices = ", ".join(f"{i:g} {o}" for i, o in enumerate(p.options, start=round(p.min)))
        span = choices or f"{p.min:g} to {p.max:g}{f' {p.unit}' if p.unit else ''}"
        return f"{span}{', log' if p.scale == 'log' else ''}; default {p.default:g}"

    return {
        "type": spec.type,
        **module_names(spec),
        "family": spec.family,
        "inputs": {p.id: p.signal for p in english.inputs},
        "outputs": {p.id: p.signal for p in english.outputs},
        "params": {p.id: param(p) for p in english.params},
    }


def _name(catalog: Catalog, module_type: str) -> str:
    spec = catalog.module(module_type)
    if spec is None:
        return module_type
    english = in_english(spec)
    return f"{english.label} ({english.kind})"


def patch_summary(patch: Patch, catalog: Catalog) -> list[str]:
    """The patch in a few lines: modules with their kind, cables, what plays it, and each
    sub-patch definition with its jacks."""
    catalog = patch_catalog(catalog, patch)
    lines = [f"{m.id}: {_name(catalog, m.type)}, type {m.type}" for m in patch.modules]
    for definition_id, definition in (patch.definitions or {}).items():
        spec = catalog.module(f"{SUB_PREFIX}{definition_id}")
        inputs = ", ".join(p.id for p in spec.inputs) if spec else ""
        outputs = ", ".join(p.id for p in spec.outputs) if spec else ""
        lines.append(
            f"sub-patch definition {definition_id} ({definition.name}): "
            f"{len(definition.patch.modules)} modules inside, inputs [{inputs}], "
            f"outputs [{outputs}]; instances have type {SUB_PREFIX}{definition_id}"
        )
    lines += [
        f"cable {c.from_.module}.{c.from_.port} -> {c.to.module}.{c.to.port}" for c in patch.cables
    ]
    for scene_id, scene in (patch.scenes or {}).items():
        lines.append(f'scene {scene_id} "{scene.name}": {len(scene.values)} knobs')
    if patch.tempo is not None:
        lines.append(f"bars of {patch.tempo.beats_per_bar} beats from clock {patch.tempo.clock}")
    # What plays is the unrolled patch: an output or a clock inside a sub-patch counts.
    sound = unroll_patch(patch, catalog).sound["modules"]
    specs = [catalog.module(m["type"]) for m in sound]
    if not patch.modules:
        lines.append("The patch is empty.")
    elif not any(s and s.type == "output" for s in specs):
        lines.append("No output module (Speaker): nothing can be heard.")
    if any(s and s.family == "time" and s.behavior == "active" for s in specs):
        lines.append("It moves by itself: it has an active time module, a clock.")
    elif any(s and s.behavior == "live" for s in specs):
        lines.append("It sounds when the user plays its keyboard.")
    return lines


def _ends(op: Connect | Disconnect | SetAmount) -> str:
    return cable_key(op).replace(">", " -> ")


def operation_summary(op: Operation) -> str:
    """One operation in a few words; inside a definition, it says which."""
    text = _summary(op)
    scope = getattr(op, "definition", None)
    return f"{text} inside definition {scope}" if isinstance(scope, str) else text


def _summary(op: Operation) -> str:
    match op:
        case AddModule():
            return f"add_module {op.type} as {op.id}"
        case RemoveModule():
            return f"remove_module {op.id}"
        case MoveModule():
            return f"move_module {op.id}"
        case Connect():
            depth = "" if op.amount is None else f" by {op.amount:g}"
            return f"connect {_ends(op)}{depth}"
        case Disconnect():
            return f"disconnect {_ends(op)}"
        case SetAmount():
            return f"set_amount {_ends(op)} = {op.amount:g}"
        case SetParam():
            return f"set_param {op.module}.{op.param} = {op.value:g}"
        case SetFrame():
            return f'set_frame {op.id} "{op.frame.title}"'
        case RemoveFrame():
            return f"remove_frame {op.id}"
        case ReplacePatch():
            return f"replace_patch with {len(op.patch.modules)} modules"
        case SetLabel():
            return f"set_label {op.module} = {op.label!r}"
        case SetMacro():
            return f'set_macro {op.macro.id} "{op.macro.label}"'
        case RemoveMacro():
            return f"remove_macro {op.id}"
        case SetScene():
            return f'set_scene {op.id} "{op.scene.name}"'
        case RemoveScene():
            return f"remove_scene {op.id}"
        case RecallScene():
            return f"recall_scene {op.id} over {op.morph_s or 0:g} s"
        case SetTempo():
            return f"set_tempo {op.tempo.clock if op.tempo else 'none'}"
        case SetDefinition():
            return f"set_definition {op.id} ({op.definition.name})"
        case RemoveDefinition():
            return f"remove_definition {op.id}"


def footprint_note() -> str:
    """What the footprints in get_catalog mean, for the model."""
    return (
        "Size of a module on the canvas in px (x grows right, y grows down), from its "
        "position, its top left corner; inputs and outputs are jack centers from there. A "
        "very long instance id may add a line to the header."
    )
