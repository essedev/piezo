"""Crossroads, the note router (P2), with the browser's engine: one keyboard playing a drum kit,
each drum on its own note, the voices of a polyphonic keyboard routed one by one."""

from typing import Any

from app.engine.catalog import get_catalog
from app.render.engine import render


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


def kit(*notes: int) -> dict[str, Any]:
    """A keyboard with four voices, a Crossroads per note, each to a drum of its own."""
    modules = [module("tastiera-1", "keyboard", voices=4)]
    modules.append(module("altoparlante-1", "output"))
    cables = []
    for n, note in enumerate(notes, start=1):
        modules.append(module(f"crocevia-{n}", "router", low=note, high=note, tuning=1))
        modules.append(module(f"tamburo-{n}", "drum", tune=float(n * 7), decay=0.3))
        cables += [
            cable("tastiera-1.pitch", f"crocevia-{n}.pitch"),
            cable("tastiera-1.gate", f"crocevia-{n}.gate"),
            cable("tastiera-1.velocity", f"crocevia-{n}.velocity"),
            cable(f"crocevia-{n}.gate", f"tamburo-{n}.gate"),
            cable(f"crocevia-{n}.pitch", f"tamburo-{n}.pitch"),
            cable(f"tamburo-{n}.out", "altoparlante-1.left"),
        ]
    layout = {"modules": {m["id"]: {"x": 300.0 * i, "y": 0.0} for i, m in enumerate(modules)}}
    return {"schema_version": 4, "modules": modules, "cables": cables, "layout": layout}


def played(patch: dict[str, Any], *notes: tuple[float, int]) -> Any:
    hits = [{"time_s": t, "note": n, "velocity": 1.0, "duration_s": 0.1} for t, n in notes]
    return render(patch, hits, 1.0, keyboard_hears=True)


def test_a_crocevia_lets_through_only_its_notes() -> None:
    one = kit(36)
    assert played(one, (0.1, 36)).left.any()
    # Another note leaves its drum silent.
    assert not played(one, (0.1, 38)).left.any()


def test_one_keyboard_plays_a_kit_each_drum_on_its_note() -> None:
    both = kit(36, 38)
    # Each note sounds as its drum alone: the other drum adds nothing.
    alone = played(kit(36), (0.1, 36)).samples_sha256
    assert played(both, (0.1, 36)).samples_sha256 == alone
    # Two notes at once reach two drums through the voices of the keyboard.
    together = played(both, (0.1, 36), (0.1, 38))
    assert together.samples_sha256 not in (alone, played(both, (0.1, 38)).samples_sha256)
    assert together.left.any()
