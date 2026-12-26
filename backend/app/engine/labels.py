"""The English names of the modules, over the catalog of the engine, whose names are Italian.

engine/modules/labels.en.json has a name for every module, jack, parameter and option; the page
reads the same file when it is in English. Everything the MCP server says to a model goes
through here. Types, port and parameter ids do not change with the language, and neither do the
ids of new modules, which come from the Italian name.
"""

from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict, TypeAdapter

from app.core.config import get_settings
from app.engine.catalog import ModuleSpec, ParamSpec, PortSpec


class _Names(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ParamNames(_Names):
    """The English names of a parameter; the unit only where it differs from the engine's."""

    label: str
    unit: str | None = None
    options: tuple[str, ...] = ()


class ModuleNames(_Names):
    """The English names of a module type: its own, its jacks' and its parameters', by id."""

    label: str
    kind: str
    inputs: dict[str, str]
    outputs: dict[str, str]
    params: dict[str, ParamNames]


# The jacks of a sub-patch are not in the engine: app/patch/schema.py declares them.
_SUBPATCH_JACKS = {
    "inlet": ModuleNames(
        label="Inlet",
        kind="sub-patch inlet",
        inputs={},
        outputs={"out": "Signal"},
        params={},
    ),
    "outlet": ModuleNames(
        label="Outlet",
        kind="sub-patch outlet",
        inputs={"in": "Signal"},
        outputs={},
        params={},
    ),
}


def load_names(path: Path) -> dict[str, ModuleNames]:
    """The names in a labels file, by module type."""
    return TypeAdapter(dict[str, ModuleNames]).validate_json(path.read_bytes())


@lru_cache
def english_names() -> dict[str, ModuleNames]:
    """The English names of every module type of the engine, loaded once per process."""
    return load_names(get_settings().module_labels)


def _ports(ports: list[PortSpec], names: dict[str, str]) -> list[PortSpec]:
    return [p.model_copy(update={"label": names[p.id]}) for p in ports]


def _param(param: ParamSpec, names: ParamNames) -> ParamSpec:
    unit = param.unit if names.unit is None else names.unit
    return param.model_copy(update={"label": names.label, "unit": unit, "options": names.options})


def in_english(spec: ModuleSpec) -> ModuleSpec:
    """The same module with its English names. A sub-patch instance keeps the names its author
    gave it."""
    names = _SUBPATCH_JACKS.get(spec.type) or english_names().get(spec.type)
    if names is None:
        return spec
    return spec.model_copy(
        update={
            "label": names.label,
            "kind": names.kind,
            "inputs": _ports(spec.inputs, names.inputs),
            "outputs": _ports(spec.outputs, names.outputs),
            "params": [_param(p, names.params[p.id]) for p in spec.params],
        }
    )
