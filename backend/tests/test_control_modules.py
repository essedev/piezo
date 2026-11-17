"""What the control modules do, heard on the real engine.wasm: Marea (LFO), Ingranaggio (clock
divider), Leva (attenuverter) and the CV inputs of Cristallo's shape and Prisma's resonance.

Each patch sends a control signal straight to the output, which scales it by its default
volume, so the samples read back as the signal itself.
"""

from typing import Any

import numpy as np
from numpy.typing import NDArray

from app.engine import host
from app.engine.catalog import Catalog

RATE = 48000
VOLUME = 0.8  # the output's default volume


def play(
    catalog: Catalog,
    modules: dict[str, tuple[str, dict[str, float]]],
    cables: list[tuple[str, str, str, str]],
    seconds: float,
) -> NDArray[np.float32]:
    """The left channel of a patch rendered from time 0, divided by the output's volume."""
    patch: dict[str, Any] = {
        "modules": [
            {"id": mid, "type": mtype, "params": params}
            for mid, (mtype, params) in {**modules, "altoparlante-1": ("output", {})}.items()
        ],
        "cables": [
            {"from": {"module": a, "port": ap}, "to": {"module": b, "port": bp}}
            for a, ap, b, bp in cables
        ],
    }
    left, _ = host.configured_engine(RATE).render_moment(patch, [], seconds)
    return (np.asarray(left, dtype=np.float32) / np.float32(VOLUME)).astype(np.float32)


def window(signal: NDArray[np.float32], start: float, end: float) -> NDArray[np.float32]:
    return signal[int(start * RATE) : int(end * RATE)]


def rises(signal: NDArray[np.float32]) -> NDArray[np.float64]:
    """The times, in seconds, where a gate signal goes high."""
    high = signal > 0.5
    edges = np.flatnonzero(high[1:] & ~high[:-1]) + 1
    if high[0]:
        edges = np.insert(edges, 0, 0)
    return edges / RATE


def test_marea_square_swings_between_minus_one_and_one(catalog: Catalog) -> None:
    out = play(
        catalog,
        {"marea-1": ("lfo", {"rate": 1, "shape": 0.75})},
        [
            ("marea-1", "out", "altoparlante-1", "left"),
        ],
        1.0,
    )
    assert np.allclose(window(out, 0.2, 0.45), 1, atol=0.02)
    assert np.allclose(window(out, 0.6, 0.95), -1, atol=0.02)


def test_marea_amount_scales_the_wave(catalog: Catalog) -> None:
    out = play(
        catalog,
        {"marea-1": ("lfo", {"rate": 0.5, "amount": 0.25})},
        [
            ("marea-1", "out", "altoparlante-1", "left"),
        ],
        2.0,
    )
    assert abs(out.max() - 0.25) < 0.01 and abs(out.min() + 0.25) < 0.01


def test_a_reset_restarts_the_cycle(catalog: Catalog) -> None:
    # A slow sine reset twice a second repeats the same half second forever.
    out = play(
        catalog,
        {
            "marea-1": ("lfo", {"rate": 0.3}),
            "pendolo-1": ("clock", {"bpm": 120, "division": 1}),
        },
        [
            ("pendolo-1", "tick", "marea-1", "reset"),
            ("marea-1", "out", "altoparlante-1", "left"),
        ],
        2.0,
    )
    # Where the wave falls back to the start: one restart per clock pulse after the first.
    restarts = np.flatnonzero(np.diff(out) < -0.1) + 1
    assert np.allclose(restarts / RATE, [0.5, 1.0, 1.5], atol=1e-3)
    length = int(0.45 * RATE)
    first, second = (out[r : r + length] for r in restarts[:2])
    assert np.allclose(first, second, atol=1e-4)
    assert first.max() > 0.5  # it moves within each half second


def test_the_random_walk_is_smooth_bounded_and_set_by_its_seed(catalog: Catalog) -> None:
    def walk(seed: float) -> NDArray[np.float32]:
        return play(
            catalog,
            {"marea-1": ("lfo", {"rate": 4, "shape": 1, "seed": seed})},
            [
                ("marea-1", "out", "altoparlante-1", "left"),
            ],
            3.0,
        )

    first, again, other = walk(7), walk(7), walk(8)
    steady = window(first, 0.2, 3.0)
    assert np.array_equal(first, again)
    assert not np.allclose(first, other)
    assert np.abs(steady).max() <= 1
    assert steady.std() > 0.1  # it wanders
    assert np.abs(np.diff(steady)).max() < 0.01  # without jumps


