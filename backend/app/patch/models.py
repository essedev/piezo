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
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    patch: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # Grows by one with every change; clients compare it to know they are in sync.
    version: Mapped[int] = mapped_column(Integer, server_default="0")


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
    )

    live_patch_id: Mapped[uuid.UUID]
    user_id: Mapped[uuid.UUID]
    version: Mapped[int] = mapped_column(Integer)
    actor: Mapped[str] = mapped_column(Text)
    # The MCP client that made the change; the foreign key to oauth_client arrives with M4.
    oauth_client_id: Mapped[uuid.UUID | None]
    ops: Mapped[list[Any]] = mapped_column(JSONB)
    inverse: Mapped[list[Any]] = mapped_column(JSONB)
    undoes: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("patch_change.id"))
    redoes: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("patch_change.id"))


class SavedPatch(Entity):
    """A patch in the user's library ("Le mie patch"), with where it comes from."""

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
