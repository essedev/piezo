"""A patch handed over by an MCP client as JSON, made whole before it is checked.

A client writing a patch by hand gives the parameters it changes and rarely a layout: a missing
parameter takes its default, as add_module does, and a layout that misses a module is made anew
by signal flow (app/patch/arrange.py). The inside of a sub-patch definition is completed the same
way, its modules placed in a row when it has no layout. Everything else is checked as any patch
from the network (parse_graph), with every problem in the message.
"""

from typing import Any

from app.engine.catalog import Catalog
from app.library.service import InvalidPatch, parse_graph
from app.patch.arrange import arrange
from app.patch.schema import PATCH_SCHEMA_VERSION, Patch, inner_catalog, patch_catalog


def given_patch(graph: Any, catalog: Catalog) -> Patch:
    """The patch with every parameter and a position for each module; InvalidPatch otherwise.

    An older schema_version is migrated like any stored patch; a missing one means the current.
    """
    if not isinstance(graph, dict):
        raise InvalidPatch("patch non valida: serve un oggetto JSON")
    data: dict[str, Any] = {"schema_version": PATCH_SCHEMA_VERSION, "cables": [], **graph}
    definitions = data.get("definitions")
    if isinstance(definitions, dict):
        data["definitions"] = {
            k: _whole_definition(d, inner_catalog(catalog)) for k, d in definitions.items()
        }
    modules = data.get("modules")
    if isinstance(modules, list):
        data["modules"] = [_with_defaults(m, catalog) for m in modules]
    layout = data.get("layout")
    if layout is None:
        layout = {"modules": {}}
    modules = data.get("modules")
    if isinstance(layout, dict) and isinstance(modules, list):
        known = layout.get("modules")
        placed: dict[str, Any] = known if isinstance(known, dict) else {}
        ids = [m.get("id") for m in modules if isinstance(m, dict)]
        if any(i not in placed for i in ids):
            temporary = {"modules": {i: {"x": 0.0, "y": 0.0} for i in ids if isinstance(i, str)}}
            draft = parse_graph({**data, "layout": temporary}, catalog)
            arranged = arrange(draft, patch_catalog(catalog, draft))
            placed = {i: {"x": p.x, "y": p.y} for i, p in arranged.items()}
        layout = {**layout, "modules": placed}
    return parse_graph({**data, "layout": layout}, catalog)


def _whole_definition(definition: Any, inner: Catalog) -> Any:
    """A definition with every inner parameter and, when it has none, a layout in a row."""
    if not isinstance(definition, dict) or not isinstance(definition.get("patch"), dict):
        return definition
    inside: dict[str, Any] = {"cables": [], **definition["patch"]}
    modules = inside.get("modules")
    if isinstance(modules, list):
        inside["modules"] = [_with_defaults(m, inner) for m in modules]
        if not isinstance(inside.get("layout"), dict):
            ids = [m.get("id") for m in modules if isinstance(m, dict)]
            inside["layout"] = {
                "modules": {i: {"x": n * 260.0, "y": 0.0} for n, i in enumerate(ids)}
            }
    return {**definition, "patch": inside}


def _with_defaults(module: Any, catalog: Catalog) -> Any:
    if not isinstance(module, dict):
        return module
    module_type = module.get("type")
    spec = catalog.module(module_type) if isinstance(module_type, str) else None
    params = module.get("params", {})
    if spec is None or not isinstance(params, dict):
        return module
    defaults = {p.id: p.default for p in spec.params}
    return {**module, "params": {**defaults, **params}}
