"""Patch v4: the single contract between engine, UI, backend and LLM.

Mirrors engine/bindings/js/patch.ts: same shape, same helpers, same messages. A change here is
a change of schema: it bumps schema_version and moves engine, frontend and backend together.
"""

import math
import re
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.engine.catalog import Catalog, ModuleSpec, ParamSpec, PortSpec, SignalKind
from app.patch.js_number import js_number

PATCH_SCHEMA_VERSION = 4

# How far a cable can move a parameter: 1 is the whole travel of its knob per unit of signal.
MAX_AMOUNT = 1.0

# Lowercase ASCII: the same order in every language, which the engine relies on (ranks).
# Always used with fullmatch: Python's `$` would also accept a trailing newline.
MODULE_ID = re.compile(r"[a-z][a-z0-9_-]{0,63}")
# The ids of the engine's modules once sub-patches are unrolled (app/patch/unroll.py): an
# instance's id, a slash and an inner module's id. A patch never has a slash in an id.
UNROLLED_ID = re.compile(r"[a-z][a-z0-9_-]{0,63}(/[a-z][a-z0-9_-]{0,63})?")

# A sub-patch instance is a module whose type names a definition of the patch: "sub:<id>".
SUB_PREFIX = "sub:"
# The jacks of a definition: an input and an output of its instances, removed by unrolling.
INLET = "inlet"
OUTLET = "outlet"
# The longest name of a module and of a definition; how many definitions a patch holds.
LABEL_MAX = 40
DEFINITION_NAME_MAX = 60
MAX_DEFINITIONS = 32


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
    """A module instance with all its parameter values, and the name the user gave it (since
    v4; on an inlet or an outlet, the name of the jack)."""

    id: str
    type: str
    params: dict[str, float]
    label: str | None = None


class Cable(StrictModel):
    """A cable from an output to an input, or to a parameter (since v3).

    Into a parameter, amount says how far the signal moves the knob, in knob travel per unit of
    signal, from -MAX_AMOUNT to MAX_AMOUNT; a cable into an input has none.
    """

    from_: PortRef = Field(alias="from")
    to: PortRef
    amount: float | None = None


class Position(StrictModel):
    """Where a module sits on the canvas."""

    x: float
    y: float


# The smallest side of a frame in canvas px, and its longest title.
FRAME_MIN = 160.0
FRAME_TITLE_MAX = 60


class Frame(StrictModel):
    """A named area of the canvas that groups modules: only layout, never the sound."""

    title: str
    x: float
    y: float
    width: float
    height: float


class Layout(StrictModel):
    """Module positions and frames: never part of the sound. Cable colors come from the signal.

    frames is left out when there are none, as in TypeScript.
    """

    modules: dict[str, Position]
    frames: dict[str, Frame] | None = None


class MacroTarget(StrictModel):
    """A parameter an exposed knob moves: from min to max of the parameter as the knob goes from
    its min to its max, in the travel of the parameter's knob."""

    module: str
    param: str
    min: float
    max: float


class Macro(StrictModel):
    """An exposed knob of a sub-patch (since v4): a parameter of its instances that moves one or
    more parameters inside (docs/features/subpatch.md)."""

    id: str
    label: str
    min: float
    max: float
    default: float
    unit: str = ""
    scale: Literal["linear", "log"]
    targets: list[MacroTarget]


# How many exposed knobs a definition has, and how many parameters each moves.
MAX_MACROS = 16
MAX_TARGETS = 16


class InnerPatch(StrictModel):
    """The inside of a definition: a patch without a version and without definitions."""

    modules: list[PatchModule]
    cables: list[Cable]
    layout: Layout
    # Left out when there are none.
    macros: list[Macro] | None = None


class Definition(StrictModel):
    """A sub-patch (since v4): a copy inside the patch, with the link to the saved patch it
    came from, never read to play (docs/features/subpatch.md)."""

    name: str
    source_patch_id: str | None = None
    patch: InnerPatch


