"""The backend's render of a moment: deterministic, the same samples as the page's engine, a
FLAC that decodes to them, and a readable refusal when one instant holds too many events."""

import io
import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile

from app.engine.catalog import Catalog
from app.render.engine import RenderFailed, render
from tests.moment_support import phrase, played_patch

IDENTITY = Path(__file__).resolve().parents[2] / "engine" / "tests" / "identity"
JS_MOMENT_HASH = IDENTITY.parents[1] / "build" / "identity" / "moment-js.sha256"


def burst_notes(case: dict[str, Any]) -> list[dict[str, Any]]:
    """The notes of the shared moment case, its burst spelled out as the engine tests do."""
    burst = case["burst"]
    return [
        *case["notes"],
        *(
            {
                "time_s": burst["start_s"] + i * burst["step_s"],
                "note": burst["first_note"] + i % burst["span"],
                "velocity": burst["velocity"],
                "duration_s": burst["duration_s"],
            }
            for i in range(burst["count"])
        ),
    ]


def ramp_params(case: dict[str, Any]) -> list[dict[str, Any]]:
    """The parameter changes of the shared moment case, its ramp spelled out."""
    ramp = case["ramp"]
    return [
        *case["params"],
        *(
            {
                "time_s": ramp["start_s"] + i * ramp["step_s"],
                "module": ramp["module"],
                "param": ramp["param"],
                "value": ramp["from"] + (ramp["to"] - ramp["from"]) * i / ramp["count"],
            }
            for i in range(ramp["count"])
        ),
    ]


def test_the_backend_renders_a_moment_as_the_page_does() -> None:
    if not JS_MOMENT_HASH.exists():
        pytest.skip("run `make test-engine` first: the JavaScript render writes the reference")
    case = json.loads((IDENTITY / "moment.json").read_text())
    rendered = render(
        case["patch"],
        burst_notes(case),
        case["duration_s"],
        keyboard_hears=True,
        params=ramp_params(case),
    )
    assert rendered.samples_sha256 == JS_MOMENT_HASH.read_text().strip()


def test_a_render_is_deterministic_and_its_flac_holds_the_samples(catalog: Catalog) -> None:
    patch = played_patch(catalog, {"cristallo-1": {"shape": 0.5}})
    first = render(patch, phrase(), 3.0, keyboard_hears=True)
    again = render(patch, phrase(), 3.0, keyboard_hears=True)
    assert first.samples_sha256 == again.samples_sha256
    assert first.features == again.features
    assert first.frames == 3 * 48000
    decoded, rate = soundfile.read(io.BytesIO(first.flac()), dtype="float32")
    assert rate == 48000 and decoded.shape == (first.frames, 2)
    # 16-bit: within one step of the float samples.
    assert np.abs(decoded[:, 0] - first.left).max() <= 1 / 32767


def test_too_many_events_at_one_instant_are_refused(catalog: Catalog) -> None:
    # Every oscillator parameter off its default is one event at time 0, before the notes.
    patch = played_patch(catalog)
    spec = catalog.module("osc")
    assert spec is not None
    for index in range(40):
        module_id = f"cristallo-{index + 2}"
        params = {p.id: p.default for p in spec.params} | {"tune": 1.0, "shape": 0.5}
        patch["modules"].append({"id": module_id, "type": "osc", "params": params})
        patch["layout"]["modules"][module_id] = {"x": 0.0, "y": 300.0 * index}
    notes = [
        {"time_s": 0.0, "note": n % 128, "velocity": 0.5, "duration_s": 0.5} for n in range(1000)
    ]
    with pytest.raises(RenderFailed, match="too many notes"):
        render(patch, notes, 1.0, keyboard_hears=True)
