"""The Studio pages the MCP server hands to the model: the guide (general pages, in the order of
its order.json) and one page per module type, in English and in Italian.

They are the Markdown files the page shows, engine/modules/docs/en and engine/modules/docs/it;
an id is the same page in both. A page is looked up by id among the known ones, never by joining
a path, so an id cannot reach outside the docs directory.
"""

import json
from pathlib import Path
from typing import Literal

from app.core.config import get_settings
from app.engine.catalog import Catalog
from app.engine.labels import in_english

type Language = Literal["en", "it"]

INDEX = "index"
# The words of the index: its summary, the heading of the guide, the heading of the modules.
_INDEX_WORDS: dict[Language, tuple[str, str, str]] = {
    "en": ("every page of Studio", "Guide", "Modules"),
    "it": ("l'indice delle pagine", "Guida", "Moduli"),
}


def _pages_dir(language: Language) -> Path:
    return get_settings().module_docs / language


def _guide_dir(language: Language) -> Path:
    return _pages_dir(language) / "guide"


def guide_ids() -> list[str]:
    """The guide page ids, in reading order: the same in every language."""
    order = json.loads((_guide_dir("en") / "order.json").read_text(encoding="utf-8"))
    return [str(page) for page in order]


def _heading(source: str) -> tuple[str, str]:
    lines = source.split("\n")
    return lines[0].removeprefix("# ").strip(), (lines[1] if len(lines) > 1 else "").strip()


def _source(page: str, catalog: Catalog, language: Language) -> str | None:
    if page in guide_ids():
        return (_guide_dir(language) / f"{page}.md").read_text(encoding="utf-8")
    if catalog.module(page) is not None:
        return (_pages_dir(language) / f"{page}.md").read_text(encoding="utf-8")
    return None


def index_page(catalog: Catalog, language: Language) -> str:
    """The table of contents of Studio in Markdown: each page id with its title and summary."""
    summary, guide, modules = _INDEX_WORDS[language]
    lines = ["# Studio", summary, "", f"## {guide}", ""]
    for page in guide_ids():
        title, about = _heading(_source(page, catalog, language) or "")
        lines.append(f"- `{page}`: {title}, {about}")
    lines += ["", f"## {modules}", ""]
    for spec in catalog.modules:
        named = in_english(spec) if language == "en" else spec
        lines.append(f"- `{spec.type}`: {named.label}, {named.kind}")
    return "\n".join(lines) + "\n"


def study_page(page: str, catalog: Catalog, language: Language = "en") -> str | None:
    """A Studio page by id (a guide page, a module type, or `index`), None if there is none."""
    if page == INDEX:
        return index_page(catalog, language)
    return _source(page, catalog, language)