def test_ingranaggio_lets_one_pulse_in_n_through(catalog: Catalog) -> None:
    out = play(
        catalog,
        {
            "pendolo-1": ("clock", {"bpm": 120, "division": 4}),
            "ingranaggio-1": ("divider", {"ratio": 4}),
        },
        [
            ("pendolo-1", "tick", "ingranaggio-1", "clock"),
            ("ingranaggio-1", "out", "altoparlante-1", "left"),
        ],
        2.0,
    )
    assert np.allclose(rises(out), [0, 0.5, 1.0, 1.5], atol=2e-3)
    # As wide as the clock's pulse: half of an eighth of a second.
    assert abs((out > 0.5).sum() / RATE - 4 * 0.0625) < 2e-3


def test_a_reset_starts_a_new_round(catalog: Catalog) -> None:
    # Eight pulses a second divided by 3, reset every second: the round starts again at 1 s
    # instead of going on at 1.125 s.
    out = play(
        catalog,
        {
            "pendolo-1": ("clock", {"bpm": 120, "division": 4}),
            "pendolo-2": ("clock", {"bpm": 60, "division": 1}),
            "ingranaggio-1": ("divider", {"ratio": 3}),
        },
        [
            ("pendolo-1", "tick", "ingranaggio-1", "clock"),
            ("pendolo-2", "tick", "ingranaggio-1", "reset"),
            ("ingranaggio-1", "out", "altoparlante-1", "left"),
        ],
        2.0,
    )
    assert np.allclose(rises(out), [0, 0.375, 0.75, 1.0, 1.375, 1.75], atol=2e-3)


def test_leva_scales_inverts_and_shifts(catalog: Catalog) -> None:
    alone = play(
        catalog,
        {"leva-1": ("attenuverter", {"shift": -5})},
        [
            ("leva-1", "out", "altoparlante-1", "left"),
        ],
        0.3,
    )
    assert np.allclose(window(alone, 0.2, 0.3), -5 / 12, atol=1e-4)

    swung = play(
        catalog,
        {
            "marea-1": ("lfo", {"rate": 1, "shape": 0.75}),
            "leva-1": ("attenuverter", {"amount": -0.5, "shift": 3}),
        },
        [
            ("marea-1", "out", "leva-1", "in"),
            ("leva-1", "out", "altoparlante-1", "left"),
        ],
        1.0,
    )
    assert np.allclose(window(swung, 0.2, 0.45), -0.5 + 0.25, atol=0.02)
    assert np.allclose(window(swung, 0.6, 0.95), 0.5 + 0.25, atol=0.02)


def test_the_shape_cv_adds_to_the_crystal_shape(catalog: Catalog) -> None:
    by_knob = play(
        catalog,
        {"cristallo-1": ("osc", {"shape": 1})},
        [
            ("cristallo-1", "out", "altoparlante-1", "left"),
        ],
        0.5,
    )
    by_cv = play(
        catalog,
        {"cristallo-1": ("osc", {"shape": 0.5}), "leva-1": ("attenuverter", {"shift": 12})},
        [
            ("leva-1", "out", "cristallo-1", "shape_cv"),
            ("cristallo-1", "out", "altoparlante-1", "left"),
        ],
        0.5,
    )
    # 0.5 + 1 stops at the square, as the knob at its end.
    assert np.allclose(window(by_knob, 0.3, 0.5), window(by_cv, 0.3, 0.5), atol=1e-3)


def test_the_resonance_cv_adds_to_the_prism_resonance(catalog: Catalog) -> None:
    def prism(params: dict[str, float], cv: float | None) -> NDArray[np.float32]:
        modules: dict[str, tuple[str, dict[str, float]]] = {
            "cristallo-1": ("osc", {"tune": -12}),
            "prisma-1": ("ladder", {"cutoff": 800, **params}),
        }
        cables = [
            ("cristallo-1", "out", "prisma-1", "in"),
            ("prisma-1", "out", "altoparlante-1", "left"),
        ]
        if cv is not None:
            modules["leva-1"] = ("attenuverter", {"shift": cv * 12})
            cables.append(("leva-1", "out", "prisma-1", "resonance_cv"))
        return window(play(catalog, modules, cables, 0.5), 0.3, 0.5)

    by_knob = prism({"resonance": 0.8}, None)
    assert np.allclose(by_knob, prism({"resonance": 0.2}, 0.6), atol=1e-3)
    assert not np.allclose(by_knob, prism({"resonance": 0.2}, None), atol=1e-3)
