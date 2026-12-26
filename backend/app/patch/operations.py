"""Every change to a patch is an operation: plain data with an inverse.

The Python twin of frontend/src/features/patch/lib/operations.ts: same operations, same
results, same inverses and the same error messages. The shared cases in contracts/operations
run against both. The one deliberate difference: replace_patch checks the incoming patch,
because here it arrives from the network (see patch_errors). Since v4 most operations take
`definition` and then apply inside that sub-patch definition.
"""

import math
import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Literal

from app.core.locale import say
from app.engine.catalog import Catalog, ParamSpec
from app.patch.js_number import js_number
from app.patch.operation_models import (
    AddModule,
    Connect,
    Disconnect,
    GraphOperation,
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
from app.patch.schema import (
    LABEL_MAX,
    MAX_AMOUNT,
    MODULE_ID,
    SUB_PREFIX,
    Cable,
    Definition,
    Frame,
    InnerPatch,
    Patch,
    PatchModule,
    PortRef,
    Position,
    Scene,
    cable_key,
    definition_errors,
    frame_errors,
    inner_catalog,
    macro_errors,
    patch_catalog,
    patch_errors,
    scene_errors,
    scene_key,
    with_all_params,
)
from app.patch.unroll import unroll_patch


class OperationError(Exception):
    """An operation that cannot apply to this patch; the message is for the user.

    index is the position of the failing operation in the group apply_operations received.
    """

    index: int | None = None


@dataclass(frozen=True)
class Applied:
    """The patch after some operations, and the operations that undo them."""

    patch: Patch
    inverse: list[Operation]


def apply_operations(patch: Patch, ops: list[Operation], catalog: Catalog) -> Applied:
    """Applies the operations in order, all or nothing: on error nothing is returned."""
    current = patch
    inverse: list[Operation] = []
    for index, op in enumerate(ops):
        try:
            applied = apply_operation(current, op, catalog)
        except OperationError as error:
            error.index = index
            raise
        current = applied.patch
        inverse = applied.inverse + inverse
    return Applied(current, inverse)


def apply_operation(patch: Patch, op: Operation, catalog: Catalog) -> Applied:
    """Applies one operation; never mutates the patch it receives. A patch with sub-patches
    must still unroll into something the engine plays."""
    applied = _scenes_in_line(_apply_one(patch, op, catalog), catalog)
    if applied.patch.definitions:
        errors = unroll_patch(applied.patch, catalog).errors
        if errors:
            raise OperationError(
                say(
                    f"the patch cannot be played: {'; '.join(errors)}",
                    f"la patch non si può suonare: {'; '.join(errors)}",
                )
            )
    return applied


def _apply_one(patch: Patch, op: Operation, catalog: Catalog) -> Applied:
    match op:
        case ReplacePatch():
            errors = patch_errors(op.patch, catalog)
            if errors:
                raise OperationError(
                    say(
                        f"invalid patch: {'; '.join(errors)}",
                        f"patch non valida: {'; '.join(errors)}",
                    )
                )
            return Applied(op.patch, [ReplacePatch(patch=patch)])
        case SetDefinition():
            errors = definition_errors(op.id, op.definition, inner_catalog(catalog))
            if errors:
                raise OperationError(
                    say(
                        f"invalid definition: {'; '.join(errors)}",
                        f"definizione non valida: {'; '.join(errors)}",
                    )
                )
            before = (patch.definitions or {}).get(op.id)
            changed = _with_definitions(patch, {**(patch.definitions or {}), op.id: op.definition})
            undo: Operation = (
                SetDefinition(id=op.id, definition=before) if before else RemoveDefinition(id=op.id)
            )
            return _realigned(changed, op.id, catalog, [undo])
        case SetScene():
            scene = op.scene
            nxt = patch.model_copy(update={"scenes": {**(patch.scenes or {}), op.id: scene}})
            probe = nxt.model_copy(update={"scenes": {op.id: scene}, "tempo": None})
            errors = scene_errors(probe, catalog)
            if errors:
                raise OperationError(
                    say(
                        f"invalid scene: {'; '.join(errors)}",
                        f"scena non valida: {'; '.join(errors)}",
                    )
                )
            previous = (patch.scenes or {}).get(op.id)
            back: Operation = (
                SetScene(id=op.id, scene=previous) if previous else RemoveScene(id=op.id)
            )
            return Applied(nxt, [back])
        case RemoveScene():
            previous = (patch.scenes or {}).get(op.id)
            if previous is None:
                raise OperationError(
                    say(f'there is no scene "{op.id}"', f'la scena "{op.id}" non esiste')
                )
            rest = {k: v for k, v in (patch.scenes or {}).items() if k != op.id}
            return Applied(
                patch.model_copy(update={"scenes": rest or None}),
                [SetScene(id=op.id, scene=previous)],
            )
        case RecallScene():
            recalled = (patch.scenes or {}).get(op.id)
            if recalled is None:
                raise OperationError(
                    say(f'there is no scene "{op.id}"', f'la scena "{op.id}" non esiste')
                )
            morph = op.morph_s if op.morph_s is not None else 0.0
            if not math.isfinite(morph) or not 0 <= morph <= MAX_MORPH_S:
                raise OperationError(
                    say(
                        f"the glide goes from 0 to {js_number(MAX_MORPH_S)} seconds",
                        f"lo scivolamento va da 0 a {js_number(MAX_MORPH_S)} secondi",
                    )
                )
            restore: list[Operation] = []
            modules = []
            for m in patch.modules:
                params = dict(m.params)
                touched = False
                for key, value in recalled.values.items():
                    ref = scene_key(key)
                    if ref is None or ref[0] != m.id:
                        continue
                    touched = True
                    if params.get(ref[1]) != value:
                        restore.append(SetParam(module=m.id, param=ref[1], value=params[ref[1]]))
                    params[ref[1]] = value
                modules.append(m.model_copy(update={"params": params}) if touched else m)
            return Applied(patch.model_copy(update={"modules": modules}), restore)
        case SetTempo():
            nxt = patch.model_copy(update={"tempo": op.tempo})
            if op.tempo is not None:
                errors = scene_errors(nxt.model_copy(update={"scenes": None}), catalog)
                if errors:
                    raise OperationError(
                        say(
                            f"invalid tempo: {'; '.join(errors)}",
                            f"tempo non valido: {'; '.join(errors)}",
                        )
                    )
            return Applied(nxt, [SetTempo(tempo=patch.tempo)])
        case RemoveDefinition():
            before = (patch.definitions or {}).get(op.id)
            if before is None:
                raise OperationError(
                    say(f'there is no definition "{op.id}"', f'la definizione "{op.id}" non esiste')
                )
            user = next((m for m in patch.modules if m.type == f"{SUB_PREFIX}{op.id}"), None)
            if user is not None:
                raise OperationError(
                    say(
                        f'the definition "{op.id}" is used by "{user.id}"',
                        f'la definizione "{op.id}" è usata da "{user.id}"',
                    )
                )
            kept = {k: d for k, d in (patch.definitions or {}).items() if k != op.id}
            return Applied(
                _with_definitions(patch, kept), [SetDefinition(id=op.id, definition=before)]
            )
        case _:
            assert not isinstance(op, SetScene | RemoveScene | RecallScene | SetTempo)
            if op.definition is None:
                graph = _apply_to_graph(patch, op, patch_catalog(catalog, patch))
                return Applied(_as_patch(patch, graph.graph), graph.inverse)
            definition_id = op.definition
            definition = (patch.definitions or {}).get(definition_id)
            if definition is None:
                raise OperationError(
                    say(
                        f'there is no definition "{definition_id}"',
                        f'la definizione "{definition_id}" non esiste',
                    )
                )
            inside = op.model_copy(update={"definition": None})
            inside_applied = _apply_to_graph(definition.patch, inside, inner_catalog(catalog))
            inner = inside_applied.graph
            patched = _with_definitions(
                patch,
                {
                    **(patch.definitions or {}),
                    definition_id: definition.model_copy(update={"patch": inner}),
                },
            )
            inverse = [
                o.model_copy(update={"definition": definition_id}) for o in inside_applied.inverse
            ]
            return _realigned(patched, definition_id, catalog, inverse)


# The longest glide of a recalled scene, in seconds.
MAX_MORPH_S = 60.0


def _scenes_in_line(applied: Applied, catalog: Catalog) -> Applied:
    """Scenes keep only values of knobs the patch still has, and the tempo a clock that is still
    there: a module removed takes its values with it, in the same step. The inverse puts the
    scenes and the tempo back after the module."""
    patch = applied.patch
    if not patch.scenes and patch.tempo is None:
        return applied
    scope = patch_catalog(catalog, patch)

    def knows(key: str) -> bool:
        ref = scene_key(key)
        module = next((m for m in patch.modules if ref and m.id == ref[0]), None)
        spec = scope.module(module.type) if module else None
        return bool(spec and ref and spec.param(ref[1]))

    inverse: list[Operation] = []
    scenes: dict[str, Scene] = {}
    for scene_id, scene in (patch.scenes or {}).items():
        values = {k: v for k, v in scene.values.items() if knows(k)}
        if len(values) != len(scene.values):
            inverse.append(SetScene(id=scene_id, scene=scene))
        scenes[scene_id] = scene.model_copy(update={"values": values})
    tempo = patch.tempo
    if tempo is not None and scene_errors(patch.model_copy(update={"scenes": None}), catalog):
        inverse.append(SetTempo(tempo=tempo))
        tempo = None
    if not inverse:
        return applied
    update: dict[str, Any] = {"tempo": tempo}
    if patch.scenes:
        update["scenes"] = scenes
    return Applied(patch.model_copy(update=update), [*applied.inverse, *inverse])


def _realigned(patch: Patch, definition_id: str, catalog: Catalog, inverse: list[Any]) -> Applied:
    """After the face of a definition changed: the cables of its instances that end on a jack
    no longer there are unplugged, in the same operation; the inverse puts the definition back
    first, then the cables."""
    spec = patch_catalog(catalog, patch).module(f"{SUB_PREFIX}{definition_id}")
    instances = {m.id for m in patch.modules if m.type == f"{SUB_PREFIX}{definition_id}"}
    if spec is None or not instances:
        return Applied(patch, inverse)
    # The instances' values follow the exposed knobs: new ones at their default, gone ones away,
    # the others kept inside their range. Undo sets back the values that changed.
    restore: list[Operation] = []
    modules = []
    for m in patch.modules:
        if m.id not in instances:
            modules.append(m)
            continue
        params = {p.id: min(p.max, max(p.min, m.params.get(p.id, p.default))) for p in spec.params}
        restore += [
            SetParam(module=m.id, param=k, value=v)
            for k, v in m.params.items()
            if params.get(k) != v
        ]
        modules.append(m.model_copy(update={"params": params}))
    patch = patch.model_copy(update={"modules": modules})
    inverse = [*inverse, *restore]

    def fits(c: Cable) -> bool:
        source_ok = c.from_.module not in instances or any(
            p.id == c.from_.port for p in spec.outputs
        )
        target_ok = (
            c.to.module not in instances
            or any(p.id == c.to.port for p in spec.inputs)
            or spec.param(c.to.port) is not None
        )
        return source_ok and target_ok

    reconnect: list[Operation] = [
        _connect_op(c, i) for i, c in enumerate(patch.cables) if not fits(c)
    ]
    if not reconnect:
        return Applied(patch, inverse)
    kept = [c for c in patch.cables if fits(c)]
    return Applied(patch.model_copy(update={"cables": kept}), [*inverse, *reconnect])


def _with_definitions(patch: Patch, definitions: dict[str, Definition]) -> Patch:
    """The patch with these definitions; the key goes away with the last one."""
    return patch.model_copy(update={"definitions": definitions or None})


def _as_patch(patch: Patch, graph: Patch | InnerPatch) -> Patch:
    """The patch with the modules, cables and layout of a changed graph."""
    return patch.model_copy(
        update={"modules": graph.modules, "cables": graph.cables, "layout": graph.layout}
    )


@dataclass(frozen=True)
class _GraphApplied[G: (Patch, InnerPatch)]:
    graph: G
    inverse: list[Operation]


def _apply_to_graph[G: (Patch, InnerPatch)](
    patch: G, op: GraphOperation, catalog: Catalog
) -> _GraphApplied[G]:
    """One operation on a graph: the patch's own modules, cables and layout, or a definition's
    inside, with the catalog that names its modules."""
    match op:
        case AddModule():
            return _add_module(patch, op, catalog)
        case RemoveModule():
            knob = next(
                (k for k in patch.macros or [] if any(t.module == op.id for t in k.targets)),
                None,
            )
            if knob is not None:
                raise OperationError(
                    say(
                        f'"{op.id}" is moved by the exposed knob "{knob.id}": '
                        "remove the knob first",
                        f'"{op.id}" è mosso dalla manopola esposta "{knob.id}": '
                        "togli prima la manopola",
                    )
                )
            return _remove_module(patch, op)
        case MoveModule():
            before = patch.layout.modules.get(op.id)
            if before is None or _find_module(patch, op.id) is None:
                raise OperationError(
                    say(f'there is no module "{op.id}"', f'il modulo "{op.id}" non esiste')
                )
            if not (math.isfinite(op.position.x) and math.isfinite(op.position.y)):
                raise OperationError(say("invalid position", "posizione non valida"))
            positions = {**patch.layout.modules, op.id: op.position}
            return _GraphApplied(
                _with_layout(patch, modules=positions),
                [MoveModule(id=op.id, position=before)],
            )
        case Connect():
            return _connect(patch, op, catalog)
        case Disconnect():
            key = cable_key(op)
            index = _find_cable(patch, key)
            if index < 0:
                raise OperationError(say(f"there is no cable {key}", f"il cavo {key} non esiste"))
            cables = [c for i, c in enumerate(patch.cables) if i != index]
            return _GraphApplied(
                patch.model_copy(update={"cables": cables}),
                [_connect_op(patch.cables[index], index)],
            )
        case SetAmount():
            return _set_amount(patch, op)
        case SetParam():
            module = _find_module(patch, op.module)
            if module is None:
                raise OperationError(
                    say(f'there is no module "{op.module}"', f'il modulo "{op.module}" non esiste')
                )
            spec = _check_param(catalog, module.type, module.id, op.param, op.value)
            # A valid patch carries every parameter; the default only covers a broken one.
            old_value = module.params.get(op.param, spec.default)
            modules = [
                m.model_copy(update={"params": {**m.params, op.param: op.value}})
                if m.id == op.module
                else m
                for m in patch.modules
            ]
            return _GraphApplied(
                patch.model_copy(update={"modules": modules}),
                [SetParam(module=op.module, param=op.param, value=old_value)],
            )
        case SetFrame():
            errors = frame_errors(op.id, op.frame)
            if errors:
                raise OperationError(
                    say(
                        f"invalid frame: {'; '.join(errors)}",
                        f"cornice non valida: {'; '.join(errors)}",
                    )
                )
            old_frame = (patch.layout.frames or {}).get(op.id)
            frames = {**(patch.layout.frames or {}), op.id: op.frame}
            undo: Operation = (
                SetFrame(id=op.id, frame=old_frame) if old_frame else RemoveFrame(id=op.id)
            )
            return _GraphApplied(_with_frames(patch, frames), [undo])
        case RemoveFrame():
            old_frame = (patch.layout.frames or {}).get(op.id)
            if old_frame is None:
                raise OperationError(
                    say(f'there is no frame "{op.id}"', f'la cornice "{op.id}" non esiste')
                )
            frames = {k: f for k, f in (patch.layout.frames or {}).items() if k != op.id}
            return _GraphApplied(_with_frames(patch, frames), [SetFrame(id=op.id, frame=old_frame)])
        case SetLabel():
            module = _find_module(patch, op.module)
            if module is None:
                raise OperationError(
                    say(f'there is no module "{op.module}"', f'il modulo "{op.module}" non esiste')
                )
            label = _check_label(op.label) if op.label else None
            modules = [
                m.model_copy(update={"label": label}) if m.id == op.module else m
                for m in patch.modules
            ]
            return _GraphApplied(
                patch.model_copy(update={"modules": modules}),
                [SetLabel(module=op.module, label=module.label or "")],
            )
        case SetMacro():
            macros = list(patch.macros or [])
            at = next((i for i, m in enumerate(macros) if m.id == op.macro.id), -1)
            previous = macros[at] if at >= 0 else None
            if at >= 0:
                macros[at] = op.macro
            else:
                _insert(macros, op.index, op.macro)
            graph = patch.model_copy(update={"macros": macros})
            problems = macro_errors(graph, catalog)
            if problems:
                raise OperationError(
                    say(
                        f"invalid exposed knob: {'; '.join(problems)}",
                        f"manopola esposta non valida: {'; '.join(problems)}",
                    )
                )
            back: Operation = (
                SetMacro(macro=previous) if previous is not None else RemoveMacro(id=op.macro.id)
            )
            return _GraphApplied(graph, [back])
        case RemoveMacro():
            macros = list(patch.macros or [])
            index = next((i for i, m in enumerate(macros) if m.id == op.id), -1)
            if index < 0:
                raise OperationError(
                    say(
                        f'there is no exposed knob "{op.id}"',
                        f'la manopola esposta "{op.id}" non esiste',
                    )
                )
            rest = [m for m in macros if m.id != op.id]
            return _GraphApplied(
                patch.model_copy(update={"macros": rest or None}),
                [SetMacro(macro=macros[index], index=index)],
            )


def free_module_id(patch: Patch | InnerPatch, catalog: Catalog, module_type: str) -> str:
    """The first free id named after the module's character: "cristallo-1", "cristallo-2"...

    Same rule as freeModuleId in TypeScript: accents dropped, lowercase ASCII, numbered.
    """
    scope = patch_catalog(catalog, patch) if isinstance(patch, Patch) else catalog
    spec = scope.module(module_type)
    label = spec.label if spec else module_type
    base = re.sub(r"[̀-ͯ]", "", unicodedata.normalize("NFD", label)).lower()
    base = re.sub(r"[^a-z0-9]+", "-", base).strip("-") or "modulo"
    n = 1
    while _find_module(patch, f"{base}-{n}") is not None:
        n += 1
    return f"{base}-{n}"


def _add_module[G: (Patch, InnerPatch)](
    patch: G, op: AddModule, catalog: Catalog
) -> _GraphApplied[G]:
    if not MODULE_ID.fullmatch(op.id):
        raise OperationError(
            say(f'invalid module id: "{op.id}"', f'id di modulo non valido: "{op.id}"')
        )
    if _find_module(patch, op.id) is not None:
        raise OperationError(
            say(f'there is already a module "{op.id}"', f'il modulo "{op.id}" esiste già')
        )
    if catalog.module(op.type) is None:
        raise OperationError(
            say(f'unknown module type: "{op.type}"', f'tipo di modulo sconosciuto: "{op.type}"')
        )
    params = dict(with_all_params(PatchModule(id=op.id, type=op.type, params={}), catalog).params)
    for param, value in (op.params or {}).items():
        _check_param(catalog, op.type, op.id, param, value)
        params[param] = value
    label = _check_label(op.label) if op.label else None
    modules = list(patch.modules)
    _insert(modules, op.index, PatchModule(id=op.id, type=op.type, params=params, label=label))
    positions = {**patch.layout.modules, op.id: op.position}
    return _GraphApplied(
        _with_layout(patch.model_copy(update={"modules": modules}), modules=positions),
        [RemoveModule(id=op.id)],
    )


def _remove_module[G: (Patch, InnerPatch)](patch: G, op: RemoveModule) -> _GraphApplied[G]:
    index = next((i for i, m in enumerate(patch.modules) if m.id == op.id), -1)
    if index < 0:
        raise OperationError(
            say(f'there is no module "{op.id}"', f'il modulo "{op.id}" non esiste')
        )
    module = patch.modules[index]

    def touches(c: Cable) -> bool:
        return c.from_.module == op.id or c.to.module == op.id

    reconnect: list[Operation] = [
        _connect_op(c, i) for i, c in enumerate(patch.cables) if touches(c)
    ]
    positions = {k: p for k, p in patch.layout.modules.items() if k != op.id}
    # A valid patch has a position for every module; the origin only covers a broken one.
    position = patch.layout.modules.get(op.id, Position(x=0, y=0))
    restore = AddModule(
        id=module.id,
        type=module.type,
        params=dict(module.params),
        label=module.label,
        position=position,
        index=index,
    )
    updated = patch.model_copy(
        update={
            "modules": [m for m in patch.modules if m.id != op.id],
            "cables": [c for c in patch.cables if not touches(c)],
            "layout": patch.layout.model_copy(update={"modules": positions}),
        }
    )
    return _GraphApplied(updated, [restore, *reconnect])


def _connect[G: (Patch, InnerPatch)](patch: G, op: Connect, catalog: Catalog) -> _GraphApplied[G]:
    cable = Cable(from_=op.from_, to=op.to)
    _check_port(patch, catalog, cable.from_, "outputs")
    key = cable_key(cable)
    if _check_port(patch, catalog, cable.to, "inputs") == "param":
        if op.amount is None:
            raise OperationError(
                say(
                    f"the cable {key} goes into a parameter: it needs a depth",
                    f"il cavo {key} va in un parametro: serve la profondità",
                )
            )
        cable = cable.model_copy(update={"amount": _check_amount(op.amount)})
    elif op.amount is not None:
        raise OperationError(
            say(
                f"the cable {key} goes into an input: it has no depth",
                f"il cavo {key} va in un ingresso: non ha profondità",
            )
        )
    if _find_cable(patch, key) >= 0:
        raise OperationError(say(f"there is already a cable {key}", f"il cavo {key} esiste già"))
    cables = list(patch.cables)
    _insert(cables, op.index, cable)
    return _GraphApplied(
        patch.model_copy(update={"cables": cables}),
        [Disconnect(from_=cable.from_, to=cable.to)],
    )


def _set_amount[G: (Patch, InnerPatch)](patch: G, op: SetAmount) -> _GraphApplied[G]:
    key = cable_key(op)
    index = _find_cable(patch, key)
    if index < 0:
        raise OperationError(say(f"there is no cable {key}", f"il cavo {key} non esiste"))
    before = patch.cables[index].amount
    if before is None:
        raise OperationError(
            say(
                f"the cable {key} goes into an input: it has no depth",
                f"il cavo {key} va in un ingresso: non ha profondità",
            )
        )
    amount = _check_amount(op.amount)
    cables = [
        c.model_copy(update={"amount": amount}) if i == index else c
        for i, c in enumerate(patch.cables)
    ]
    return _GraphApplied(
        patch.model_copy(update={"cables": cables}),
        [SetAmount(from_=op.from_, to=op.to, amount=before)],
    )


def _connect_op(cable: Cable, index: int) -> Connect:
    """The operation that puts a cable back where it was, with its amount if it has one."""
    return Connect(from_=cable.from_, to=cable.to, amount=cable.amount, index=index)


def _check_amount(amount: float) -> float:
    if not math.isfinite(amount) or abs(amount) > MAX_AMOUNT:
        limit = js_number(MAX_AMOUNT)
        raise OperationError(
            say(
                f"depth {js_number(amount)} is outside -{limit}..{limit}",
                f"profondità {js_number(amount)} fuori dall'intervallo -{limit}..{limit}",
            )
        )
    return amount


def _insert[T](items: list[T], index: int | None, item: T) -> None:
    # list.insert clamps like Array.prototype.splice, negative indexes included.
    items.insert(len(items) if index is None else index, item)


def _with_layout[G: (Patch, InnerPatch)](patch: G, modules: dict[str, Position]) -> G:
    return patch.model_copy(update={"layout": patch.layout.model_copy(update={"modules": modules})})


def _with_frames[G: (Patch, InnerPatch)](patch: G, frames: dict[str, Frame]) -> G:
    """The patch with these frames; the key goes away with the last one, as in TypeScript."""
    layout = patch.layout.model_copy(update={"frames": frames or None})
    return patch.model_copy(update={"layout": layout})


def _find_module(patch: Patch | InnerPatch, module_id: str) -> PatchModule | None:
    return next((m for m in patch.modules if m.id == module_id), None)


def _find_cable(patch: Patch | InnerPatch, key: str) -> int:
    return next((i for i, c in enumerate(patch.cables) if cable_key(c) == key), -1)


def _check_port(
    patch: Patch | InnerPatch, catalog: Catalog, ref: PortRef, side: Literal["inputs", "outputs"]
) -> Literal["port", "param"]:
    """Where a cable end lands: a port, or a parameter for the input side (patch v3)."""
    module = _find_module(patch, ref.module)
    if module is None:
        raise OperationError(
            say(f'there is no module "{ref.module}"', f'il modulo "{ref.module}" non esiste')
        )
    spec = catalog.module(module.type)
    ports = (spec.inputs if side == "inputs" else spec.outputs) if spec else []
    if any(p.id == ref.port for p in ports):
        return "port"
    if side == "inputs" and spec is not None and spec.param(ref.port) is not None:
        return "param"
    named = f'"{ref.port}"'
    raise OperationError(
        say(f'"{ref.module}" has no input {named}', f'"{ref.module}" non ha l\'ingresso {named}')
        if side == "inputs"
        else say(
            f'"{ref.module}" has no output {named}', f'"{ref.module}" non ha l\'uscita {named}'
        )
    )


def _check_param(
    catalog: Catalog, module_type: str, module_id: str, param: str, value: float
) -> ParamSpec:
    spec = catalog.module(module_type)
    p = spec.param(param) if spec else None
    if p is None:
        raise OperationError(
            say(
                f'"{module_id}" has no parameter "{param}"',
                f'"{module_id}" non ha il parametro "{param}"',
            )
        )
    if not math.isfinite(value) or value < p.min or value > p.max:
        limits = f"{js_number(p.min)}..{js_number(p.max)}"
        raise OperationError(
            say(
                f'"{module_id}.{param}" is {js_number(value)}, outside {limits}',
                f'"{module_id}.{param}" vale {js_number(value)}, fuori dall\'intervallo {limits}',
            )
        )
    return p


def _check_label(label: str) -> str:
    trimmed = label.strip()
    if not trimmed or len(trimmed) > LABEL_MAX:
        raise OperationError(
            say(
                f"a name has 1 to {LABEL_MAX} characters",
                f"un nome va da 1 a {LABEL_MAX} caratteri",
            )
        )
    return trimmed
