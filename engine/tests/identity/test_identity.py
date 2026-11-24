"""The backend's wasmtime render must match the JavaScript render bit for bit."""

import hashlib
import json
import sys
from pathlib import Path
from typing import Any

import pytest

ENGINE_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ENGINE_DIR / "bindings" / "python"))

from piezo_engine import PiezoEngine, moment_events  # noqa: E402

SCENARIO = json.loads((ENGINE_DIR / "tests" / "identity" / "scenario.json").read_text())
JS_HASH = ENGINE_DIR / "build" / "identity" / "js.sha256"
MOMENT = json.loads((ENGINE_DIR / "tests" / "identity" / "moment.json").read_text())
MOMENT_JS_HASH = ENGINE_DIR / "build" / "identity" / "moment-js.sha256"


def render(chunk: int) -> str:
    engine = PiezoEngine(ENGINE_DIR / "build" / "engine.wasm", SCENARIO["sample_rate"])
    engine.load_patch(SCENARIO["patch"])
    for e in SCENARIO["events"]:
        if e["type"] == "note_on":
            engine.note_on(e["time"], e["note"], e["velocity"])
        elif e["type"] == "note_off":
            engine.note_off(e["time"], e["note"])
        else:
            engine.set_param(e["time"], e["module"], e["param"], e["value"])
    left, right = bytearray(), bytearray()
    frames = SCENARIO["frames"]
    for start in range(0, frames, chunk):
        out_left, out_right = engine.render(min(chunk, frames - start))
        left += out_left.tobytes()
        right += out_right.tobytes()
    return hashlib.sha256(bytes(left) + bytes(right)).hexdigest()


@pytest.mark.parametrize("chunk", [128, 333, 4096])
def test_wasmtime_matches_javascript(chunk: int) -> None:
    if not JS_HASH.exists():
        pytest.fail("run the JavaScript identity test first: it writes the reference hash")
    assert render(chunk) == JS_HASH.read_text().strip()


def moment_notes() -> list[dict[str, float]]:
    """The notes of the moment case, its burst spelled out as scenario.ts does."""
    burst = MOMENT["burst"]
    notes = list(MOMENT["notes"])
    for i in range(burst["count"]):
        notes.append(
            {
                "time_s": burst["start_s"] + i * burst["step_s"],
                "note": burst["first_note"] + i % burst["span"],
                "velocity": burst["velocity"],
                "duration_s": burst["duration_s"],
            }
        )
    return notes


def moment_params() -> list[dict[str, Any]]:
    """The parameter changes of the moment case, its ramp spelled out as scenario.ts does."""
    ramp = MOMENT["ramp"]
    params = list(MOMENT["params"])
    for i in range(ramp["count"]):
        params.append(
            {
                "time_s": ramp["start_s"] + i * ramp["step_s"],
                "module": ramp["module"],
                "param": ramp["param"],
                "value": ramp["from"] + (ramp["to"] - ramp["from"]) * i / ramp["count"],
            }
        )
    return params


def test_a_moment_renders_in_wasmtime_as_in_javascript() -> None:
    if not MOMENT_JS_HASH.exists():
        pytest.fail("run the JavaScript identity test first: it writes the reference hash")
    engine = PiezoEngine(ENGINE_DIR / "build" / "engine.wasm", MOMENT["sample_rate"])
    notes = moment_notes()
    # The burst holds more events than the engine queue: the render must drain it, not drop.
    assert len(moment_events(notes, MOMENT["sample_rate"])) > 1024
    left, right = engine.render_moment(
        MOMENT["patch"], notes, MOMENT["duration_s"], moment_params()
    )
    digest = hashlib.sha256(left.tobytes() + right.tobytes()).hexdigest()
    assert digest == MOMENT_JS_HASH.read_text().strip()
    assert engine._call("piezo_dropped_events") > 0  # the queue did fill up on the way


def test_parameter_changes_are_heard() -> None:
    engine = PiezoEngine(ENGINE_DIR / "build" / "engine.wasm", MOMENT["sample_rate"])
    still = engine.render_moment(MOMENT["patch"], moment_notes(), MOMENT["duration_s"])
    moved = engine.render_moment(
        MOMENT["patch"], moment_notes(), MOMENT["duration_s"], moment_params()
    )
    assert still[0].tobytes() != moved[0].tobytes()


def test_numbers_read_from_json_may_be_ints() -> None:
    # JSON writes 1.0 as 1; wasmtime accepts only a float for an f32 argument.
    engine = PiezoEngine(ENGINE_DIR / "build" / "engine.wasm", MOMENT["sample_rate"])
    notes = [{"time_s": 0, "note": 60, "velocity": 1, "duration_s": 1}]
    params = [{"time_s": 0, "module": "filter", "param": "cutoff", "value": 800}]
    left, _ = engine.render_moment(MOMENT["patch"], notes, 1.5, params)
    assert max(abs(s) for s in left) > 0.01


def test_a_parameter_change_must_name_a_parameter_of_the_patch() -> None:
    engine = PiezoEngine(ENGINE_DIR / "build" / "engine.wasm", MOMENT["sample_rate"])
    for wrong in ({"module": "nope", "param": "cutoff"}, {"module": "filter", "param": "nope"}):
        with pytest.raises(ValueError):
            engine.render_moment(MOMENT["patch"], [], 1.0, [{"time_s": 0.5, "value": 1, **wrong}])
