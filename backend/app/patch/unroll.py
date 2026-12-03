"""Unrolling: a patch with sub-patches becomes the modules and cables the engine knows
(docs/features/subpatch.md#Srotolamento).

The Python twin of engine/bindings/js/unroll.ts: same modules, same cables in the same order,
same errors; the shared cases in contracts/unroll run against both. The backend unrolls before
every render, so the engine plays the same patch as in the page.
"""

import math
from dataclasses import dataclass, field
from typing import Any, Literal

from app.engine.catalog import Catalog, ParamSpec
from app.patch.js_number import js_number
from app.patch.schema import (
    INLET,
    MAX_AMOUNT,
    OUTLET,
    SUB_PREFIX,
    InnerPatch,
    Macro,
    MacroTarget,
    Patch,
    PatchModule,
    inner_catalog,
)

# Exposed knobs map in the travel of a knob: linear, or in octaves on a logarithmic one. The
# logarithm and its inverse are written with + - * / only, in the same order as in TypeScript
# (engine/bindings/js/unroll.ts): those are exact in both languages, the math libraries are not,
# and the page and the backend must hand the engine the same numbers.
_LN2 = 0.6931471805599453


def _log2(value: float) -> float:
    n = 0
    m = value
    while m >= 2:
        m /= 2
        n += 1
    while m < 1:
        m *= 2
        n -= 1
    z = (m - 1) / (m + 1)
    z2 = z * z
    term = z
    total = 0.0
    for k in range(1, 60, 2):
        total += term / k
        term *= z2
    return n + (2 * total) / _LN2


def _exp2(x: float) -> float:
    n = math.floor(x)
    f = (x - n) * _LN2
    term = 1.0
    total = 1.0
    for k in range(1, 30):
        term = (term * f) / k
        total += term
    scale = 1.0
    for _ in range(abs(n)):
        scale *= 2
    return total * scale if n >= 0 else total / scale


def travel(scale: Literal["linear", "log"], value: float) -> float:
    """A knob's value in its travel: itself, or octaves on a logarithmic knob."""
    return _log2(value) if scale == "log" else value


def from_travel(scale: Literal["linear", "log"], x: float) -> float:
    """A point of a knob's travel as its value."""
    return _exp2(x) if scale == "log" else x


def macro_position(macro: Macro, value: float) -> float:
    """Where a value of an exposed knob sits in its travel, from 0 (min) to 1 (max)."""
    v = min(macro.max, max(macro.min, value))
    low = travel(macro.scale, macro.min)
    return (travel(macro.scale, v) - low) / (travel(macro.scale, macro.max) - low)


def target_value(param: ParamSpec, target: MacroTarget, position: float) -> float:
    """The value a target takes at a position of its exposed knob, on its parameter's steps."""
    low = travel(param.scale, target.min)
    high = travel(param.scale, target.max)
    value = from_travel(param.scale, low + position * (high - low))
    if param.step > 0:
        value = param.min + math.floor((value - param.min) / param.step + 0.5) * param.step
    return min(param.max, max(param.min, value))


def target_share(param: ParamSpec, target: MacroTarget) -> float:
    """The share of its parameter's travel a target covers: a cable into the knob moves it by
    this."""
    whole = travel(param.scale, param.max) - travel(param.scale, param.min)
    return (travel(param.scale, target.max) - travel(param.scale, target.min)) / whole


def _target_param(inside: InnerPatch, catalog: Catalog, target: MacroTarget) -> ParamSpec | None:
    module = next((m for m in inside.modules if m.id == target.module), None)
    spec = inner_catalog(catalog).module(module.type) if module else None
    return spec.param(target.param) if spec else None


def _macro_of(patch: Patch, instance: str, macro_id: str) -> tuple[InnerPatch, Macro] | None:
    module = next((m for m in patch.modules if m.id == instance), None)
    definition = definition_of(module) if module else None
    found = (patch.definitions or {}).get(definition or "")
    if found is None:
        return None
    macro = next((x for x in found.patch.macros or [] if x.id == macro_id), None)
    return (found.patch, macro) if macro else None


