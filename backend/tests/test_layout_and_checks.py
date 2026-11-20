"""Footprints, arrange and check_patch: pure functions over the real catalog of engine.wasm.

The footprint numbers below were measured on the page (Chromium, zoom 1) and are kept by
frontend/e2e/footprint.spec.ts, which compares every rendered device with the API.
"""

import itertools
import json
import random
from pathlib import Path
from typing import Any

import pytest

from app.engine.catalog import Catalog
from app.library.demos import demo_patch, get_demos
from app.patch import footprint as footprint_module
from app.patch.arrange import arrange, arrange_operations, flow_rank
from app.patch.check import check_patch
from app.patch.footprint import footprint
from app.patch.operations import apply_operations
from app.patch.schema import Patch, with_all_params

BASE = Path(__file__).resolve().parents[2] / "contracts" / "patches" / "base.json"

# type: width, height, one jack (id, x, y): measured in the page.
MEASURED = {
    "keyboard": (196, 191.5, ("velocity", 159, 169.5)),
    "osc": (256, 191.5, ("out", 217, 169.5)),
    "ladder": (256, 200.5, ("resonance_cv", 159, 178.5)),
    "vca": (196, 191.5, ("out", 159, 169.5)),
    "clock": (196, 191.5, ("tick", 157, 169.5)),
    "sequencer": (496, 356, ("gate", 457, 334)),
    "output": (196, 191.5, ("right", 99, 169.5)),
}


def patch_of(data: dict[str, Any], catalog: Catalog) -> Patch:
    patch = Patch.model_validate(data)
    modules = [with_all_params(m, catalog) for m in patch.modules]
    return patch.model_copy(update={"modules": modules})


def base(catalog: Catalog) -> Patch:
    return patch_of(json.loads(BASE.read_text()), catalog)


@pytest.mark.parametrize("module_type", sorted(MEASURED))
def test_footprints_match_the_page(catalog: Catalog, module_type: str) -> None:
    spec = catalog.module(module_type)
    assert spec is not None
    width, height, (port, x, y) = MEASURED[module_type]
    shape = footprint(spec, f"{spec.label.lower()}-1")
    assert (shape.width, shape.height) == (width, height)
    jack = shape.inputs.get(port) or shape.outputs[port]
    assert (jack.x, jack.y) == (x, y)


def test_no_first_instance_sits_on_the_edge_of_a_wrap(
    catalog: Catalog, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Wraps are estimated from the font's advance, and Chromium on Linux and on macOS lays the
    # same text out a few percent apart: at the edge one wraps and the other does not. Text 8%
    # narrower or wider must keep every first instance's footprint, so kinds and jack labels
    # stay clear of the edge.
    def shapes(advance: float) -> list[tuple[float, float]]:
        monkeypatch.setattr(footprint_module, "MONO_ADVANCE", advance)
        return [(f.width, f.height) for f in (footprint(spec) for spec in catalog.modules)]

    nominal = footprint_module.MONO_ADVANCE
    expected = shapes(nominal)
    for advance in (nominal * 0.92, nominal * 1.08):
        edge = [
            spec.type
            for spec, got, want in zip(catalog.modules, shapes(advance), expected, strict=True)
            if got != want
        ]
        assert not edge, f"at the edge of a wrap: {edge}"


def test_a_long_id_moves_the_id_to_a_second_line(catalog: Catalog) -> None:
    spec = catalog.module("vca")
    assert spec is not None
    short, long = footprint(spec, "valvola-1"), footprint(spec, "valvola-1234567890")
    assert long.height - short.height == pytest.approx(13.5)
    assert long.outputs["out"].y - short.outputs["out"].y == pytest.approx(13.5)


def _boxes(patch: Patch, positions: dict[str, Any], catalog: Catalog) -> list[tuple[float, ...]]:
    boxes: list[tuple[float, ...]] = []
    for m in patch.modules:
        spec = catalog.module(m.type)
        assert spec is not None
        size = footprint(spec, m.id)
        at = positions[m.id]
        boxes.append((at.x, at.y, at.x + size.width, at.y + size.height))
    return boxes


def _assert_no_overlaps(boxes: list[tuple[float, ...]]) -> None:
    for a, b in itertools.combinations(boxes, 2):
        apart = a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1]
        assert apart, (a, b)


