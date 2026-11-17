"""The notes of a moment and their limits, checked the same way for the page and the MCP tools.

A note is {time_s, note, velocity, duration_s}: when it starts, from the start of the moment,
the MIDI note (60 is middle C), how hard it is struck (0 to 1, as the keyboard module reads
it) and how long it is held. A note held past the end of the moment is cut by it.
"""

from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field

from app.moments.models import MAX_DURATION_S

MAX_NOTES = 1000
MIN_NOTE_S = 0.005
# Without an explicit duration, the moment lasts until the last note ends plus this release.
DEFAULT_TAIL_S = 2.0


class InvalidSequence(ValueError):
    """Notes or a duration that make no moment; the message is for the user, in Italian."""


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


def moment_duration(notes: list[Note], duration_s: float | None) -> float:
    """The duration of a moment: the one given, or the last note's end plus a release tail.

    InvalidSequence when there is no way to tell how long it lasts, it is too long, or a note
    starts after its end.
    """
    if duration_s is None:
        if not notes:
            raise InvalidSequence("un momento senza note ha bisogno di una durata")
        end = max(n.time_s + n.duration_s for n in notes)
        return min(MAX_DURATION_S, round(end + DEFAULT_TAIL_S, 3))
    if not 0 < duration_s <= MAX_DURATION_S:
        raise InvalidSequence(f"la durata va da 0 a {MAX_DURATION_S:g} secondi")
    late = [n for n in notes if n.time_s >= duration_s]
    if late:
        raise InvalidSequence(
            f"{len(late)} note iniziano dopo la fine del momento ({duration_s:g} s)"
        )
    return duration_s


def notes_json(notes: list[Note]) -> list[dict[str, Any]]:
    """The notes as stored and sent to the engine, in order of time (stable for ties)."""
    return [n.model_dump() for n in sorted(notes, key=lambda n: n.time_s)]


def notes_sound(patch: dict[str, Any]) -> bool:
    """Whether the notes can change the sound: a keyboard module of the patch has a cable out.

    Notes reach only keyboard modules; a keyboard with nothing connected plays nothing.
    """
    keyboards = {m["id"] for m in patch.get("modules", []) if m.get("type") == "keyboard"}
    return any(c["from"]["module"] in keyboards for c in patch.get("cables", []))
