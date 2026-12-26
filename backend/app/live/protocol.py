"""The messages of the live session on /ws/live (docs/features/live-session.md#Protocol).

Client messages are parsed with Pydantic, as strictly as the operations they carry; server
messages are plain JSON objects built here, so their shape is in one place.
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, TypeAdapter

from app.patch.document import DocumentState
from app.patch.history import History
from app.patch.operation_models import Operation
from app.patch.schema import Patch
from app.patch.service import Committed


class _Message(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Apply(_Message):
    """A group of operations; the server applies it on its current version."""

    type: Literal["apply"]
    # Chosen by the client: it recognizes its own change, and a resend is not applied twice.
    id: str = Field(min_length=1, max_length=64)
    # The version the client saw: for the logs, never a reason to refuse.
    base_version: int = Field(ge=0)
    ops: list[Operation]
    coalesce_key: str | None = Field(default=None, min_length=1, max_length=128)


class Undo(_Message):
    """Undo the newest step of the shared stack."""

    type: Literal["undo"]


class Redo(_Message):
    """Redo the newest undone step."""

    type: Literal["redo"]


class Init(_Message):
    """The first live patch of a user who has none, at version 0."""

    type: Literal["init"]
    patch: Patch


class Arrange(_Message):
    """Lay the modules out by signal flow ("Arrange modules"): one undoable change of moves."""

    type: Literal["arrange"]
    # Chosen by the client, as for apply: its own change and a resend are recognized by it.
    id: str = Field(min_length=1, max_length=64)


class Presence(_Message):
    """What the page is doing: whether its audio runs and which notes are held right now.

    Sent on every change of either; never answered. MCP clients read it with get_session.
    """

    type: Literal["presence"]
    audio: StrictBool
    notes: list[Annotated[int, Field(ge=0, le=127)]] = Field(max_length=128)


class Language(_Message):
    """The language the page speaks: the reasons of the refusals that follow are in it."""

    type: Literal["language"]
    language: Literal["en", "it"]


type ClientMessage = Annotated[
    Apply | Undo | Redo | Init | Arrange | Presence | Language, Field(discriminator="type")
]

CLIENT_MESSAGE: TypeAdapter[ClientMessage] = TypeAdapter(ClientMessage)


def snapshot_message(
    patch: dict[str, Any] | None,
    version: int,
    history: History,
    client: str,
    document: DocumentState,
) -> dict[str, Any]:
    """The whole live patch, sent on opening and when the first patch is created.

    client is the id the server gave this connection: the page finds its own changes by it.
    document is the saved patch being edited and whether there are unsaved changes.
    """
    return {
        "type": "snapshot",
        "version": version,
        "patch": patch,
        "can_undo": history.can_undo,
        "can_redo": history.can_redo,
        "client": client,
        "document": document.to_json(),
    }


def change_message(committed: Committed, client_name: str | None = None) -> dict[str, Any]:
    """A change written to the live patch, for every connection of its user.

    client_name is the name of the MCP client that made it (None for the page): the page
    names it in a notice, with the note the client gave for it.
    """
    change = committed.change
    return {
        "type": "change",
        "version": change.version,
        "ops": change.ops,
        "kind": committed.kind,
        "actor": change.actor,
        "client": change.client,
        "client_name": client_name,
        "id": change.request_id,
        "note": change.note,
        "can_undo": committed.history.can_undo,
        "can_redo": committed.history.can_redo,
        "document": committed.document.to_json(),
    }


def document_message(version: int, document: DocumentState) -> dict[str, Any]:
    """The document changed without a change of the patch: saved, saved as, renamed, deleted."""
    return {"type": "document", "version": version, "document": document.to_json()}


def play_note_message(
    note: int, velocity: float, duration_ms: int, client_name: str | None
) -> dict[str, Any]:
    """A short note an MCP client asks the open pages to play on their keyboard modules."""
    return {
        "type": "test_note",
        "note": note,
        "velocity": velocity,
        "duration_ms": duration_ms,
        "client_name": client_name,
    }


def reject_message(
    request_id: str | None, error: str | None, version: int | None
) -> dict[str, Any]:
    """A message the server did not apply, for its sender only.

    id is the apply's (None for undo, redo, init and unreadable messages). error is None only
    for an apply that was already applied before a reconnection: the snapshot has it.
    """
    return {"type": "reject", "id": request_id, "error": error, "version": version}
