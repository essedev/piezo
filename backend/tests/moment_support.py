"""Helpers of the moment tests: a playable patch and the notes of a short phrase."""

from typing import Any

from app.engine.catalog import Catalog

# Keyboard to oscillator, an envelope opening an amplifier, to the output: each note sounds.
_MODULES = {
    "tastiera-1": "keyboard",
    "cristallo-1": "osc",
    "respiro-1": "env",
    "valvola-1": "vca",
    "altoparlante-1": "output",
}
_CABLES = [
    ("tastiera-1", "pitch", "cristallo-1", "pitch"),
    ("tastiera-1", "gate", "respiro-1", "gate"),
    ("cristallo-1", "out", "valvola-1", "in"),
    ("respiro-1", "out", "valvola-1", "cv"),
    ("valvola-1", "out", "altoparlante-1", "left"),
]


def played_patch(
    catalog: Catalog, params: dict[str, dict[str, float]] | None = None
) -> dict[str, Any]:
    """A valid v2 patch played by its keyboard, with every parameter; `params` by module id."""
    modules: list[dict[str, Any]] = []
    for module_id, module_type in _MODULES.items():
        spec = catalog.module(module_type)
        assert spec is not None
        values = {p.id: p.default for p in spec.params} | (params or {}).get(module_id, {})
        modules.append({"id": module_id, "type": module_type, "params": values})
    return {
        "schema_version": 2,
        "modules": modules,
        "cables": [
            {"from": {"module": a, "port": ap}, "to": {"module": b, "port": bp}}
            for a, ap, b, bp in _CABLES
        ],
        "layout": {"modules": {m: {"x": 260.0 * i, "y": 0.0} for i, m in enumerate(_MODULES)}},
    }


def phrase(note: int = 57, count: int = 4, step: float = 0.5) -> list[dict[str, Any]]:
    """`count` notes of the same pitch, one every `step` seconds, held for most of it."""
    return [
        {"time_s": i * step, "note": note, "velocity": 0.8, "duration_s": step * 0.6}
        for i in range(count)
    ]
