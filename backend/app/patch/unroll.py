"""Unrolling: a patch with sub-patches becomes the modules and cables the engine knows
(docs/features/subpatch.md#Srotolamento).

The Python twin of engine/bindings/js/unroll.ts: same modules, same cables in the same order,
same errors; the shared cases in contracts/unroll run against both. The backend unrolls before
every render, so the engine plays the same patch as in the page.
"""

from dataclasses import dataclass, field
from typing import Any

from app.patch.js_number import js_number
from app.patch.schema import (
    INLET,
    MAX_AMOUNT,
    OUTLET,
    SUB_PREFIX,
    Patch,
    PatchModule,
)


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


def unroll_patch(patch: Patch) -> Unrolled:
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
        for inner in inside.modules:
            if inner.type in (INLET, OUTLET):
                continue
            modules.append(
                {
                    "id": unrolled_id(m.id, inner.id),
                    "type": inner.type,
                    "params": dict(inner.params),
                }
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
        original = f"{c.from_.module}.{c.from_.port}>{c.to.module}.{c.to.port}"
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


def unrolled_params(patch: Patch, module: str, param: str, value: float) -> list[dict[str, Any]]:
    """A parameter change of the patch as changes of the unrolled patch: a module outside
    sub-patches and an unrolled inner module ("<instance>/<module>") are the same module;
    anything else is not a parameter the engine has, and gives none."""
    instance_id, slash, inner_id = module.partition("/")
    if not slash:
        found = next((m for m in patch.modules if m.id == module), None)
        if found is None or definition_of(found) is not None:
            return []
        return [{"module": module, "param": param, "value": value}]
    instance = next((m for m in patch.modules if m.id == instance_id), None)
    definition = definition_of(instance) if instance else None
    inside = (patch.definitions or {}).get(definition or "")
    inner = next((m for m in inside.patch.modules if m.id == inner_id), None) if inside else None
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