def _demos(catalog: Catalog) -> list[Patch]:
    return [demo_patch(d, catalog) for d in get_demos()]


def test_arrange_leaves_no_overlaps_and_follows_the_flow(catalog: Catalog) -> None:
    for patch in [base(catalog), *_demos(catalog)]:
        positions = arrange(patch, catalog)
        assert set(positions) == {m.id for m in patch.modules}
        _assert_no_overlaps(_boxes(patch, positions, catalog))
        types = {m.id: m.type for m in patch.modules}
        outputs = [i for i, t in types.items() if t == "output"]
        rightmost = max(p.x for p in positions.values())
        assert all(positions[o].x == rightmost for o in outputs)
        for cable in patch.cables:
            a, b = cable.from_.module, cable.to.module
            # Without feedback in these patches, every cable runs left to right.
            assert positions[a].x < positions[b].x, cable_key_of(a, b)


def cable_key_of(a: str, b: str) -> str:
    return f"{a} -> {b}"


def test_arrange_is_deterministic_and_stable(catalog: Catalog) -> None:
    patch = _demos(catalog)[0]
    expected = arrange(patch, catalog)
    shuffled = list(patch.modules)
    random.Random(7).shuffle(shuffled)
    cables = list(reversed(patch.cables))
    other = patch.model_copy(update={"modules": shuffled, "cables": cables})
    assert arrange(other, catalog) == expected
    # Arranged once, it has nothing more to move.
    arranged = apply_operations(patch, [*arrange_operations(patch, catalog)], catalog).patch
    assert arrange_operations(arranged, catalog) == []


def test_arrange_keeps_the_top_left_corner_and_survives_feedback(catalog: Catalog) -> None:
    patch = base(catalog)
    layout = {
        k: v.model_copy(update={"x": v.x + 500, "y": v.y + 300})
        for k, v in patch.layout.modules.items()
    }
    moved = patch.model_copy(update={"layout": patch.layout.model_copy(update={"modules": layout})})
    corner = (min(p.x for p in layout.values()), min(p.y for p in layout.values()))
    positions = arrange(moved, catalog)
    assert (min(p.x for p in positions.values()), min(p.y for p in positions.values())) == corner
    # A feedback cable (filter output into the oscillator's pitch) does not break the layering.
    looped = patch_of(
        {
            **json.loads(BASE.read_text()),
            "cables": [
                *json.loads(BASE.read_text())["cables"],
                {
                    "from": {"module": "prisma-1", "port": "out"},
                    "to": {"module": "cristallo-1", "port": "pitch"},
                },
            ],
        },
        catalog,
    )
    looped_positions = arrange(looped, catalog)
    _assert_no_overlaps(_boxes(looped, looped_positions, catalog))
    assert looped_positions["cristallo-1"].x < looped_positions["prisma-1"].x


def test_flow_rank_puts_sources_first_and_the_output_last(catalog: Catalog) -> None:
    ranks = {s.type: flow_rank(s) for s in catalog.modules}
    assert ranks["keyboard"] == ranks["clock"] == ranks["sequencer"] == 0
    assert ranks["osc"] < ranks["ladder"] < ranks["vca"] < ranks["output"]


def _codes(patch: Patch, catalog: Catalog, pages_open: int = 1) -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for f in check_patch(patch, catalog, pages_open=pages_open):
        found.setdefault(f.code, []).extend(f.modules)
    return found


def test_check_finds_nothing_wrong_in_the_demos(catalog: Catalog) -> None:
    for patch in _demos(catalog):
        severe = [f for f in check_patch(patch, catalog, pages_open=1) if f.severity != "info"]
        assert severe == [], severe


