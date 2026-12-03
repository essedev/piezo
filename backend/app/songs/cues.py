"""The cue sheet of a video (the bridge with Motio, docs/features/drafts.md): where its cuts and
accents fall, in frames at a frame rate. Motio exports it in its own generic format; piezo takes
it as part of a round's intent and checks a render's onsets against it.
"""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAX_CUES = 200


class Cue(BaseModel):
    """A point of the video: its frame, what it is (an accent the music should hit, a cut
    between scenes, or anything else Motio names) and a label."""

    model_config = ConfigDict(extra="forbid")

    frame: Annotated[int, Field(ge=0)]
    kind: Annotated[str, Field(min_length=1, max_length=20)]
    label: Annotated[str, Field(max_length=60)] = ""


class CueSheet(BaseModel):
    """The cues of a composition: frames per second, length in frames, cues in order."""

    model_config = ConfigDict(extra="forbid")

    fps: Annotated[float, Field(gt=0, le=240)]
    frames: Annotated[int, Field(ge=1)]
    cues: Annotated[list[Cue], Field(max_length=MAX_CUES)] = []

    @model_validator(mode="after")
    def _within(self) -> CueSheet:
        for cue in self.cues:
            if cue.frame > self.frames:
                raise ValueError(f"cue at frame {cue.frame} is past the end ({self.frames})")
        return self

    def seconds(self, frame: int) -> float:
        """A frame as seconds from the start."""
        return frame / self.fps

    def duration_s(self) -> float:
        """How long the video lasts."""
        return self.frames / self.fps
