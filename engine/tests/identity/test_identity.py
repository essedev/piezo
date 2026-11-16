"""The backend's wasmtime render must match the JavaScript render bit for bit."""

import hashlib
import json
import sys
from pathlib import Path

import pytest

ENGINE_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ENGINE_DIR / "bindings" / "python"))

from piezo_engine import PiezoEngine  # noqa: E402

SCENARIO = json.loads((ENGINE_DIR / "tests" / "identity" / "scenario.json").read_text())
JS_HASH = ENGINE_DIR / "build" / "identity" / "js.sha256"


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