def migrate_patch(data: object) -> object:
    """An older patch brought up to the current schema, as plain JSON; anything else unchanged.

    v1 -> v2 drops layout.cables: cable colors were a user choice in v1 and are now derived from
    the signal kind of the source output. v2 -> v3 gives the keyboard its Voices knob at one
    voice, as it played before; cables into parameters are new in v3, so no cable changes.
    v3 -> v4 changes nothing else: sub-patches and module names are new in v4.
    Mirrors migratePatch in TypeScript; the shared cases in contracts/migrations keep the two
    aligned.
    """
    migrated = data
    if isinstance(migrated, dict) and _is_version(migrated.get("schema_version"), 1):
        v2 = {**migrated, "schema_version": 2}
        layout = migrated.get("layout")
        if isinstance(layout, dict):
            v2["layout"] = {k: v for k, v in layout.items() if k != "cables"}
        migrated = v2
    if isinstance(migrated, dict) and _is_version(migrated.get("schema_version"), 2):
        v3 = {**migrated, "schema_version": 3}
        modules = migrated.get("modules")
        if isinstance(modules, list):
            v3["modules"] = [_with_voices(m) for m in modules]
        migrated = v3
    if isinstance(migrated, dict) and _is_version(migrated.get("schema_version"), 3):
        migrated = {**migrated, "schema_version": 4}
    return migrated


def _with_voices(module: object) -> object:
    if not isinstance(module, dict) or module.get("type") != "keyboard":
        return module
    params = module.get("params")
    if not isinstance(params, dict) or "voices" in params:
        return module
    return {**module, "params": {**params, "voices": 1}}


def _is_version(value: object, version: int) -> bool:
    # As JavaScript's ===: 1.0 is 1, true is not.
    return not isinstance(value, bool) and isinstance(value, int | float) and value == version


class Scene(StrictModel):
    """A scene (since v4): values of knobs with a name, by "<module>.<param>", recalled together
    (docs/features/scenes.md). A sub-patch's exposed knob counts as a knob of its instance."""

    name: str
    values: dict[str, float]


class Tempo(StrictModel):
    """Where the bars of a recall come from: a clock of the patch (an unrolled id inside a
    sub-patch works too) and how many of its beats make a bar."""

    clock: str
    beats_per_bar: int


# How many scenes a patch holds, and how many values a scene holds.
MAX_SCENES = 32
MAX_SCENE_VALUES = 256


class Patch(StrictModel):
    """A whole patch: the sound (modules, cables) and its layout.

    Validating older data migrates it first (migrate_patch), wherever it comes from: a client,
    a saved patch, an operation in the history.
    """

    schema_version: Literal[4]
    modules: list[PatchModule]
    cables: list[Cable]
    layout: Layout
    # Left out when there are none, as in TypeScript.
    definitions: dict[str, Definition] | None = None
    # The patch's face when it is used as a sub-patch; nothing when it plays alone.
    macros: list[Macro] | None = None
    # Left out when there are none.
    scenes: dict[str, Scene] | None = None
    tempo: Tempo | None = None

    @model_validator(mode="before")
    @classmethod
    def _migrate(cls, data: object) -> object:
        return migrate_patch(data)

    def to_json(self) -> dict[str, Any]:
        """The patch as plain JSON data, as stored in JSONB and sent to clients.

        A cable into an input has no amount: the key is left out, as in TypeScript.
        """
        return self.model_dump(mode="json", exclude_none=True)


def inside_as_patch(inside: InnerPatch) -> Patch:
    """The inside of a definition as a patch of its own: what places, measures and describes
    modules works on it the same way."""
    return Patch.model_validate(
        {"schema_version": PATCH_SCHEMA_VERSION, **inside.model_dump(by_alias=True)}
    )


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


def sound_errors(
    modules: list[PatchModule],
    cables: list[Cable],
    catalog: Catalog,
    ids: re.Pattern[str] = MODULE_ID,
) -> list[str]:
    """Every problem in the sound part, as readable sentences; empty when it is valid. The
    engine checks an unrolled patch, whose ids may hold a slash (UNROLLED_ID)."""
    errors: list[str] = []
    specs: dict[str, ModuleSpec] = {}
    for m in modules:
        if not ids.fullmatch(m.id):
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
        elif any(p.id == cable.to.port for p in dst.inputs):
            if cable.amount is not None:
                errors.append(f"cable {key} into an input has an amount")
        elif dst.param(cable.to.port) is not None:
            amount = cable.amount
            if amount is None:
                errors.append(f"cable {key} into a parameter lacks its amount")
            elif not math.isfinite(amount) or abs(amount) > MAX_AMOUNT:
                limit = js_number(MAX_AMOUNT)
                errors.append(
                    f"cable {key} has amount {js_number(amount)}, outside -{limit}..{limit}"
                )
        else:
            errors.append(f'cable {key}: "{cable.to.module}" has no input "{cable.to.port}"')
    return errors


