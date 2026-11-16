"""Python host for engine.wasm via wasmtime: the backend renders with the browser's binary."""

from __future__ import annotations

import json
from array import array
from pathlib import Path
from typing import Any

from wasmtime import Engine, FuncType, Linker, Module, Store, ValType

STATUS = {
    -1: "engine not initialized",
    -2: "invalid argument",
    -3: "event queue full",
    -4: "module catalog is inconsistent",
    -5: "patch not committed",
}


# What a port carries: audio, a control signal (pitch, envelopes, random values) or a gate.
SIGNAL_KINDS = ("audio", "control", "gate")


class EngineError(RuntimeError):
    def __init__(self, call: str, code: int) -> None:
        super().__init__(f"{call}: {STATUS.get(code, f'error {code}')}")
        self.code = code


def _check(call: str, code: int) -> int:
    if code < 0:
        raise EngineError(call, code)
    return code


class PiezoEngine:
    """Same API as the JavaScript host in bindings/js/piezo_engine.ts."""

    def __init__(self, wasm_path: Path, sample_rate: float) -> None:
        engine = Engine()
        self._store = Store(engine)
        linker = Linker(engine)
        linker.define_func(
            "env", "emscripten_notify_memory_growth", FuncType([ValType.i32()], []), lambda _: None
        )
        instance = linker.instantiate(self._store, Module.from_file(engine, str(wasm_path)))
        self._exports = instance.exports(self._store)
        self._memory = self._exports["memory"]
        self._call("_initialize")
        self.sample_rate = float(sample_rate)
        _check("piezo_init", self._call("piezo_init", self.sample_rate))
        # Module types as JSON, the same as catalog in bindings/js: every port has its id, label
        # and signal (one of SIGNAL_KINDS).
        self.catalog: dict[str, Any] = json.loads(
            self._read_cstring(self._call("piezo_catalog_json"))
        )
        self.max_render_frames: int = self._call("piezo_max_render_frames")
        self._modules: dict[str, tuple[int, dict[str, Any]]] = {}

    def load_patch(self, patch: dict[str, Any]) -> None:
        """Starts over from an empty engine and loads the sound part of a patch.

        Mirrors PiezoEngine.loadPatch in bindings/js: same ranks (sorted module ids) and only
        the parameters that differ from the defaults, so both hosts give the same samples.
        """
        _check("piezo_init", self._call("piezo_init", self.sample_rate))
        self._modules = {}
        types = [m["type"] for m in self.catalog["modules"]]
        for m in patch["modules"]:
            if m["type"] not in types:
                raise ValueError(f'unknown module type "{m["type"]}"')
            if m["id"] in self._modules:
                raise ValueError(f'duplicate module id "{m["id"]}"')
            type_index = types.index(m["type"])
            slot = _check("piezo_add_module", self._call("piezo_add_module", type_index))
            self._modules[m["id"]] = (slot, self.catalog["modules"][type_index])
        for cable in patch["cables"]:
            src, src_spec = self._module(cable["from"]["module"])
            dst, dst_spec = self._module(cable["to"]["module"])
            output = _port_index(src_spec["outputs"], cable["from"])
            input_ = _port_index(dst_spec["inputs"], cable["to"])
            _check("piezo_connect", self._call("piezo_connect", src, output, dst, input_))
        for rank, module_id in enumerate(sorted(self._modules)):
            slot = self._modules[module_id][0]
            _check("piezo_set_rank", self._call("piezo_set_rank", slot, rank))
        _check("piezo_commit", self._call("piezo_commit"))
        now = self.now()
        for m in patch["modules"]:
            _, spec = self._modules[m["id"]]
            for p in spec["params"]:
                value = m.get("params", {}).get(p["id"], p["default"])
                if value != p["default"]:
                    self.set_param(now, m["id"], p["id"], value)

    def note_on(self, time: float, note: int, velocity: float) -> None:
        _check("piezo_note_on", self._call("piezo_note_on", float(time), note, float(velocity)))

    def note_off(self, time: float, note: int) -> None:
        _check("piezo_note_off", self._call("piezo_note_off", float(time), note))

    def set_param(self, time: float, module_id: str, param_id: str, value: float) -> None:
        index, spec = self._module(module_id)
        ids = [p["id"] for p in spec["params"]]
        if param_id not in ids:
            raise ValueError(f'no parameter "{param_id}" on "{module_id}"')
        status = self._call(
            "piezo_set_param", float(time), index, ids.index(param_id), float(value)
        )
        _check("piezo_set_param", status)

    def now(self) -> float:
        return self._call("piezo_now")

    def render(self, frames: int) -> tuple[array, array]:
        """Renders frames and returns copies of the left and right channels."""
        _check("piezo_render", self._call("piezo_render", frames))
        return self._read_floats(0, frames), self._read_floats(1, frames)

    def _module(self, module_id: str) -> tuple[int, dict[str, Any]]:
        if module_id not in self._modules:
            raise ValueError(f'unknown module "{module_id}"')
        return self._modules[module_id]

    def _call(self, name: str, *args: Any) -> Any:
        return self._exports[name](self._store, *args)

    def _read_floats(self, channel: int, frames: int) -> array:
        start = self._call("piezo_output", channel)
        out = array("f")
        out.frombytes(bytes(self._memory.read(self._store, start, start + frames * 4)))
        return out

    def _read_cstring(self, pointer: int) -> str:
        data = bytearray()
        while True:
            chunk = self._memory.read(self._store, pointer + len(data), pointer + len(data) + 256)
            end = chunk.find(0)
            if end >= 0:
                data += chunk[:end]
                return data.decode("utf-8")
            data += chunk


def _port_index(ports: list[dict[str, Any]], ref: dict[str, str]) -> int:
    ids = [p["id"] for p in ports]
    if ref["port"] not in ids:
        raise ValueError(f'no port "{ref["port"]}" on "{ref["module"]}"')
    return ids.index(ref["port"])
