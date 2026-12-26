"""The demo patches, shared with the page: patches/demos at the repo root (settings.demos_dir).

manifest.json lists them in order with their title and description in both languages; each demo
is a patch file named after its id, as frontend/src/features/patch/lib/templates.ts reads them
too. A demo file may leave parameters out: opening it fills them with the catalog's defaults, as
the page does.
"""

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.core.locale import Text
from app.engine.catalog import Catalog
from app.library.service import InvalidPatch, parse_graph
from app.patch.schema import Patch, with_all_params


class DemoNotFound(Exception):
    """No demo has this id."""


@dataclass(frozen=True)
class Demo:
    """A demo: its id (the file name), title, description and raw patch."""

    id: str
    title: Text
    description: Text
    graph: dict[str, Any]

    def module_types(self) -> list[str]:
        """The types of its modules, in order: enough to tell whether it plays on its own."""
        return [str(m["type"]) for m in self.graph.get("modules", [])]


def load_demos(directory: Path) -> list[Demo]:
    """Every demo of a directory, in the manifest's order."""
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    return [
        Demo(
            id=entry["id"],
            title=Text(**entry["title"]),
            description=Text(**entry["description"]),
            graph=json.loads((directory / f"{entry['id']}.json").read_text(encoding="utf-8")),
        )
        for entry in manifest["demos"]
    ]


@lru_cache
def get_demos() -> tuple[Demo, ...]:
    """The configured demos, read once per process."""
    return tuple(load_demos(get_settings().demos_dir))


def find_demo(demo_id: str) -> Demo:
    """The demo with this id; DemoNotFound otherwise."""
    demo = next((d for d in get_demos() if d.id == demo_id), None)
    if demo is None:
        raise DemoNotFound(demo_id)
    return demo


def demo_patch(demo: Demo, catalog: Catalog) -> Patch:
    """The demo as a valid patch, every parameter filled in; InvalidPatch if the file is broken."""
    try:
        raw = Patch.model_validate(demo.graph)
    except ValueError as error:
        raise InvalidPatch(f"demo {demo.id}: {error}") from None
    full = raw.model_copy(update={"modules": [with_all_params(m, catalog) for m in raw.modules]})
    return parse_graph(full.to_json(), catalog)
