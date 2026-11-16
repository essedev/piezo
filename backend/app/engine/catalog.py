"""The module catalog (types, ports, parameters), read from engine.wasm.

The browser reads it from the same binary through the JavaScript binding, so the two sides
never disagree on what a module is. Mirrors the interfaces in engine/bindings/js/piezo_engine.ts.
"""

import sys
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.core.config import get_settings

# The catalog does not depend on the sample rate; the engine just needs one to start.
_CATALOG_SAMPLE_RATE = 48000


class _Spec(BaseModel):
    model_config = ConfigDict(frozen=True)


type SignalKind = Literal["audio", "control", "gate"]


class PortSpec(_Spec):
    """An input or output jack of a module, with the signal it carries or expects.

    audio is sound; control is pitch, envelopes, random values; gate is gates, triggers and
    clock ticks. A different kind may still be connected: the kind informs, it never forbids.
    """

    id: str
    label: str
    signal: SignalKind


class ParamSpec(_Spec):
    """A parameter with its range and default."""

    id: str
    label: str
    unit: str
    min: float
    max: float
    default: float
    step: float
    scale: Literal["linear", "log"]


class ModuleSpec(_Spec):
    """A module type as the engine declares it."""

    type: str
    label: str
    kind: str
    jargon: str
    family: Literal["sound", "timbre", "dynamics", "time", "chance", "io"]
    behavior: Literal["active", "passive", "live"]
    columns: int
    inputs: list[PortSpec]
    outputs: list[PortSpec]
    params: list[ParamSpec]

    def param(self, param_id: str) -> ParamSpec | None:
        """The parameter with this id, if the module has it."""
        return next((p for p in self.params if p.id == param_id), None)


class Catalog(_Spec):
    """Every module type the engine knows."""

    modules: list[ModuleSpec]

    def module(self, module_type: str) -> ModuleSpec | None:
        """The spec of a module type, if the engine knows it."""
        return next((m for m in self.modules if m.type == module_type), None)


def load_catalog(wasm: Path, bindings: Path) -> Catalog:
    """The catalog of an engine.wasm, read through the Python binding in engine/bindings."""
    if not wasm.is_file():
        raise FileNotFoundError(f"{wasm} is missing: build it with `make engine`")
    # The binding is a single module next to the engine, not a package: it ships with the wasm.
    if str(bindings) not in sys.path:
        sys.path.insert(0, str(bindings))
    from piezo_engine import PiezoEngine

    return Catalog.model_validate(PiezoEngine(wasm, _CATALOG_SAMPLE_RATE).catalog)


@lru_cache
def get_catalog() -> Catalog:
    """The catalog of the configured engine, loaded once per process."""
    settings = get_settings()
    return load_catalog(settings.engine_wasm, settings.engine_bindings)
