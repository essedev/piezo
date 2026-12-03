"""A knob gliding from one value to another (docs/features/scenes.md): the steps a scene's
recall sends the engine, every 10 ms, in a straight line through the knob's travel.

The Python twin of engine/bindings/js/glide.ts; contracts/glide keeps the two aligned. The
backend uses it for the scene events of songs, the page's worklet for recalls.
"""

import math
from typing import Literal, Protocol

from app.patch.unroll import from_travel, travel

# How often a glide moves its knob, in seconds: as the steps of a song's curves.
GLIDE_STEP_S = 0.01


class Knob(Protocol):
    """What a glide needs of a parameter."""

    @property
    def min(self) -> float: ...
    @property
    def max(self) -> float: ...
    @property
    def step(self) -> float: ...
    @property
    def scale(self) -> Literal["linear", "log"]: ...


def glide_steps(
    param: Knob, start: float, end: float, duration_s: float
) -> list[tuple[float, float]]:
    """The steps (time in seconds from the glide's start, value) from `start` to `end` over
    `duration_s`: one every GLIDE_STEP_S, the last on the end value, none that repeats the
    previous value. A knob on whole steps moves by steps; a glide of no time is one step."""
    if not duration_s > 0:
        return [(0.0, end)]
    low = travel(param.scale, start)
    high = travel(param.scale, end)
    count = max(1, math.ceil(duration_s / GLIDE_STEP_S - 1e-9))
    steps: list[tuple[float, float]] = []
    last = start
    for k in range(1, count + 1):
        t = min(duration_s, k * GLIDE_STEP_S)
        value = (
            end if k == count else from_travel(param.scale, low + ((high - low) * t) / duration_s)
        )
        if param.step >= 1 and k < count:
            value = param.min + math.floor((value - param.min) / param.step + 0.5) * param.step
        if value != last:
            steps.append((t, value))
        last = value
    return steps
