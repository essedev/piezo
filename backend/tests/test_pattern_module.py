"""Rosario, the sixteen-step sequencer (P4), with the browser's engine: its gate and velocity
read sample by sample through the speaker, driven by a clock at sixteenths of 120 BPM (a step
every 6000 samples)."""

import itertools
from typing import Any

import numpy as np
from numpy.typing import NDArray

from app.engine.catalog import get_catalog
from app.render.engine import render

STEP = 6000


def module(module_id: str, module_type: str, **params: float) -> dict[str, Any]:
    spec = get_catalog().module(module_type)
    assert spec is not None
    return {
        "id": module_id,
        "type": module_type,
        "params": {p.id: p.default for p in spec.params} | params,
    }


def cable(a: str, b: str) -> dict[str, Any]:
    (fm, fp), (tm, tp) = a.split("."), b.split(".")
    return {"from": {"module": fm, "port": fp}, "to": {"module": tm, "port": tp}}


def played(seconds: float, **params: float) -> tuple[NDArray[np.float32], NDArray[np.float32]]:
    """The Rosario's gate on the left, its velocity on the right."""
    modules = [
        module("pendolo-1", "clock", bpm=120, division=4),
        module("rosario-1", "pattern", **params),
        module("altoparlante-1", "output", volume=1),
    ]
    patch = {
        "schema_version": 4,
        "modules": modules,
        "cables": [
            cable("pendolo-1.tick", "rosario-1.clock"),
            cable("rosario-1.gate", "altoparlante-1.left"),
            cable("rosario-1.velocity", "altoparlante-1.right"),
        ],
        "layout": {"modules": {m["id"]: {"x": 300.0 * i, "y": 0.0} for i, m in enumerate(modules)}},
    }
    rendered = render(patch, [], seconds, keyboard_hears=False)
    return rendered.left, rendered.right


def openings(gate: NDArray[np.float32]) -> list[tuple[int, int]]:
    """Where the gate opens and for how many samples."""
    high = np.concatenate(([False], gate > 0.5, [False]))
    edges = np.flatnonzero(np.diff(high.astype(np.int8)))
    return [(int(a), int(b - a)) for a, b in zip(edges[::2], edges[1::2], strict=True)]


def test_each_step_holds_its_gate_for_its_share_of_the_step() -> None:
    gate, _ = played(2.0, length2=0.25, length3=1.0, on4=0)
    opened = openings(gate)
    starts = [a for a, _ in opened]
    gaps = [b - a for a, b in itertools.pairwise(starts)]
    # A step every 6000 samples (the clock's phase rounds some to 6001), the fourth off.
    assert all(abs(g - STEP) <= 1 or abs(g - 2 * STEP) <= 2 for g in gaps)
    assert abs(gaps[2] - 2 * STEP) <= 2
    # The first step follows the clock (no period known yet), then a share of the period:
    # a quarter, all of it but one sample, half.
    lengths = [length for _, length in opened[1:4]]
    assert [round(x / STEP, 3) for x in lengths] == [0.25, 1.0, 0.5]
    assert gaps[1] - lengths[1] == 1


def test_chance_and_accent_shape_the_pattern_the_same_every_time() -> None:
    chances = {f"chance{i}": 0.5 for i in range(1, 17)}
    gate, _ = played(4.0, accent1=1, soft=0.4, **chances)
    again, _ = played(4.0, accent1=1, soft=0.4, **chances)
    # Seeded: the same steps play every time, and about half of them.
    assert np.array_equal(gate, again)
    played_steps = len(openings(gate))
    assert 12 <= played_steps <= 28
    other, _ = played(4.0, accent1=1, soft=0.4, seed=42, **chances)
    assert not np.array_equal(gate, other)
    # The accented first step has velocity 1, the others the soft level.
    gate, velocity = played(3.0, accent1=1, soft=0.4)
    # The second time round, once the speaker's volume has settled.
    first, second = openings(gate)[16:18]
    assert abs(velocity[first[0] + STEP // 2] - 1.0) < 1e-3
    assert abs(velocity[second[0] + STEP // 2] - 0.4) < 1e-3