def patch_errors(patch: Patch, catalog: Catalog) -> list[str]:
    """Every problem in a whole patch: the sound, plus what parsePatch guarantees in TypeScript.

    A patch built by parsePatch carries every parameter and a position for each module, and
    nothing else in the layout. The backend receives patches from the network, so it checks
    those guarantees instead of assuming them. Sub-patch instances are read through the
    patch's catalog (patch_catalog), and each definition is checked inside.
    """
    errors = _graph_errors(patch.modules, patch.cables, patch.layout, patch_catalog(catalog, patch))
    definitions = patch.definitions or {}
    if len(definitions) > MAX_DEFINITIONS:
        errors.append(f"more than {MAX_DEFINITIONS} definitions")
    inner = inner_catalog(catalog)
    for definition_id, definition in definitions.items():
        errors += definition_errors(definition_id, definition, inner)
    errors += macro_errors(patch, patch_catalog(catalog, patch))
    errors += scene_errors(patch, catalog)
    return errors


def scene_key(key: str) -> tuple[str, str] | None:
    """The module and parameter a scene value names: "<module>.<param>"."""
    module, dot, param = key.partition(".")
    return (module, param) if dot and module else None


def scene_errors(patch: Patch, catalog: Catalog) -> list[str]:
    """Every problem in the scenes and the tempo of a patch, as readable sentences."""
    errors: list[str] = []
    scope = patch_catalog(catalog, patch)
    scenes = patch.scenes or {}
    if len(scenes) > MAX_SCENES:
        errors.append(f"more than {MAX_SCENES} scenes")
    for scene_id, scene in scenes.items():
        if not MODULE_ID.fullmatch(scene_id):
            errors.append(f'invalid scene id "{scene_id}"')
        if not scene.name.strip() or len(scene.name) > DEFINITION_NAME_MAX:
            errors.append(
                f'scene "{scene_id}" needs a name of 1 to {DEFINITION_NAME_MAX} characters'
            )
        if len(scene.values) > MAX_SCENE_VALUES:
            errors.append(f'scene "{scene_id}" holds more than {MAX_SCENE_VALUES} values')
        for key, value in scene.values.items():
            ref = scene_key(key)
            module = next((m for m in patch.modules if ref and m.id == ref[0]), None)
            spec = scope.module(module.type) if module else None
            param = spec.param(ref[1]) if spec and ref else None
            if param is None:
                errors.append(f'scene "{scene_id}" sets "{key}", which is not a knob of the patch')
            elif not math.isfinite(value) or not param.min <= value <= param.max:
                errors.append(
                    f'scene "{scene_id}" sets "{key}" to {js_number(value)}, '
                    f"outside {js_number(param.min)}..{js_number(param.max)}"
                )
    if patch.tempo is not None:
        if _clock_type(patch, patch.tempo.clock) != "clock":
            errors.append(f'the tempo\'s clock "{patch.tempo.clock}" is not a clock')
        if not 1 <= patch.tempo.beats_per_bar <= 16:
            errors.append("the tempo needs 1 to 16 beats in a bar")
    return errors


def _clock_type(patch: Patch, module_id: str) -> str | None:
    """The type of a module of the patch, or of one inside a sub-patch by its unrolled id."""
    top_id, slash, inner_id = module_id.partition("/")
    top = next((m for m in patch.modules if m.id == top_id), None)
    if top is None or not slash:
        return top.type if top else None
    definition = top.type[len(SUB_PREFIX) :] if top.type.startswith(SUB_PREFIX) else ""
    found = (patch.definitions or {}).get(definition)
    inner = next((m for m in found.patch.modules if m.id == inner_id), None) if found else None
    return inner.type if inner else None


def _graph_errors(
    modules: list[PatchModule], cables: list[Cable], layout: Layout, catalog: Catalog
) -> list[str]:
    errors = sound_errors(modules, cables, catalog)
    ids = {m.id for m in modules}
    for m in modules:
        spec = catalog.module(m.type)
        for p in spec.params if spec else []:
            if p.id not in m.params:
                errors.append(f'module "{m.id}" lacks parameter "{p.id}"')
        if m.label is not None and len(m.label) > LABEL_MAX:
            errors.append(f'module "{m.id}" has a name longer than {LABEL_MAX} characters')
        position = layout.modules.get(m.id)
        if position is None:
            errors.append(f'module "{m.id}" has no position')
        elif not (math.isfinite(position.x) and math.isfinite(position.y)):
            errors.append(f'module "{m.id}" has an invalid position')
    errors += [f'position of missing module "{i}"' for i in layout.modules if i not in ids]
    for frame_id, frame in (layout.frames or {}).items():
        errors += frame_errors(frame_id, frame)
    return errors