def test_a_scope_off_the_path_is_not_a_finding(catalog: Catalog) -> None:
    data = json.loads(BASE.read_text())
    watched = patch_of(
        {
            **data,
            "modules": [
                *data["modules"],
                {"id": "oblo-1", "type": "scope", "params": {}},
                {"id": "valvola-9", "type": "vca", "params": {}},
            ],
            "cables": [
                *data["cables"],
                {
                    "from": {"module": "prisma-1", "port": "out"},
                    "to": {"module": "oblo-1", "port": "in"},
                },
                {
                    "from": {"module": "prisma-1", "port": "out"},
                    "to": {"module": "valvola-9", "port": "in"},
                },
            ],
            "layout": {
                "modules": {
                    **data["layout"]["modules"],
                    "oblo-1": {"x": 800, "y": 0},
                    "valvola-9": {"x": 800, "y": 400},
                }
            },
        },
        catalog,
    )
    # Looking at a signal is the scope's whole job; an amplifier going nowhere is not.
    assert _codes(watched, catalog)["off_the_path"] == ["valvola-9"]


def test_check_findings(catalog: Catalog) -> None:
    patch = base(catalog)
    # The base patch reaches the output, but its keyboard plays nothing and nothing gates it.
    assert "no_output" not in _codes(patch, catalog)

    data = json.loads(BASE.read_text())
    no_output = patch_of(
        {
            **data,
            "modules": [m for m in data["modules"] if m["type"] != "output"],
            "cables": [c for c in data["cables"] if c["to"]["module"] != "altoparlante-1"],
            "layout": {
                "modules": {
                    k: v for k, v in data["layout"]["modules"].items() if k != "altoparlante-1"
                }
            },
        },
        catalog,
    )
    assert "no_output" in _codes(no_output, catalog)

    unplugged = patch.model_copy(
        update={"cables": [c for c in patch.cables if c.to.module != "altoparlante-1"]}
    )
    assert _codes(unplugged, catalog)["output_unconnected"] == ["altoparlante-1"]

    silent = patch.model_copy(
        update={
            "modules": [
                m.model_copy(update={"params": {**m.params, "level": 0.0}})
                if m.type == "osc"
                else m
                for m in patch.modules
            ]
        }
    )
    assert _codes(silent, catalog)["level_at_zero"] == ["cristallo-1"]

    codes = _codes(patch, catalog, pages_open=0)
    assert codes["keyboard_without_page"] == ["tastiera-1"]
    assert "keyboard_without_page" not in _codes(patch, catalog, pages_open=1)


def test_check_finds_a_closed_vca_a_silent_sequencer_and_signal_mismatches(
    catalog: Catalog,
) -> None:
    demo = _demos(catalog)[0]  # Primo giro: clock, sequencer, oscillator, filter, vca, output
    cv_cables = [c for c in demo.cables if not (c.to.module == "valvola-1" and c.to.port == "cv")]
    closed = demo.model_copy(update={"cables": cv_cables})
    assert _codes(closed, catalog)["closed_by_empty_input"] == ["valvola-1"]

    steps_off = demo.model_copy(
        update={
            "modules": [
                m.model_copy(
                    update={"params": {**m.params, **{f"on{i}": 0.0 for i in range(1, 9)}}}
                )
                if m.type == "sequencer"
                else m
                for m in demo.modules
            ]
        }
    )
    assert _codes(steps_off, catalog)["sequencer_silent"] == ["carillon-1"]

    mismatch = demo.model_copy(
        update={
            "cables": [
                *demo.cables,
                *Patch.model_validate(
                    {
                        "schema_version": 2,
                        "modules": [],
                        "cables": [
                            {
                                "from": {"module": "cristallo-1", "port": "out"},
                                "to": {"module": "prisma-1", "port": "cutoff_cv"},
                            }
                        ],
                        "layout": {"modules": {}},
                    }
                ).cables,
            ]
        }
    )
    findings = [
        f for f in check_patch(mismatch, catalog, pages_open=1) if f.code == "signal_mismatch"
    ]
    assert any(f.modules == ["cristallo-1", "prisma-1"] and f.severity == "info" for f in findings)

    lonely = demo.model_copy(update={"cables": []})
    codes = _codes(lonely, catalog)
    assert "output_unconnected" in codes and "unconnected_module" in codes
    assert check_patch(lonely, catalog, pages_open=1)[0].severity == "error"
