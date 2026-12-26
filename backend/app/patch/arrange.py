"""Arrange: a tidy layout of a patch by signal flow, left to right, without overlaps.

Used by the MCP tool `arrange` and by the page's "Arrange modules" (the `arrange` message of the
live socket); both apply the result as move_module operations in one undoable change. Pure and
deterministic: the same patch gives the same layout whatever the order of its modules.

The modules go in columns (layers). A module sits one column right of the furthest module that
feeds it (longest path over the cables), so a chain reads left to right: sources and time
first, then sound, timbre, dynamics; the output modules always take the last column. Feedback
cables are ignored for the layering. A module without cables goes to the column of its family.
In a column the modules stack top to bottom, ordered by the modules that feed them, then by
family and id; columns are as wide as their widest module.
"""

from collections import defaultdict

from app.engine.catalog import Catalog, ModuleSpec
from app.patch.footprint import Footprint, footprint
from app.patch.operation_models import MoveModule
from app.patch.schema import Patch, Position, patch_catalog

COLUMN_GAP = 80.0  # room for the cables that run between columns
ROW_GAP = 40.0
# A type the catalog no longer knows cannot be in a valid patch; this keeps arrange total.
UNKNOWN_SIZE = 200.0

# Where each family stands in the flow; io splits into the keyboard (a source) and the output.
FAMILY_RANK = {
    "chance": 0,
    "time": 0,
    "modulation": 0,
    "sound": 1,
    "timbre": 2,
    "dynamics": 3,
    "space": 3,
}
SOURCE_RANK = 0
SINK_RANK = 4


def flow_rank(spec: ModuleSpec | None) -> int:
    """The place of a module type in the flow: 0 for sources and time, 4 for the output."""
    if spec is None:
        return SINK_RANK - 1
    if spec.family == "io":
        return SOURCE_RANK if spec.behavior == "live" or not spec.inputs else SINK_RANK
    return FAMILY_RANK.get(spec.family, SINK_RANK - 1)


def _acyclic_edges(
    ids: list[str], edges: dict[str, list[str]], key: dict[str, tuple[int, str]]
) -> dict[str, list[str]]:
    """The cables without the ones that close a loop, found by a depth first search."""
    kept: dict[str, list[str]] = defaultdict(list)
    state: dict[str, int] = {}  # 1 on the stack, 2 done

    def visit(node: str) -> None:
        state[node] = 1
        for nxt in sorted(set(edges[node]), key=key.__getitem__):
            if state.get(nxt) == 1:
                continue  # feedback: it would make the layering loop forever
            kept[node].append(nxt)
            if nxt not in state:
                visit(nxt)
        state[node] = 2

    for node in sorted(ids, key=key.__getitem__):
        if node not in state:
            visit(node)
    return kept


def _layers(patch: Patch, catalog: Catalog) -> list[list[str]]:
    specs = {m.id: catalog.module(m.type) for m in patch.modules}
    ids = sorted(specs)
    key = {i: (flow_rank(specs[i]), i) for i in ids}
    edges: dict[str, list[str]] = defaultdict(list)
    connected: set[str] = set()
    for cable in patch.cables:
        a, b = cable.from_.module, cable.to.module
        if a != b and a in specs and b in specs:
            edges[a].append(b)
            connected |= {a, b}
    dag = _acyclic_edges(ids, edges, key)
    preds: dict[str, list[str]] = defaultdict(list)
    for a, targets in dag.items():
        for b in targets:
            preds[b].append(a)

    sinks = {i for i in ids if flow_rank(specs[i]) == SINK_RANK}
    layer: dict[str, int] = {}

    def depth(node: str) -> int:
        if node not in layer:
            layer[node] = max((depth(p) + 1 for p in preds[node] if p not in sinks), default=0)
        return layer[node]

    flowing = [i for i in ids if i in connected and i not in sinks]
    for node in flowing:
        depth(node)
    # Loose modules join their family's column, within the columns the flow already uses.
    widest = max((layer[i] for i in flowing), default=SINK_RANK - 1)
    for node in ids:
        if node not in connected and node not in sinks:
            layer[node] = min(flow_rank(specs[node]), widest)
    last = max((layer[i] for i in ids if i not in sinks), default=-1)
    for node in sinks:
        layer[node] = last + 1
    columns: dict[int, list[str]] = defaultdict(list)
    for node in ids:
        columns[layer[node]].append(node)
    ordered = [columns[k] for k in sorted(columns)]

    # Within a column, follow the order of the modules that feed it.
    place: dict[str, int] = {}
    result: list[list[str]] = []
    for column in ordered:

        def weight(node: str) -> tuple[float, int, str]:
            fed_by = [place[p] for p in preds[node] if p in place]
            mean = sum(fed_by) / len(fed_by) if fed_by else float("inf")
            return (mean, *key[node])

        column = sorted(column, key=weight)
        for index, node in enumerate(column):
            place[node] = index
        result.append(column)
    return result


def arrange(patch: Patch, catalog: Catalog) -> dict[str, Position]:
    """A position for every module: columns by signal flow from the patch's top left corner."""
    if not patch.modules:
        return {}
    # A sub-patch instance is placed as a module, by its definition's spec.
    catalog = patch_catalog(catalog, patch)
    types = {m.id: m.type for m in patch.modules}
    positions = list(patch.layout.modules.values())
    left = min((p.x for p in positions), default=0.0)
    top = min((p.y for p in positions), default=0.0)

    def size(node: str) -> Footprint:
        spec = catalog.module(types[node])
        if spec is None:
            return Footprint(width=UNKNOWN_SIZE, height=UNKNOWN_SIZE, inputs={}, outputs={})
        return footprint(spec, node)

    result: dict[str, Position] = {}
    x = left
    for column in _layers(patch, catalog):
        y = top
        width = 0.0
        for node in column:
            box = size(node)
            result[node] = Position(x=float(round(x)), y=float(round(y)))
            y += box.height + ROW_GAP
            width = max(width, box.width)
        x += width + COLUMN_GAP
    return result


def arrange_operations(patch: Patch, catalog: Catalog) -> list[MoveModule]:
    """The move_module operations that arrange the patch; empty when it is already arranged."""
    moves: list[MoveModule] = []
    for module_id, position in sorted(arrange(patch, catalog).items()):
        if patch.layout.modules.get(module_id) != position:
            moves.append(MoveModule(id=module_id, position=position))
    return moves