def definition_errors(definition_id: str, definition: Definition, inner: Catalog) -> list[str]:
    """Every problem in a definition, its inside included, as readable sentences."""
    errors: list[str] = []
    if not MODULE_ID.fullmatch(definition_id):
        errors.append(f'invalid definition id "{definition_id}"')
    if not definition.name.strip() or len(definition.name) > DEFINITION_NAME_MAX:
        errors.append(
            f'definition "{definition_id}" needs a name of 1 to {DEFINITION_NAME_MAX} characters'
        )
    inside = definition.patch
    for m in inside.modules:
        if m.type.startswith(SUB_PREFIX):
            errors.append(
                f'definition "{definition_id}" holds a sub-patch ("{m.id}"): one level only'
            )
    found = _graph_errors(inside.modules, inside.cables, inside.layout, inner)
    errors += [f'in definition "{definition_id}": {e}' for e in found if SUB_PREFIX not in e]
    errors += [f'in definition "{definition_id}": {e}' for e in macro_errors(inside, inner)]
    return errors


def macro_errors(inside: InnerPatch | Patch, inner: Catalog) -> list[str]:
    """Every problem in the exposed knobs of a patch or a definition's inside."""
    errors: list[str] = []
    macros = inside.macros or []
    if len(macros) > MAX_MACROS:
        errors.append(f"more than {MAX_MACROS} exposed knobs")
    jacks = {m.id for m in inside.modules if m.type == INLET}
    seen: set[str] = set()
    for macro in macros:
        at = f'exposed knob "{macro.id}"'
        if not MODULE_ID.fullmatch(macro.id):
            errors.append(f'invalid exposed knob id "{macro.id}"')
        if macro.id in seen or macro.id in jacks:
            errors.append(f"{at} repeats an id")
        seen.add(macro.id)
        if not macro.label.strip() or len(macro.label) > LABEL_MAX:
            errors.append(f"{at} needs a name of 1 to {LABEL_MAX} characters")
        numbers = [macro.min, macro.max, macro.default]
        if not all(math.isfinite(n) for n in numbers) or macro.min >= macro.max:
            errors.append(f"{at} needs min below max")
        elif not macro.min <= macro.default <= macro.max:
            errors.append(
                f"{at} has its default outside {js_number(macro.min)}..{js_number(macro.max)}"
            )
        elif macro.scale == "log" and macro.min <= 0:
            errors.append(f"{at} is logarithmic: min must be above 0")
        if not 1 <= len(macro.targets) <= MAX_TARGETS:
            errors.append(f"{at} moves 1 to {MAX_TARGETS} parameters")
        for t in macro.targets:
            module = next((m for m in inside.modules if m.id == t.module), None)
            spec = inner.module(module.type) if module else None
            param = spec.param(t.param) if spec else None
            if param is None:
                errors.append(f'{at} moves "{t.module}.{t.param}", which is not a parameter inside')
            elif (
                not (math.isfinite(t.min) and math.isfinite(t.max))
                or min(t.min, t.max) < param.min
                or max(t.min, t.max) > param.max
            ):
                errors.append(
                    f'{at} moves "{t.module}.{t.param}" outside '
                    f"{js_number(param.min)}..{js_number(param.max)}"
                )
    return errors


_INLET_SPEC = ModuleSpec(
    type=INLET,
    label="Ingresso",
    kind="ingresso della sub-patch",
    jargon="inlet",
    family="io",
    behavior="passive",
    columns=0,
    inputs=[],
    outputs=[PortSpec(id="out", label="Segnale", signal="audio")],
    params=[],
)
_OUTLET_SPEC = _INLET_SPEC.model_copy(
    update={
        "type": OUTLET,
        "label": "Uscita",
        "kind": "uscita della sub-patch",
        "jargon": "outlet",
        "inputs": [PortSpec(id="in", label="Segnale", signal="audio")],
        "outputs": [],
    }
)


# Inner catalogs by the identity of the engine's catalog: there is one per engine.wasm.
_inner_catalogs: dict[int, tuple[Catalog, Catalog]] = {}


def inner_catalog(catalog: Catalog) -> Catalog:
    """The catalog of the inside of a definition: the engine's modules, an inlet, an outlet."""
    cached = _inner_catalogs.get(id(catalog))
    if cached is not None and cached[0] is catalog:
        return cached[1]
    inner = Catalog(modules=[*catalog.modules, _INLET_SPEC, _OUTLET_SPEC])
    _inner_catalogs[id(catalog)] = (catalog, inner)
    return inner