@dataclass(frozen=True)
class Unrolled:
    """A patch unrolled: what the engine plays (JSON modules and cables), the problems that keep
    it from playing, and for each cable of the patch the unrolled cables it became part of."""

    sound: dict[str, Any]
    errors: list[str]
    cables_of: dict[str, list[str]] = field(default_factory=dict)


@dataclass(frozen=True)
class _Module:
    module: str
    port: str


@dataclass(frozen=True)
class _Jack:
    key: str


type _End = _Module | _Jack


@dataclass(frozen=True)
class _Edge:
    from_: _End
    to: _End
    amount: float | None
    # The key of the patch's own cable this edge is, for a cable outside sub-patches.
    key: str | None = None


def unrolled_id(instance: str, inner: str) -> str:
    """The id an inner module of an instance takes in the unrolled patch."""
    return f"{instance}/{inner}"


def definition_of(module: PatchModule) -> str | None:
    """The definition id of a sub-patch instance's type, or None for any other module."""
    return module.type[len(SUB_PREFIX) :] if module.type.startswith(SUB_PREFIX) else None


def _key(from_: _Module, to: _Module) -> str:
    return f"{from_.module}.{from_.port}>{to.module}.{to.port}"


def unroll_patch(patch: Patch, catalog: Catalog) -> Unrolled:
    """The sound of a patch with its sub-patches unrolled: each inner module of an instance
    becomes "<instance>/<module>", inlets and outlets disappear and the cables through them
    join. Modules keep their place; the engine orders them by id anyway."""
    definitions = patch.definitions or {}
    instances: dict[str, str] = {}
    modules: list[dict[str, Any]] = []
    edges: list[_Edge] = []
    for m in patch.modules:
        definition = definition_of(m)
        if definition is None:
            modules.append({"id": m.id, "type": m.type, "params": dict(m.params)})
            continue
        found = definitions.get(definition)
        if found is None:
            continue
        inside = found.patch
        instances[m.id] = definition
        jacks = {inner.id: inner.type for inner in inside.modules}
        # An exposed knob sets the parameters it moves; the others keep the definition's values.
        knobs: dict[str, float] = {}
        for macro in inside.macros or []:
            position = macro_position(macro, m.params.get(macro.id, macro.default))
            for target in macro.targets:
                param = _target_param(inside, catalog, target)
                if param is not None:
                    knobs[f"{target.module}.{target.param}"] = target_value(param, target, position)
        for inner in inside.modules:
            if inner.type in (INLET, OUTLET):
                continue
            params = {
                key: knobs.get(f"{inner.id}.{key}", value) for key, value in inner.params.items()
            }
            modules.append(
                {"id": unrolled_id(m.id, inner.id), "type": inner.type, "params": params}
            )
        for c in inside.cables:
            from_: _End = (
                _Jack(f"{m.id}>{c.from_.module}")
                if jacks.get(c.from_.module) == INLET
                else _Module(unrolled_id(m.id, c.from_.module), c.from_.port)
            )
            to: _End = (
                _Jack(f"{m.id}<{c.to.module}")
                if jacks.get(c.to.module) == OUTLET
                else _Module(unrolled_id(m.id, c.to.module), c.to.port)
            )
            edges.append(_Edge(from_, to, c.amount))
    for c in patch.cables:
        original = f"{c.from_.module}.{c.from_.port}>{c.to.module}.{c.to.port}"
        # A cable into an exposed knob reaches every parameter it moves, by the share it covers.
        knob = _macro_of(patch, c.to.module, c.to.port) if c.to.module in instances else None
        if knob is not None and c.amount is not None:
            source: _End = (
                _Jack(f"{c.from_.module}<{c.from_.port}")
                if c.from_.module in instances
                else _Module(c.from_.module, c.from_.port)
            )
            inside_of, macro = knob
            for target in macro.targets:
                param = _target_param(inside_of, catalog, target)
                if param is None:
                    continue
                into = _Module(unrolled_id(c.to.module, target.module), target.param)
                edges.append(_Edge(source, into, c.amount * target_share(param, target), original))
            continue
        from_ = (
            _Jack(f"{c.from_.module}<{c.from_.port}")
            if c.from_.module in instances
            else _Module(c.from_.module, c.from_.port)
        )
        to = (
            _Jack(f"{c.to.module}>{c.to.port}")
            if c.to.module in instances
            else _Module(c.to.module, c.to.port)
        )
        edges.append(_Edge(from_, to, c.amount, original))

    leaving: dict[str, list[_Edge]] = {}
    for e in edges:
        if isinstance(e.from_, _Jack):
            leaving.setdefault(e.from_.key, []).append(e)
    cables: list[dict[str, Any]] = []
    index: dict[str, int] = {}
    errors: list[str] = []
    cables_of: dict[str, list[str]] = {}

    def emit(from_: _Module, to: _Module, amount: float | None, through: list[str]) -> None:
        key = _key(from_, to)
        for original in through:
            keys = cables_of.setdefault(original, [])
            if key not in keys:
                keys.append(key)
        at = index.get(key)
        if at is None:
            cable: dict[str, Any] = {
                "from": {"module": from_.module, "port": from_.port},
                "to": {"module": to.module, "port": to.port},
            }
            if amount is not None:
                cable["amount"] = amount
            index[key] = len(cables)
            cables.append(cable)
            return
        twin = cables[at]
        if "amount" not in twin or amount is None:
            errors.append(f"the sub-patches send {key} twice into the same input")
            return
        total = twin["amount"] + amount
        if abs(total) > MAX_AMOUNT:
            errors.append(
                f"the sub-patches add up cable {key} to amount {js_number(total)}, "
                f"outside ±{js_number(MAX_AMOUNT)}"
            )
        twin["amount"] = total

    def follow(source: _Module, edge: _Edge, seen: frozenset[str], through: list[str]) -> None:
        path = through if edge.key is None else [*through, edge.key]
        if isinstance(edge.to, _Module):
            emit(source, edge.to, edge.amount, path)
            return
        if edge.to.key in seen:
            return
        nxt = seen | {edge.to.key}
        for out in leaving.get(edge.to.key, []):
            follow(source, out, nxt, path)

    for e in edges:
        if isinstance(e.from_, _Module):
            follow(e.from_, e, frozenset(), [])
    return Unrolled({"modules": modules, "cables": cables}, errors, cables_of)


