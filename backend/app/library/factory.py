"""The voices piezo comes with (docs/features/subpatch.md #Voci di fabbrica): patches/voices at
the repo root (settings.voices_dir), ready to play in anyone's songs and patches from day one.

manifest.json lists them in order, with what a composer needs to choose one: its role, what it
sounds like, how many notes it plays at once, the notes it is made for. Each voice is a patch file
named after its id. All of them share one face: the inlets pitch, gate and velocity, the outlets
left and right, knobs from 0 to 1; and one level, so that tracks made of them start balanced
(tests/test_factory_voices.py holds them to it).

A factory voice is copied like a saved one; its definition links to "factory:<id>".
"""

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.core.config import get_settings
from app.engine.catalog import Catalog, get_catalog
from app.library.service import parse_graph
from app.patch.schema import Patch

FACTORY_PREFIX = "factory:"


@dataclass(frozen=True)
class FactoryVoice:
    """A voice of the factory and how to use it."""

    # With its prefix: the id everything else knows it by, a definition's source_patch_id too.
    id: str
    name: str
    role: str
    # By language: "en" for the MCP clients, "it" for the page.
    description: dict[str, str]
    polyphony: int
    # The notes it is made for; None when the pitch does not matter (a kick, a clap).
    low: int | None
    high: int | None
    tags: tuple[str, ...]
    patch: Patch


def load_factory_voices(directory: Path, catalog: Catalog) -> list[FactoryVoice]:
    """Every voice of a directory, in the manifest's order; InvalidPatch if one is broken."""
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    return [
        FactoryVoice(
            id=f"{FACTORY_PREFIX}{entry['id']}",
            name=entry["name"],
            role=entry["role"],
            description=entry["description"],
            polyphony=entry["polyphony"],
            low=entry["low"],
            high=entry["high"],
            tags=tuple(entry["tags"]),
            patch=parse_graph(
                json.loads((directory / f"{entry['id']}.json").read_text(encoding="utf-8")),
                catalog,
            ),
        )
        for entry in manifest["voices"]
    ]


@lru_cache
def factory_voices() -> dict[str, FactoryVoice]:
    """The configured factory voices by id, in order, read once per process."""
    voices = load_factory_voices(get_settings().voices_dir, get_catalog())
    return {v.id: v for v in voices}