def patch_catalog(catalog: Catalog, patch: Patch) -> Catalog:
    """The catalog of a patch: the engine's modules, inlets and outlets, and one spec for each
    of its definitions, type "sub:<id>", whose jacks are the definition's inlets and outlets.
    Everything that reads a module through its type reads a sub-patch instance the same way.
    Mirrors patchCatalog in TypeScript."""
    inner = inner_catalog(catalog)
    definitions = patch.definitions or {}
    if not definitions:
        return inner
    return Catalog(
        modules=[
            *inner.modules,
            *(definition_spec(i, d, inner) for i, d in definitions.items()),
        ]
    )


def definition_spec(definition_id: str, definition: Definition, inner: Catalog) -> ModuleSpec:
    """The spec of a definition's instances: its name, its jacks and what it does."""
    inside = definition.patch
    families: dict[str, int] = {}
    live = active = False
    for m in inside.modules:
        spec = inner.module(m.type)
        if spec is None or spec.family == "io":
            continue
        families[spec.family] = families.get(spec.family, 0) + 1
        live = live or spec.behavior == "live"
        active = active or spec.behavior == "active"
    if any(m.type == "keyboard" for m in inside.modules):
        live = True
    family = "sound"
    most = 0
    for f, n in families.items():
        if n > most:
            family, most = f, n
    return ModuleSpec(
        type=f"{SUB_PREFIX}{definition_id}",
        label=definition.name,
        kind="sub-patch",
        jargon="sub-patch",
        family=family,  # type: ignore[arg-type]  # one of the catalog's families
        behavior="live" if live else "active" if active else "passive",
        columns=0,
        inputs=[
            PortSpec(id=m.id, label=m.label or m.id, signal=_inlet_signal(inside, inner, m.id))
            for m in inside.modules
            if m.type == INLET
        ],
        outputs=[
            PortSpec(id=m.id, label=m.label or m.id, signal=_outlet_signal(inside, inner, m.id))
            for m in inside.modules
            if m.type == OUTLET
        ],
        params=[
            ParamSpec(
                id=macro.id,
                label=macro.label,
                unit=macro.unit,
                min=macro.min,
                max=macro.max,
                default=macro.default,
                step=0,
                scale=macro.scale,
            )
            for macro in inside.macros or []
        ],
    )


def _inlet_signal(inside: InnerPatch, inner: Catalog, inlet: str) -> SignalKind:
    """What an inlet carries: what its first destination expects; into a parameter, control."""
    cable = next((c for c in inside.cables if c.from_.module == inlet), None)
    if cable is None:
        return "audio"
    module = next((m for m in inside.modules if m.id == cable.to.module), None)
    spec = inner.module(module.type) if module else None
    if spec is None:
        return "audio"
    port = next((p for p in spec.inputs if p.id == cable.to.port), None)
    if port is None:
        return "control" if spec.param(cable.to.port) else "audio"
    return port.signal


def _outlet_signal(inside: InnerPatch, inner: Catalog, outlet: str) -> SignalKind:
    """What an outlet carries: what reaches it."""
    cable = next((c for c in inside.cables if c.to.module == outlet), None)
    if cable is None:
        return "audio"
    module = next((m for m in inside.modules if m.id == cable.from_.module), None)
    spec = inner.module(module.type) if module else None
    port = next((p for p in spec.outputs if p.id == cable.from_.port), None) if spec else None
    return port.signal if port else "audio"


def frame_errors(frame_id: str, frame: Frame) -> list[str]:
    """Every problem in a frame, as readable sentences; empty when it is valid."""
    errors: list[str] = []
    if not MODULE_ID.fullmatch(frame_id):
        errors.append(f'invalid frame id "{frame_id}"')
    if len(frame.title) > FRAME_TITLE_MAX:
        errors.append(f'frame "{frame_id}" has a title longer than {FRAME_TITLE_MAX} characters')
    numbers = [frame.x, frame.y, frame.width, frame.height]
    if not all(math.isfinite(n) for n in numbers):
        errors.append(f'frame "{frame_id}" has an invalid box')
    elif frame.width < FRAME_MIN or frame.height < FRAME_MIN:
        errors.append(f'frame "{frame_id}" is smaller than {js_number(FRAME_MIN)} px')
    return errors
