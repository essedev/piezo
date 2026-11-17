"""What the page's API sends and receives about moments, renders and annotations."""

import uuid
from datetime import datetime
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.engine import host
from app.moments.models import MAX_ANNOTATION_NOTE, MAX_TITLE, TEMPO_RANGE_BPM, Annotation, Moment
from app.moments.sequence import Notes
from app.render.models import Render

MAX_WORDS = 12
MAX_WORD_LENGTH = 40


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class NewMoment(_Body):
    """A moment to save: the notes played on the live patch, or on a patch the page sends.

    Without `patch` the moment takes the live patch as it is now (with `live_version`, only if
    it is still at that version) and the document it edits. With `patch`, `patch_id` may name
    the saved patch it comes from. Without `duration_s` the moment lasts until the last note
    ends plus a release.
    """

    title: str | None = Field(default=None, max_length=4 * MAX_TITLE)
    notes: Notes = []
    duration_s: float | None = None
    tempo_bpm: Annotated[float | None, Field(ge=TEMPO_RANGE_BPM[0], le=TEMPO_RANGE_BPM[1])] = None
    patch: dict[str, Any] | None = None
    patch_id: uuid.UUID | None = None
    live_version: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def _one_source(self) -> NewMoment:
        if self.patch is None and self.patch_id is not None:
            raise ValueError("patch_id goes with patch: the live patch has its own document")
        if self.patch is not None and self.live_version is not None:
            raise ValueError("live_version goes with the live patch, not with patch")
        return self


class Retitle(_Body):
    """A new title for a moment; null removes it."""

    title: str | None = Field(max_length=4 * MAX_TITLE)


class NewAnnotation(_Body):
    """The user's judgment after listening: at least one of the four parts.

    Valence goes from -1 (unpleasant, sad) to 1 (pleasant); arousal from -1 (calm) to 1
    (agitated). Without `render_id` it refers to the moment's latest render.
    """

    valence: Annotated[float | None, Field(ge=-1, le=1)] = None
    arousal: Annotated[float | None, Field(ge=-1, le=1)] = None
    words: Annotated[list[str], Field(max_length=MAX_WORDS)] = []
    note: str | None = Field(default=None, max_length=4 * MAX_ANNOTATION_NOTE)
    render_id: uuid.UUID | None = None


class RenderView(BaseModel):
    """A render of a moment: which engine made it, its features, where its audio is."""

    id: uuid.UUID
    engine_version: str
    # Made by the engine.wasm the page runs now: what the user hears playing the patch.
    current_engine: bool
    sample_rate: int
    frames: int
    samples_sha256: str
    features: dict[str, Any]
    audio_url: str
    audio_bytes: int | None
    created_at: datetime

    @classmethod
    def of(cls, render: Render, audio_bytes: int | None) -> RenderView:
        """The public view of a render row."""
        return cls(
            id=render.id,
            engine_version=render.engine_version,
            current_engine=render.engine_version == host.engine_version(),
            sample_rate=render.sample_rate,
            frames=render.frames,
            samples_sha256=render.samples_sha256,
            features=render.features,
            audio_url=f"/api/moments/{render.moment_id}/renders/{render.id}/audio",
            audio_bytes=audio_bytes,
            created_at=render.created_at,
        )


class AnnotationView(BaseModel):
    """A judgment of a moment."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    render_id: uuid.UUID | None
    valence: float | None
    arousal: float | None
    words: list[str]
    note: str | None
    created_at: datetime


class MomentSummary(BaseModel):
    """A moment in the library list: no patch nor notes, the latest render and judgment."""

    id: uuid.UUID
    title: str | None
    patch_id: uuid.UUID | None
    duration_s: float
    tempo_bpm: float | None
    note_count: int
    module_types: list[str]
    created_at: datetime
    updated_at: datetime
    render: RenderView | None
    annotation: AnnotationView | None
    annotation_count: int

    @classmethod
    def of(
        cls, moment: Moment, render: RenderView | None, annotations: list[Annotation]
    ) -> MomentSummary:
        """The summary of a moment row, with its latest render and annotations."""
        return cls(
            id=moment.id,
            title=moment.title,
            patch_id=moment.patch_id,
            duration_s=moment.duration_s,
            tempo_bpm=moment.tempo_bpm,
            note_count=len(moment.notes),
            module_types=[m["type"] for m in moment.patch["modules"]],
            created_at=moment.created_at,
            updated_at=moment.updated_at,
            render=render,
            annotation=AnnotationView.model_validate(annotations[0]) if annotations else None,
            annotation_count=len(annotations),
        )


class MomentDetail(MomentSummary):
    """A moment with its patch, notes, every render and every judgment."""

    patch: dict[str, Any]
    notes: list[dict[str, Any]]
    renders: list[RenderView]
    annotations: list[AnnotationView]


class MomentPage(BaseModel):
    """A page of moments, newest first; `next_before` continues the list."""

    moments: list[MomentSummary]
    next_before: uuid.UUID | None
