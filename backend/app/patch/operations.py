"""Every change to a patch is an operation: plain data with an inverse.

The Python twin of frontend/src/features/patch/lib/operations.ts: same operations, same
results, same inverses and the same error messages. The shared cases in contracts/operations
run against both. The one deliberate difference: replace_patch checks the incoming patch,
because here it arrives from the network (see patch_errors).
"""

import math
import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

from app.engine.catalog import Catalog, ParamSpec
from app.patch.js_number import js_number
from app.patch.operation_models import (
    AddModule,
    Connect,
    Disconnect,
    MoveModule,
    Operation,
    RemoveFrame,
    RemoveModule,
    ReplacePatch,
    SetAmount,
    SetFrame,
    SetParam,
)
from app.patch.schema import (
    MAX_AMOUNT,
    MODULE_ID,
    Cable,
    Frame,
    Patch,
    PatchModule,
    PortRef,
    Position,
    cable_key,
    frame_errors,
    patch_errors,
    with_all_params,
)


class OperationError(Exception):
    """An operation that cannot apply to this patch; the message is for the user, in Italian.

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
    """Applies one operation; never mutates the patch it receives."""
    match op:
        case AddModule():
            return _add_module(patch, op, catalog)
        case RemoveModule():
            return _remove_module(patch, op)
        case MoveModule():
            before = patch.layout.modules.get(op.id)
            if before is None or _find_module(patch, op.id) is None:
                raise OperationError(f'il modulo "{op.id}" non esiste')
            if not (math.isfinite(op.position.x) and math.isfinite(op.position.y)):
                raise OperationError("posizione non valida")
            positions = {**patch.layout.modules, op.id: op.position}
            return Applied(
                _with_layout(patch, modules=positions),
                [MoveModule(id=op.id, position=before)],
            )
        case Connect():
            return _connect(patch, op, catalog)
        case Disconnect():
            key = cable_key(op)
            index = _find_cable(patch, key)
            if index < 0:
                raise OperationError(f"il cavo {key} non esiste")
            cables = [c for i, c in enumerate(patch.cables) if i != index]
            return Applied(
                patch.model_copy(update={"cables": cables}),
                [_connect_op(patch.cables[index], index)],
            )
        case SetAmount():
            return _set_amount(patch, op)
        case SetParam():
            module = _find_module(patch, op.module)
            if module is None:
                raise OperationError(f'il modulo "{op.module}" non esiste')
            spec = _check_param(catalog, module.type, module.id, op.param, op.value)
            # A valid patch carries every parameter; the default only covers a broken one.
            old_value = module.params.get(op.param, spec.default)
            modules = [
                m.model_copy(update={"params": {**m.params, op.param: op.value}})
                if m.id == op.module
                else m
                for m in patch.modules
            ]
            return Applied(
                patch.model_copy(update={"modules": modules}),
                [SetParam(module=op.module, param=op.param, value=old_value)],
            )
        case SetFrame():
            errors = frame_errors(op.id, op.frame)
            if errors:
                raise OperationError(f"cornice non valida: {'; '.join(errors)}")
            old_frame = (patch.layout.frames or {}).get(op.id)
            frames = {**(patch.layout.frames or {}), op.id: op.frame}
            undo: Operation = (
                SetFrame(id=op.id, frame=old_frame) if old_frame else RemoveFrame(id=op.id)
            )
            return Applied(_with_frames(patch, frames), [undo])
        case RemoveFrame():
            old_frame = (patch.layout.frames or {}).get(op.id)
            if old_frame is None:
                raise OperationError(f'la cornice "{op.id}" non esiste')
            frames = {k: f for k, f in (patch.layout.frames or {}).items() if k != op.id}
            return Applied(_with_frames(patch, frames), [SetFrame(id=op.id, frame=old_frame)])
        case ReplacePatch():
            errors = patch_errors(op.patch, catalog)
            if errors:
                raise OperationError(f"patch non valida: {'; '.join(errors)}")
            return Applied(op.patch, [ReplacePatch(patch=patch)])


def free_module_id(patch: Patch, catalog: Catalog, module_type: str) -> str:
    """The first free id named after the module's character: "cristallo-1", "cristallo-2"...

    Same rule as freeModuleId in TypeScript: accents dropped, lowercase ASCII, numbered.
    """
    spec = catalog.module(module_type)
    label = spec.label if spec else module_type
    base = re.sub(r"[̀-ͯ]", "", unicodedata.normalize("NFD", label)).lower()
    base = re.sub(r"[^a-z0-9]+", "-", base).strip("-") or "modulo"
    n = 1
    while _find_module(patch, f"{base}-{n}") is not None:
        n += 1
    return f"{base}-{n}"


def _add_module(patch: Patch, op: AddModule, catalog: Catalog) -> Applied:
    if not MODULE_ID.fullmatch(op.id):
        raise OperationError(f'id di modulo non valido: "{op.id}"')
    if _find_module(patch, op.id) is not None:
        raise OperationError(f'il modulo "{op.id}" esiste già')
    if catalog.module(op.type) is None:
        raise OperationError(f'tipo di modulo sconosciuto: "{op.type}"')
    params = dict(with_all_params(PatchModule(id=op.id, type=op.type, params={}), catalog).params)
    for param, value in (op.params or {}).items():
        _check_param(catalog, op.type, op.id, param, value)
        params[param] = value
    modules = list(patch.modules)
    _insert(modules, op.index, PatchModule(id=op.id, type=op.type, params=params))
    positions = {**patch.layout.modules, op.id: op.position}
    return Applied(
        _with_layout(patch.model_copy(update={"modules": modules}), modules=positions),
        [RemoveModule(id=op.id)],
    )


def _remove_module(patch: Patch, op: RemoveModule) -> Applied:
    index = next((i for i, m in enumerate(patch.modules) if m.id == op.id), -1)
    if index < 0:
        raise OperationError(f'il modulo "{op.id}" non esiste')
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
    return Applied(updated, [restore, *reconnect])


def _connect(patch: Patch, op: Connect, catalog: Catalog) -> Applied:
    cable = Cable(from_=op.from_, to=op.to)
    _check_port(patch, catalog, cable.from_, "outputs")
    key = cable_key(cable)
    if _check_port(patch, catalog, cable.to, "inputs") == "param":
        if op.amount is None:
            raise OperationError(f"il cavo {key} va in un parametro: serve la profondità")
        cable = cable.model_copy(update={"amount": _check_amount(op.amount)})
    elif op.amount is not None:
        raise OperationError(f"il cavo {key} va in un ingresso: non ha profondità")
    if _find_cable(patch, key) >= 0:
        raise OperationError(f"il cavo {key} esiste già")
    cables = list(patch.cables)
    _insert(cables, op.index, cable)
    return Applied(
        patch.model_copy(update={"cables": cables}),
        [Disconnect(from_=cable.from_, to=cable.to)],
    )


def _set_amount(patch: Patch, op: SetAmount) -> Applied:
    key = cable_key(op)
    index = _find_cable(patch, key)
    if index < 0:
        raise OperationError(f"il cavo {key} non esiste")
    before = patch.cables[index].amount
    if before is None:
        raise OperationError(f"il cavo {key} va in un ingresso: non ha profondità")
    amount = _check_amount(op.amount)
    cables = [
        c.model_copy(update={"amount": amount}) if i == index else c
        for i, c in enumerate(patch.cables)
    ]
    return Applied(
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
            f"profondità {js_number(amount)} fuori dall'intervallo -{limit}..{limit}"
        )
    return amount


def _insert[T](items: list[T], index: int | None, item: T) -> None:
    # list.insert clamps like Array.prototype.splice, negative indexes included.
    items.insert(len(items) if index is None else index, item)


def _with_layout(patch: Patch, modules: dict[str, Position]) -> Patch:
    return patch.model_copy(update={"layout": patch.layout.model_copy(update={"modules": modules})})


def _with_frames(patch: Patch, frames: dict[str, Frame]) -> Patch:
    """The patch with these frames; the key goes away with the last one, as in TypeScript."""
    layout = patch.layout.model_copy(update={"frames": frames or None})
    return patch.model_copy(update={"layout": layout})


def _find_module(patch: Patch, module_id: str) -> PatchModule | None:
    return next((m for m in patch.modules if m.id == module_id), None)


def _find_cable(patch: Patch, key: str) -> int:
    return next((i for i, c in enumerate(patch.cables) if cable_key(c) == key), -1)


def _check_port(
    patch: Patch, catalog: Catalog, ref: PortRef, side: Literal["inputs", "outputs"]
) -> Literal["port", "param"]:
    """Where a cable end lands: a port, or a parameter for the input side (patch v3)."""
    module = _find_module(patch, ref.module)
    if module is None:
        raise OperationError(f'il modulo "{ref.module}" non esiste')
    spec = catalog.module(module.type)
    ports = (spec.inputs if side == "inputs" else spec.outputs) if spec else []
    if any(p.id == ref.port for p in ports):
        return "port"
    if side == "inputs" and spec is not None and spec.param(ref.port) is not None:
        return "param"
    kind = "ingresso" if side == "inputs" else "uscita"
    raise OperationError(f'"{ref.module}" non ha l\'{kind} "{ref.port}"')


def _check_param(
    catalog: Catalog, module_type: str, module_id: str, param: str, value: float
) -> ParamSpec:
    spec = catalog.module(module_type)
    p = spec.param(param) if spec else None
    if p is None:
        raise OperationError(f'"{module_id}" non ha il parametro "{param}"')
    if not math.isfinite(value) or value < p.min or value > p.max:
        raise OperationError(
            f'"{module_id}.{param}" vale {js_number(value)}, '
            f"fuori dall'intervallo {js_number(p.min)}..{js_number(p.max)}"
        )
    return p
