"""Tables of the patch: the live patch the backend owns, its history and the saved library."""

import uuid
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Entity

ACTOR_CHECK = "actor IN ('user', 'llm')"
STACK_CHECK = "stack IN ('undo', 'redo')"
# The reason an MCP client gives for a change: one short sentence, shown in the page's notice.
MAX_NOTE = 160
# The title of an untitled live patch: a demo's or a moment's, as long as a saved patch's name.
MAX_TITLE = 120


class LivePatch(Entity):
    """The live patch of a user, the one page and MCP clients edit together."""

    __tablename__ = "live_patch"
    __table_args__ = (
        Index(
            "uq_live_patch_user_id_active",
            "user_id",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
        # Target of patch_change's composite key: a change always belongs to the patch's owner.
        UniqueConstraint("id", "user_id"),
        CheckConstraint(f"char_length(title) <= {MAX_TITLE}", name="title_length"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    patch: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # Grows by one with every change; clients compare it to know they are in sync.
    version: Mapped[int] = mapped_column(Integer, server_default="0")
    # The saved patch being edited (the document); None while the patch is untitled.
    document_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("patch.id"))
    # The version last saved or opened: the patch has unsaved changes when version differs.
    # None when its content is saved nowhere, as after its document was deleted.
    saved_version: Mapped[int | None] = mapped_column(Integer)
    # The name an untitled patch shows: the title of the demo or moment it was opened from.
    # None while it has a document (whose name it shows) or comes from nowhere in particular.
    title: Mapped[str | None] = mapped_column(Text)


class PatchChange(Entity):
    """One group of operations applied to a live patch, with its inverse and its author."""

    __tablename__ = "patch_change"
    __table_args__ = (
        ForeignKeyConstraint(["live_patch_id", "user_id"], ["live_patch.id", "live_patch.user_id"]),
        # Never partial: a version number is never reused, even by a deleted change.
        UniqueConstraint("live_patch_id", "version"),
        CheckConstraint(ACTOR_CHECK, name="actor"),
        CheckConstraint("version > 0", name="version_positive"),
        CheckConstraint("undoes IS NULL OR redoes IS NULL", name="undo_or_redo"),
        CheckConstraint(STACK_CHECK, name="stack"),
        CheckConstraint(f"char_length(note) <= {MAX_NOTE}", name="note_length"),
        # The top of each stack is its highest version: undo and redo read it through this.
        Index(
            "ix_patch_change_stack",
            "live_patch_id",
            "stack",
            "version",
            postgresql_where=text("stack IS NOT NULL"),
        ),
        # A resent apply (after a reconnection) is recognized by its id and not applied twice.
        Index(
            "uq_patch_change_request_id",
            "live_patch_id",
            "request_id",
            unique=True,
            postgresql_where=text("request_id IS NOT NULL"),
        ),
    )

    live_patch_id: Mapped[uuid.UUID]
    user_id: Mapped[uuid.UUID]
    version: Mapped[int] = mapped_column(Integer)
    actor: Mapped[str] = mapped_column(Text)
    # The MCP client that made the change (oauth_client.id), None for the page.
    oauth_client_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("oauth_client.id"))
    ops: Mapped[list[Any]] = mapped_column(JSONB)
    inverse: Mapped[list[Any]] = mapped_column(JSONB)
    undoes: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("patch_change.id"))
    redoes: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("patch_change.id"))
    # The connection that sent it: a page socket, or the OAuth client of an MCP change.
    client: Mapped[str | None] = mapped_column(Text)
    # The id the client chose for its apply; undo and redo have none.
    request_id: Mapped[str | None] = mapped_column(Text)
    # Continuous edits with the same key merge into one undo step (see app/patch/history.py).
    coalesce_key: Mapped[str | None] = mapped_column(Text)
    # Which stack the change sits on, if any: the shared undo and redo stacks live here, so a
    # restart loses nothing. Mutable, unlike the rest of the row.
    stack: Mapped[str | None] = mapped_column(Text)
    # Why the change was made, in the words of the MCP client that made it.
    note: Mapped[str | None] = mapped_column(Text)
    # Set on a change that opened a document or started a new patch: the document before and
    # after it, so undo and redo put the document back too (app/patch/document.py).
    document_switch: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class PatchFolder(Entity):
    """A folder of the user's library: one level, a name unique among the user's folders.

    Deleting it (soft) leaves its patches in the library, out of any folder.
    """

    __tablename__ = "patch_folder"
    __table_args__ = (
        Index(
            "uq_patch_folder_name_active",
            "user_id",
            text("lower(name)"),
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    name: Mapped[str] = mapped_column(Text)


class SavedPatch(Entity):
    """A patch in the user's library ("Le mie patch"), with where it comes from.

    A document: the live patch opens it, and saving overwrites its graph.
    """

    __tablename__ = "patch"
    __table_args__ = (
        Index("ix_patch_user_id_active", "user_id", postgresql_where=text("deleted_at IS NULL")),
        CheckConstraint("origin IN ('user', 'llm')", name="origin"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    name: Mapped[str] = mapped_column(Text)
    graph: Mapped[dict[str, Any]] = mapped_column(JSONB)
    schema_version: Mapped[int] = mapped_column(Integer)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("patch.id"))
    origin: Mapped[str] = mapped_column(Text)
    # The folder that holds it, null outside every folder; moving it is not a save.
    folder_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("patch_folder.id"), index=True)
