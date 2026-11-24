"""Python host for engine.wasm via wasmtime: the backend renders with the browser's binary."""

from __future__ import annotations

import json
import math
from array import array
from pathlib import Path
from typing import Any, NamedTuple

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

# The internal block of the engine: a sequence is pushed block-aligned, so no event is late.
BLOCK = 32
QUEUE_FULL = -3


class MomentEvent(NamedTuple):
    """A note event of a moment at its absolute sample, ready for the engine."""

    sample: int
    on: bool
    note: int
    velocity: float


def frames_of(seconds: float, sample_rate: float) -> int:
    """Seconds as a sample index, rounded half up: Math.floor(x + 0.5) in bindings/js."""
    return math.floor(seconds * sample_rate + 0.5)


def moment_events(notes: list[dict[str, Any]], sample_rate: float) -> list[MomentEvent]:
    """The note on and off events of a moment's notes, in the order the engine receives them.

    Each note is {time_s, note, velocity, duration_s}. Sorted by sample, offs before ons at the
    same sample (a repeated note retriggers), then by position in the list: momentEvents in
    bindings/js gives the same list, so both hosts queue the same events in the same order.
    Numbers read from JSON may be ints: wasmtime takes only a float for an f32 argument.
    """
    keyed: list[tuple[int, int, int, MomentEvent]] = []
    for index, n in enumerate(notes):
        start = frames_of(n["time_s"], sample_rate)
        end = frames_of(n["time_s"] + n["duration_s"], sample_rate)
        on = MomentEvent(start, True, int(n["note"]), float(n["velocity"]))
        keyed.append((start, 1, index, on))
        keyed.append((end, 0, index, MomentEvent(end, False, int(n["note"]), 0.0)))
    keyed.sort(key=lambda k: k[:3])
    return [k[3] for k in keyed]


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
            port = cable["to"]["port"]
            if any(p["id"] == port for p in dst_spec["inputs"]):
                input_ = _port_index(dst_spec["inputs"], cable["to"])
                _check("piezo_connect", self._call("piezo_connect", src, output, dst, input_))
                continue
            # A cable into a parameter (patch v3), with how far it moves the knob.
            param = _port_index(dst_spec["params"], cable["to"])
            amount = float(cable.get("amount", 1.0))
            status = self._call("piezo_connect_param", src, output, dst, param, amount)
            _check("piezo_connect_param", status)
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

    def render_moment(
        self, patch: dict[str, Any], notes: list[dict[str, Any]], duration_s: float
    ) -> tuple[array, array]:
        """A moment from a fresh engine: the patch, its notes from time 0, duration_s long.

        Events are queued block by block, never after the block that holds them was rendered,
        so the samples do not depend on the chunking; a full queue is drained by rendering up
        to the block of the event that did not fit. Mirrors renderMoment in bindings/js.
        """
        self.load_patch(patch)
        frames = frames_of(duration_s, self.sample_rate)
        events = [e for e in moment_events(notes, self.sample_rate) if e.sample < frames]
        left, right = array("f"), array("f")
        start = 0
        pending = 0
        while start < frames:
            end = min(start + self.max_render_frames // BLOCK * BLOCK, frames)
            while pending < len(events) and events[pending].sample < end:
                if not self._push(events[pending]):
                    # Render up to the block of the event that did not fit, then retry it.
                    end = events[pending].sample // BLOCK * BLOCK
                    if end <= start:
                        raise EngineError("piezo_note_on", QUEUE_FULL)
                    break
                pending += 1
            chunk_left, chunk_right = self.render(end - start)
            left.extend(chunk_left)
            right.extend(chunk_right)
            start = end
        return left, right

    def _push(self, event: MomentEvent) -> bool:
        if event.on:
            code = self._call("piezo_note_on", float(event.sample), event.note, event.velocity)
        else:
            code = self._call("piezo_note_off", float(event.sample), event.note)
        if code == QUEUE_FULL:
            return False
        _check("piezo_note_on" if event.on else "piezo_note_off", code)
        return True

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
