"""The notes of a moment and their limits, checked the same way for the page and the MCP tools.

A note is {time_s, note, velocity, duration_s}: when it starts, from the start of the moment,
the MIDI note (60 is middle C), how hard it is struck (0 to 1, as the keyboard module reads
it) and how long it is held. A note held past the end of the moment is cut by it.
"""

from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field

from app.core.locale import say
from app.engine.catalog import Catalog, get_catalog
from app.moments.models import MAX_DURATION_S
from app.patch.schema import Patch, patch_catalog
from app.patch.unroll import module_type_at, unroll_patch

MAX_NOTES = 1000
MAX_PARAM_CHANGES = 5000
MIN_NOTE_S = 0.005
# Without an explicit duration, the moment lasts until the last note ends plus this release.
DEFAULT_TAIL_S = 2.0


class InvalidSequence(ValueError):
    """Notes or a duration that make no moment; the message is for the user."""


class Note(BaseModel):
    """A note of a moment."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, allow_inf_nan=False)

    time_s: Annotated[
        float, Field(ge=0, lt=MAX_DURATION_S, description="Start, in seconds from 0.")
    ]
    note: Annotated[int, Field(ge=0, le=127, description="MIDI note number; 60 is middle C.")]
    velocity: Annotated[float, Field(gt=0, le=1, description="How hard, from 0 to 1.")]
    duration_s: Annotated[
        float, Field(ge=MIN_NOTE_S, le=MAX_DURATION_S, description="How long it is held.")
    ]


Notes = Annotated[list[Note], Field(max_length=MAX_NOTES)]


class ParamChange(BaseModel):
    """A knob of the patch turned at an instant of the moment: automation."""

    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)

    time_s: Annotated[float, Field(ge=0, lt=MAX_DURATION_S, description="When, in seconds.")]
    module: Annotated[str, Field(description="The id of a module of the patch.")]
    param: Annotated[str, Field(description="The id of one of its parameters (get_catalog).")]
    value: Annotated[float, Field(description="The new value, within the parameter's range.")]


ParamChanges = Annotated[list[ParamChange], Field(max_length=MAX_PARAM_CHANGES)]


def moment_duration(notes: list[Note], duration_s: float | None) -> float:
    """The duration of a moment: the one given, or the last note's end plus a release tail.

    InvalidSequence when there is no way to tell how long it lasts, it is too long, or a note
    starts after its end.
    """
    if duration_s is None:
        if not notes:
            raise InvalidSequence(
                say(
                    "a moment without notes needs a length",
                    "un momento senza note ha bisogno di una durata",
                )
            )
        end = max(n.time_s + n.duration_s for n in notes)
        return min(MAX_DURATION_S, round(end + DEFAULT_TAIL_S, 3))
    if not 0 < duration_s <= MAX_DURATION_S:
        raise InvalidSequence(
            say(
                f"the length goes from 0 to {MAX_DURATION_S:g} seconds",
                f"la durata va da 0 a {MAX_DURATION_S:g} secondi",
            )
        )
    late = [n for n in notes if n.time_s >= duration_s]
    if late:
        raise InvalidSequence(
            say(
                f"{len(late)} notes start after the end of the moment ({duration_s:g} s)",
                f"{len(late)} note iniziano dopo la fine del momento ({duration_s:g} s)",
            )
        )
    return duration_s


def notes_json(notes: list[Note]) -> list[dict[str, Any]]:
    """The notes as stored and sent to the engine, in order of time (stable for ties)."""
    return [n.model_dump() for n in sorted(notes, key=lambda n: n.time_s)]


def notes_sound(patch: dict[str, Any]) -> bool:
    """Whether the notes can change the sound: a keyboard module of the patch has a cable out.

    Notes reach only keyboard modules; a keyboard with nothing connected plays nothing. A
    keyboard inside a sub-patch counts once the patch is unrolled.
    """
    if patch.get("definitions"):
        patch = unroll_patch(Patch.model_validate(patch), get_catalog()).sound
    keyboards = {m["id"] for m in patch.get("modules", []) if m.get("type") == "keyboard"}
    return any(c["from"]["module"] in keyboards for c in patch.get("cables", []))


def param_errors(patch: Patch, changes: list[dict[str, Any]], catalog: Catalog) -> list[str]:
    """Every change that names no parameter of the patch or leaves its range, as sentences.

    Each change is {module, param, value, ...}: the shape of a moment's changes and of a
    song's automation curves alike.
    """
    scope = patch_catalog(catalog, patch)
    errors: list[str] = []
    for change in changes:
        module, param, value = change["module"], change["param"], change["value"]
        # A module of the patch, or one inside a sub-patch by its unrolled id.
        module_type = module_type_at(patch, module)
        spec = scope.module(module_type) if module_type else None
        p = spec.param(param) if spec else None
        if module_type is None:
            errors.append(
                say(f'no module "{module}" in the patch', f'nessun modulo "{module}" nella patch')
            )
        elif p is None:
            errors.append(
                say(
                    f'the module "{module}" has no parameter "{param}"',
                    f'il modulo "{module}" non ha il parametro "{param}"',
                )
            )
        elif not p.min <= value <= p.max:
            errors.append(
                say(
                    f'"{module}.{param}" goes from {p.min:g} to {p.max:g}, not {value:g}',
                    f'"{module}.{param}" va da {p.min:g} a {p.max:g}, non {value:g}',
                )
            )
    return list(dict.fromkeys(errors))


def params_json(changes: list[ParamChange]) -> list[dict[str, Any]]:
    """The changes as sent to the engine, in order of time (stable for ties)."""
    return [c.model_dump() for c in sorted(changes, key=lambda c: c.time_s)]
