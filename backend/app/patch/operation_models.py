"""The operations as data: one Pydantic model per kind, mirroring Operation in operations.ts.

Since patch v4 the operations on modules, cables, frames and names take `definition`: they then
apply inside that sub-patch definition (docs/features/subpatch.md#Operazioni).
"""

from typing import Annotated, Any, Literal

from pydantic import Field, TypeAdapter

from app.patch.schema import (
    Definition,
    Frame,
    Macro,
    Patch,
    PortRef,
    Position,
    Scene,
    StrictModel,
    Tempo,
)

type Actor = Literal["user", "llm"]


class AddModule(StrictModel):
    """Adds a module with every parameter; index restores its place in the list on undo."""

    op: Literal["add_module"] = "add_module"
    id: str
    type: str
    position: Position
    params: dict[str, float] | None = None
    label: str | None = None
    index: int | None = None
    definition: str | None = None


class RemoveModule(StrictModel):
    """Removes a module with its cables and layout."""

    op: Literal["remove_module"] = "remove_module"
    id: str
    definition: str | None = None


class MoveModule(StrictModel):
    """Moves a module on the canvas."""

    op: Literal["move_module"] = "move_module"
    id: str
    position: Position
    definition: str | None = None


class Connect(StrictModel):
    """Adds a cable; index restores its place in the list on undo, the end by default.

    amount is required for a cable into a parameter, and only there.
    """

    op: Literal["connect"] = "connect"
    from_: PortRef = Field(alias="from")
    to: PortRef
    amount: float | None = None
    index: int | None = None
    definition: str | None = None


class Disconnect(StrictModel):
    """Removes a cable."""

    op: Literal["disconnect"] = "disconnect"
    from_: PortRef = Field(alias="from")
    to: PortRef
    definition: str | None = None


class SetAmount(StrictModel):
    """Sets how far a cable into a parameter moves it."""

    op: Literal["set_amount"] = "set_amount"
    from_: PortRef = Field(alias="from")
    to: PortRef
    amount: float
    definition: str | None = None


class SetParam(StrictModel):
    """Sets one parameter of a module."""

    op: Literal["set_param"] = "set_param"
    module: str
    param: str
    value: float
    definition: str | None = None


class SetFrame(StrictModel):
    """Creates a frame, or moves, resizes or renames one: the whole frame each time."""

    op: Literal["set_frame"] = "set_frame"
    id: str
    frame: Frame
    definition: str | None = None


class RemoveFrame(StrictModel):
    """Removes a frame; the modules inside stay where they are."""

    op: Literal["remove_frame"] = "remove_frame"
    id: str
    definition: str | None = None


class SetLabel(StrictModel):
    """Gives a module a name; an empty label takes it away."""

    op: Literal["set_label"] = "set_label"
    module: str
    label: str
    definition: str | None = None


class SetMacro(StrictModel):
    """Creates an exposed knob, or replaces the one with its id; index restores its place."""

    op: Literal["set_macro"] = "set_macro"
    macro: Macro
    index: int | None = None
    definition: str | None = None


class RemoveMacro(StrictModel):
    """Removes an exposed knob."""

    op: Literal["remove_macro"] = "remove_macro"
    id: str
    definition: str | None = None


class SetDefinition(StrictModel):
    """Creates a sub-patch definition, or replaces one: the whole definition each time."""

    op: Literal["set_definition"] = "set_definition"
    id: str
    definition: Definition


class RemoveDefinition(StrictModel):
    """Removes a sub-patch definition that no instance uses."""

    op: Literal["remove_definition"] = "remove_definition"
    id: str


class SetScene(StrictModel):
    """Creates a scene, or replaces one: the whole scene each time."""

    op: Literal["set_scene"] = "set_scene"
    id: str
    scene: Scene


class RemoveScene(StrictModel):
    """Removes a scene."""

    op: Literal["remove_scene"] = "remove_scene"
    id: str


class RecallScene(StrictModel):
    """Sets every knob of a scene; morph_s tells who plays it how long to glide there."""

    op: Literal["recall_scene"] = "recall_scene"
    id: str
    morph_s: float | None = None


class SetTempo(StrictModel):
    """The clock that gives the bar of a recall; without tempo there is none."""

    op: Literal["set_tempo"] = "set_tempo"
    tempo: Tempo | None = None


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
    | SetAmount
    | SetParam
    | SetFrame
    | RemoveFrame
    | SetLabel
    | SetMacro
    | RemoveMacro
    | SetDefinition
    | RemoveDefinition
    | SetScene
    | RemoveScene
    | RecallScene
    | SetTempo
    | ReplacePatch,
    Field(discriminator="op"),
]

OPERATIONS: TypeAdapter[list[Operation]] = TypeAdapter(list[Operation])


def operations_json(ops: list[Operation]) -> list[dict[str, Any]]:
    """Operations as plain JSON data; optional fields that are not set are left out."""
    data: list[dict[str, Any]] = OPERATIONS.dump_python(ops, mode="json", exclude_none=True)
    return data


# The operations that change a graph: the patch's own, or a definition's inside.
type GraphOperation = (
    AddModule
    | RemoveModule
    | MoveModule
    | Connect
    | Disconnect
    | SetAmount
    | SetParam
    | SetFrame
    | RemoveFrame
    | SetLabel
    | SetMacro
    | RemoveMacro
)
