"""The operations as data: one Pydantic model per kind, mirroring Operation in operations.ts."""

from typing import Annotated, Any, Literal

from pydantic import Field, TypeAdapter

from app.patch.schema import Patch, PortRef, Position, StrictModel

type Actor = Literal["user", "llm"]


class AddModule(StrictModel):
    """Adds a module with every parameter; index restores its place in the list on undo."""

    op: Literal["add_module"] = "add_module"
    id: str
    type: str
    position: Position
    params: dict[str, float] | None = None
    index: int | None = None


class RemoveModule(StrictModel):
    """Removes a module with its cables and layout."""

    op: Literal["remove_module"] = "remove_module"
    id: str


class MoveModule(StrictModel):
    """Moves a module on the canvas."""

    op: Literal["move_module"] = "move_module"
    id: str
    position: Position


class Connect(StrictModel):
    """Adds a cable; color and index default to the least used color and the end of the list."""

    op: Literal["connect"] = "connect"
    from_: PortRef = Field(alias="from")
    to: PortRef
    # A JavaScript number: 2.0 is a valid color, 2.5 is rejected by the operation, not here.
    color: int | float | None = None
    index: int | None = None


class Disconnect(StrictModel):
    """Removes a cable."""

    op: Literal["disconnect"] = "disconnect"
    from_: PortRef = Field(alias="from")
    to: PortRef


class SetCableColor(StrictModel):
    """Recolors a cable."""

    op: Literal["set_cable_color"] = "set_cable_color"
    from_: PortRef = Field(alias="from")
    to: PortRef
    color: int | float


class SetParam(StrictModel):
    """Sets one parameter of a module."""

    op: Literal["set_param"] = "set_param"
    module: str
    param: str
    value: float


class ReplacePatch(StrictModel):
    """Replaces the whole patch (a template, a saved patch, an import)."""

    op: Literal["replace_patch"] = "replace_patch"
    patch: Patch


type Operation = Annotated[
    AddModule
    | RemoveModule
    | MoveModule
    | Connect
    | Disconnect
    | SetCableColor
    | SetParam
    | ReplacePatch,
    Field(discriminator="op"),
]

OPERATIONS: TypeAdapter[list[Operation]] = TypeAdapter(list[Operation])


def operations_json(ops: list[Operation]) -> list[dict[str, Any]]:
    """Operations as plain JSON data; optional fields that are not set are left out."""
    data: list[dict[str, Any]] = OPERATIONS.dump_python(ops, mode="json", exclude_none=True)
    return data
