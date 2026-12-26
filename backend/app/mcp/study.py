"""The Studio pages the MCP server hands to the model: the guide (general pages in
engine/modules/docs/it/guide, in the order of its order.json) and one page per module type.

They are the Markdown files the page shows. A page is looked up by id among the known ones, never
by joining a path, so an id cannot reach outside the docs directory.
"""

import json
from pathlib import Path

from app.core.config import get_settings
from app.engine.catalog import Catalog

INDEX = "index"


def _pages_dir() -> Path:
    return get_settings().module_docs / "it"


def _guide_dir() -> Path:
    return _pages_dir() / "guide"


def guide_ids() -> list[str]:
    """The guide page ids, in reading order."""
    order = json.loads((_guide_dir() / "order.json").read_text(encoding="utf-8"))
    return [str(page) for page in order]


def _heading(source: str) -> tuple[str, str]:
    lines = source.split("\n")
    return lines[0].removeprefix("# ").strip(), (lines[1] if len(lines) > 1 else "").strip()


def _source(page: str, catalog: Catalog) -> str | None:
    if page in guide_ids():
        return (_guide_dir() / f"{page}.md").read_text(encoding="utf-8")
    if catalog.module(page) is not None:
        return (_pages_dir() / f"{page}.md").read_text(encoding="utf-8")
    return None


def index_page(catalog: Catalog) -> str:
    """The table of contents of Studio in Markdown: each page id with its title and summary."""
    lines = ["# Studio", "l'indice delle pagine", "", "## Guida", ""]
    for page in guide_ids():
        title, summary = _heading(_source(page, catalog) or "")
        lines.append(f"- `{page}`: {title}, {summary}")
    lines += ["", "## Moduli", ""]
    for spec in catalog.modules:
        lines.append(f"- `{spec.type}`: {spec.label}, {spec.kind}")
    return "\n".join(lines) + "\n"


def study_page(page: str, catalog: Catalog) -> str | None:
    """A Studio page by id (a guide page, a module type, or `index`), None if there is none."""
    if page == INDEX:
        return index_page(catalog)
    return _source(page, catalog)
