"""The document of the live patch: which saved patch it edits, and whether it has unsaved changes.

live_patch.document_id is the saved patch being edited (None: untitled) and saved_version the
version of the live patch when it was last saved or opened. An untitled patch opened from a
demo or a moment keeps its title (live_patch.title), shown as its name and proposed by "Salva
con nome"; saving gives it a document, whose name replaces the title. The patch is dirty when
its version differs, or when its content is saved nowhere (saved_version None). Opening a
document or starting a new patch is a replace_patch change that also records the document
before and after it (patch_change.document_switch), so undoing and redoing it bring the
document back too.

After any undo or redo of a document, the patch is clean again when its content equals the
saved graph: undoing the last edits back to what was saved needs no save. Every function runs
in the caller's transaction, with the live_patch row locked.
"""

import uuid
from dataclasses import dataclass
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.patch.models import LivePatch, PatchChange, SavedPatch


@dataclass(frozen=True)
class DocumentState:
    """The document of a live patch as the page and MCP clients see it."""

    id: uuid.UUID | None
    name: str | None
    dirty: bool

    def to_json(self) -> dict[str, Any]:
        """The document in the messages of the live socket and in the API."""
        return {
            "id": None if self.id is None else str(self.id),
            "name": self.name,
            "dirty": self.dirty,
        }


UNTITLED_CLEAN = DocumentState(id=None, name=None, dirty=False)


def is_dirty(live: LivePatch) -> bool:
    """Whether the live patch has changes saved nowhere."""
    return live.saved_version is None or live.saved_version != live.version


async def _active_document(
    session: AsyncSession, live: LivePatch, document_id: uuid.UUID
) -> SavedPatch | None:
    row: SavedPatch | None = await session.scalar(
        select(SavedPatch).where(
            SavedPatch.id == document_id,
            SavedPatch.user_id == live.user_id,
            SavedPatch.deleted_at.is_(None),
        )
    )
    return row


async def document_state(session: AsyncSession, live: LivePatch | None) -> DocumentState:
    """The document of a live patch, with its current name; untitled and clean without one."""
    if live is None:
        return UNTITLED_CLEAN
    name = live.title
    if live.document_id is not None:
        row = await _active_document(session, live, live.document_id)
        name = row.name if row is not None else None
    return DocumentState(id=live.document_id, name=name, dirty=is_dirty(live))


def switch_from(live: LivePatch, to: uuid.UUID | None, title: str | None = None) -> dict[str, Any]:
    """The document_switch of a change that moves the live patch to another document.

    Both sides carry the title of an untitled patch, so undo and redo bring it back too.
    """
    return {
        "before": {
            "id": None if live.document_id is None else str(live.document_id),
            "clean": not is_dirty(live),
            "title": live.title,
        },
        "after": {"id": None if to is None else str(to), "title": title},
    }


def open_document(live: LivePatch, document_id: uuid.UUID | None, title: str | None = None) -> None:
    """Makes the live patch, at its current version, a clean copy of a document (or untitled,
    with an optional title). A document's name replaces any title."""
    live.document_id = document_id
    live.saved_version = live.version
    live.title = title if document_id is None else None


def detach_document(live: LivePatch) -> None:
    """The document is gone: the live patch becomes untitled, its content saved nowhere."""
    live.document_id = None
    live.saved_version = None
    live.title = None


async def settle_after_step(
    session: AsyncSession,
    live: LivePatch,
    stepped: PatchChange,
    direction: Literal["undo", "redo"],
) -> None:
    """Puts the document back after an undo or a redo of `stepped`, the change it reverted.

    A step across an open or a new patch returns to the document on that side of it; a
    document deleted since leaves the patch untitled. Then a document whose saved graph equals
    the live patch is clean. An untitled patch is clean only where the switch says it was.
    """
    switch = stepped.document_switch
    if switch is not None:
        side = switch["before"] if direction == "undo" else switch["after"]
        target = None if side["id"] is None else uuid.UUID(side["id"])
        clean = bool(side.get("clean", True))
        title = side.get("title")
        if target is not None and await _active_document(session, live, target) is None:
            target, clean, title = None, False, None
        live.document_id = target
        live.title = title if target is None else None
        if target is None:
            live.saved_version = live.version if clean else None
            return
    if live.document_id is None:
        return
    row = await _active_document(session, live, live.document_id)
    if row is None:
        detach_document(live)
    elif row.graph == live.patch:
        live.saved_version = live.version
