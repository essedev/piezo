"""Tables of the moments: what the user played (moment) and how it felt to them (annotation).

A moment is immutable but for its title: a snapshot of the patch with the notes played on it.
Renders and their audio are in app/render/models.py.
"""

import uuid
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    Double,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Entity

MAX_TITLE = 120
MAX_DURATION_S = 60.0
TEMPO_RANGE_BPM = (20.0, 400.0)
MAX_ANNOTATION_NOTE = 500


class Moment(Entity):
    """A patch played with a sequence of notes: the unit the user listens to and labels."""

    __tablename__ = "moment"
    __table_args__ = (
        Index(
            "ix_moment_user_id_active",
            "user_id",
            "created_at",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        # Target of annotation's composite key: a judgment belongs to the moment's owner.
        UniqueConstraint("id", "user_id"),
        CheckConstraint(f"char_length(title) <= {MAX_TITLE}", name="title_length"),
        CheckConstraint(f"duration_s > 0 AND duration_s <= {MAX_DURATION_S}", name="duration"),
        CheckConstraint(
            f"tempo_bpm BETWEEN {TEMPO_RANGE_BPM[0]} AND {TEMPO_RANGE_BPM[1]}", name="tempo"
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    title: Mapped[str | None] = mapped_column(Text)
    # The whole patch as it was played, not a reference: the live patch moves on and may
    # never be saved, and a saved patch can be overwritten.
    patch: Mapped[dict[str, Any]] = mapped_column(JSONB)
    schema_version: Mapped[int] = mapped_column(Integer)
    # The saved patch (document) the live patch was editing, if any: where it comes from.
    patch_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("patch.id"))
    # [{time_s, note, velocity, duration_s}], times from the start of the moment.
    notes: Mapped[list[Any]] = mapped_column(JSONB)
    duration_s: Mapped[float] = mapped_column(Double)
    tempo_bpm: Mapped[float | None] = mapped_column(Double)


class Annotation(Entity):
    """The user's judgment of a moment, after listening to one of its renders."""

    __tablename__ = "annotation"
    __table_args__ = (
        ForeignKeyConstraint(["moment_id", "user_id"], ["moment.id", "moment.user_id"]),
        Index(
            "ix_annotation_moment_id_active",
            "moment_id",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        CheckConstraint("valence BETWEEN -1 AND 1", name="valence"),
        CheckConstraint("arousal BETWEEN -1 AND 1", name="arousal"),
        CheckConstraint(f"char_length(note) <= {MAX_ANNOTATION_NOTE}", name="note_length"),
        CheckConstraint(
            "valence IS NOT NULL OR arousal IS NOT NULL OR cardinality(words) > 0 "
            "OR note IS NOT NULL",
            name="not_empty",
        ),
        Index(
            "ix_annotation_song_render_id_active",
            "song_render_id",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        # A judgment is of a moment or of a song's render, never both.
        CheckConstraint("(moment_id IS NULL) <> (song_render_id IS NULL)", name="one_target"),
    )

    # The moment judged; None for a judgment of a song (song_render_id).
    moment_id: Mapped[uuid.UUID | None]
    user_id: Mapped[uuid.UUID]
    # The render the user heard; None only if it was never rendered (not via the API).
    render_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("render.id"))
    # The song render the user heard, for a judgment of a song: kept from then on.
    song_render_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("song_render.id"))
    valence: Mapped[float | None] = mapped_column(Double)
    arousal: Mapped[float | None] = mapped_column(Double)
    words: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    note: Mapped[str | None] = mapped_column(Text)