def unrolled_params(
    patch: Patch, catalog: Catalog, module: str, param: str, value: float
) -> list[dict[str, Any]]:
    """A parameter change of the patch as changes of the unrolled patch: a module outside
    sub-patches and an unrolled inner module ("<instance>/<module>") are the same module, an
    instance's exposed knob is every parameter it moves; anything else is not a parameter the
    engine has, and gives none."""
    instance_id, slash, inner_id = module.partition("/")
    if not slash:
        found = next((m for m in patch.modules if m.id == module), None)
        if found is None:
            return []
        if definition_of(found) is None:
            return [{"module": module, "param": param, "value": value}]
        knob = _macro_of(patch, module, param)
        if knob is None:
            return []
        inside, macro = knob
        position = macro_position(macro, value)
        changes = []
        for target in macro.targets:
            spec = _target_param(inside, catalog, target)
            if spec is not None:
                changes.append(
                    {
                        "module": unrolled_id(module, target.module),
                        "param": target.param,
                        "value": target_value(spec, target, position),
                    }
                )
        return changes
    instance = next((m for m in patch.modules if m.id == instance_id), None)
    definition = definition_of(instance) if instance else None
    holder = (patch.definitions or {}).get(definition or "")
    inner = next((m for m in holder.patch.modules if m.id == inner_id), None) if holder else None
    if inner is None or inner.type in (INLET, OUTLET):
        return []
    return [{"module": module, "param": param, "value": value}]


def module_type_at(patch: Patch, module: str) -> str | None:
    """The type of a module of the patch, or of an inner module by its unrolled id
    ("<instance>/<module>"); None for an inlet, an outlet or a module that is not there."""
    instance_id, slash, inner_id = module.partition("/")
    found = next((m for m in patch.modules if m.id == instance_id), None)
    if found is None:
        return None
    if not slash:
        return found.type
    definition = definition_of(found)
    inside = (patch.definitions or {}).get(definition or "")
    inner = next((m for m in inside.patch.modules if m.id == inner_id), None) if inside else None
    return None if inner is None or inner.type in (INLET, OUTLET) else inner.type
