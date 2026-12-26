"""The song document: tracks of patches played by clips of notes over a beat grid.

A song is JSON with its own schema_version (docs/features/songs.md). Time is in beats (a beat
is a quarter note) at one tempo; each track carries its own copy of a patch, as a moment does,
so a song keeps sounding the same when the saved patch it came from changes. Validation here
is the shape; song_errors checks the rest against the catalog and the limits.
"""

import math
import uuid
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer, model_validator

from app.core.locale import say
from app.engine.catalog import Catalog
from app.moments.models import TEMPO_RANGE_BPM
from app.moments.sequence import MIN_NOTE_S, param_errors
from app.patch.schema import MODULE_ID, Patch, patch_errors

SONG_SCHEMA_VERSION = 1
MAX_TRACKS = 16
MAX_SONG_S = 300.0
MAX_CLIPS = 256
MAX_SONG_NOTES = 20000
MAX_CURVES = 32
MAX_POINTS = 2000
MAX_SCENE_EVENTS = 256
MAX_MORPH_BEATS = 256.0
MAX_TRACK_NAME = 60
GAIN_DB_RANGE = (-60.0, 12.0)
# The ceiling of the mix's limiter, in dBFS.
LIMITER_DB_RANGE = (-12.0, 0.0)
# How loud a song's mix is brought, in LUFS: released music sits around -14 to -9.
LOUDNESS_TARGET_RANGE = (-24.0, -6.0)
# Without an explicit length, a song lasts until its last note ends plus this release.
DEFAULT_TAIL_S = 2.0
METER_UNITS = (1, 2, 4, 8, 16)


class InvalidSong(ValueError):
    """A song that cannot be saved or rendered; the message is for the user."""


class SongModel(BaseModel):
    """Base of the song models: no unknown keys, immutable, finite numbers."""

    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


class Meter(SongModel):
    """The time signature: how many beats of which unit make a bar."""

    beats: Annotated[int, Field(ge=1, le=32, description="Beats per bar, as 3 in 3/4.")]
    unit: Annotated[
        Literal[1, 2, 4, 8, 16], Field(description="The note value of a beat, as 4 in 3/4.")
    ]

    def bar_beats(self) -> float:
        """The length of a bar in quarter notes, the song's beats."""
        return self.beats * 4 / self.unit


class ClipNote(SongModel):
    """A note of a clip, its time from the start of the clip."""

    beat: Annotated[float, Field(ge=0, description="Start, in beats from the clip's start.")]
    note: Annotated[int, Field(ge=0, le=127, description="MIDI note; 60 is middle C.")]
    velocity: Annotated[float, Field(gt=0, le=1, description="How hard, from 0 to 1.")]
    length_beats: Annotated[float, Field(gt=0, description="How long it is held, in beats.")]


class Clip(SongModel):
    """A stretch of a track with its notes; a note held past the clip's end is cut by it.

    With loop_beats the notes are a pattern that long, played again and again until the clip
    ends: each time is a clip of its own, cutting the notes held past it, and the last one is
    cut by the clip's end.
    """

    start_beat: Annotated[float, Field(ge=0, description="Where it starts in the song.")]
    length_beats: Annotated[float, Field(gt=0, description="How long it lasts.")]
    notes: Annotated[list[ClipNote], Field(max_length=MAX_SONG_NOTES)]
    loop_beats: Annotated[
        float | None,
        Field(gt=0, description="Repeat the notes every this many beats until the clip ends."),
    ] = None

    @model_validator(mode="after")
    def _notes_inside(self) -> Clip:
        span = self.loop_beats if self.loop_beats is not None else self.length_beats
        late = [n for n in self.notes if n.beat >= span]
        if late:
            where = (
                say("of the loop", "del giro")
                if self.loop_beats is not None
                else say("of the clip", "della clip")
            )
            raise ValueError(
                say(
                    f"{len(late)} notes start after the end {where} ({span:g} beats)",
                    f"{len(late)} note iniziano dopo la fine {where} ({span:g} battiti)",
                )
            )
        if self.loop_beats is not None and self.loop_beats > self.length_beats:
            raise ValueError(
                say("the loop is longer than the clip", "il giro è più lungo della clip")
            )
        return self

    def played(self) -> list[ClipNote]:
        """Every note the clip plays, from its start, each cut where its time ends: the clip's
        end, or the end of its turn of the loop."""
        span = self.loop_beats if self.loop_beats is not None else self.length_beats
        turns = math.ceil(self.length_beats / span - 1e-9)
        played: list[ClipNote] = []
        for turn in range(turns):
            start = turn * span
            end = min(start + span, self.length_beats)
            for n in self.notes:
                beat = start + n.beat
                if beat >= end:
                    continue
                length = min(n.length_beats, end - beat)
                played.append(n.model_copy(update={"beat": beat, "length_beats": length}))
        return played


class AutomationPoint(SongModel):
    """A value of a knob at a beat; between two points it moves in a straight line."""

    beat: Annotated[float, Field(ge=0)]
    value: float


class Automation(SongModel):
    """A curve that turns one knob of the track's patch over the song.

    The knob takes the first point's value from the start of the song and holds the last
    one after the last point. Two points on the same beat make a jump.
    """

    module: Annotated[str, Field(description="The id of a module of the track's patch.")]
    param: Annotated[str, Field(description="The id of one of its parameters.")]
    points: Annotated[list[AutomationPoint], Field(min_length=1, max_length=MAX_POINTS)]

    @model_validator(mode="after")
    def _in_order(self) -> Automation:
        beats = [p.beat for p in self.points]
        if beats != sorted(beats):
            raise ValueError(
                say(
                    f"the points of {self.module}.{self.param} go in order of beat",
                    f"i punti di {self.module}.{self.param} vanno in ordine di battito",
                )
            )
        return self


class SceneEvent(SongModel):
    """A scene of the track's patch recalled at a beat (docs/features/scenes.md #Songs (S4)): its
    knobs glide to the scene's values over morph_beats, its choices change on the next bar."""

    beat: Annotated[float, Field(ge=0, description="When the recall starts.")]
    scene: Annotated[str, Field(description="The id of a scene of the track's patch.")]
    morph_beats: Annotated[
        float,
        Field(ge=0, le=MAX_MORPH_BEATS, description="How long the knobs glide; 0 jumps."),
    ] = 0.0


class Track(SongModel):
    """A part of the song: a patch, how loud and where it sits, and what it plays."""

    id: Annotated[str, Field(description="Lowercase ASCII id, unique in the song: bass, kick.")]
    name: Annotated[str, Field(min_length=1, max_length=MAX_TRACK_NAME)]
    patch: Patch
    # The saved patch it was copied from, if any: where it comes from, never read to play.
    source_patch_id: uuid.UUID | None = None
    gain_db: Annotated[float, Field(ge=GAIN_DB_RANGE[0], le=GAIN_DB_RANGE[1])] = 0.0
    pan: Annotated[float, Field(ge=-1, le=1)] = 0.0
    muted: bool = False
    clips: Annotated[list[Clip], Field(max_length=MAX_CLIPS)] = []
    automation: Annotated[list[Automation], Field(max_length=MAX_CURVES)] = []
    scenes: Annotated[list[SceneEvent], Field(max_length=MAX_SCENE_EVENTS)] = []
    # The track's level over the song, in dB on top of gain_db: points as a curve's, the
    # first value from the start, the last after the end; the bottom of the range is silence.
    level: Annotated[list[AutomationPoint] | None, Field(min_length=1, max_length=MAX_POINTS)] = (
        None
    )

    @field_serializer("patch")
    def _patch_json(self, patch: Patch) -> dict[str, Any]:
        # The patch as every patch is written, without empty fields: the page reads it as is.
        return patch.to_json()

    @model_validator(mode="after")
    def _scenes_in_order(self) -> Track:
        beats = [e.beat for e in self.scenes]
        if beats != sorted(beats):
            raise ValueError(
                say(
                    "the scene events go in order of beat",
                    "gli eventi scena vanno in ordine di battito",
                )
            )
        level = [p.beat for p in self.level or []]
        if level != sorted(level):
            raise ValueError(
                say(
                    "the points of the level go in order of beat",
                    "i punti del livello vanno in ordine di battito",
                )
            )
        low, high = GAIN_DB_RANGE
        if any(not low <= p.value <= high for p in self.level or []):
            raise ValueError(
                say(
                    f"the level goes from {low:g} to {high:g} dB",
                    f"il livello va da {low:g} a {high:g} dB",
                )
            )
        return self


class Song(SongModel):
    """A whole song document."""

    schema_version: Literal[1] = 1
    tempo_bpm: Annotated[float, Field(ge=TEMPO_RANGE_BPM[0], le=TEMPO_RANGE_BPM[1])] = 120.0
    meter: Meter = Meter(beats=4, unit=4)
    # The song's length in beats; None lasts until the last note ends plus a release tail.
    length_beats: Annotated[float | None, Field(gt=0)] = None
    # Exact running time for picture sync, independent of tempo or a rounded beat count.
    length_s: Annotated[float | None, Field(ge=1 / 48000, le=MAX_SONG_S)] = None
    tracks: Annotated[list[Track], Field(max_length=MAX_TRACKS)] = []
    # The ceiling of a limiter on the mix, in dBFS; None leaves the mix as the tracks sum.
    limiter_db: Annotated[float | None, Field(ge=LIMITER_DB_RANGE[0], le=LIMITER_DB_RANGE[1])] = (
        None
    )
    # The loudness the mix is brought to, in LUFS, before its limiter (on at -1 dBFS if the
    # song sets none); None leaves the mix's level as the tracks sum.
    loudness_target: Annotated[
        float | None, Field(ge=LOUDNESS_TARGET_RANGE[0], le=LOUDNESS_TARGET_RANGE[1])
    ] = None

    def seconds(self, beats: float) -> float:
        """A time in beats as seconds, at the song's tempo."""
        return beats * 60.0 / self.tempo_bpm

    def duration_s(self) -> float:
        """How long the song lasts, in seconds: its length, or the last note's end plus a tail.

        Muted tracks count: muting a track does not shorten the song.
        """
        if self.length_s is not None:
            return self.length_s
        if self.length_beats is not None:
            return self.seconds(self.length_beats)
        ends = [end for track in self.tracks for clip in track.clips for end in _ends(clip)]
        if not ends:
            return 0.0
        return self.seconds(max(ends)) + DEFAULT_TAIL_S

    def to_json(self) -> dict[str, Any]:
        """The song as plain JSON data, as stored in JSONB and sent to clients."""
        return self.model_dump(mode="json", exclude_none=False)

    def track(self, track_id: str) -> Track | None:
        """The track with this id, if any."""
        return next((t for t in self.tracks if t.id == track_id), None)


def _ends(clip: Clip) -> list[float]:
    # Without a loop, the arithmetic of the first songs: their length must not move by a sample.
    if clip.loop_beats is None:
        return [
            clip.start_beat + min(n.beat + n.length_beats, clip.length_beats) for n in clip.notes
        ]
    return [clip.start_beat + n.beat + n.length_beats for n in clip.played()]


def song_errors(song: Song, catalog: Catalog) -> list[str]:
    """Every problem of a song beyond its shape, as sentences for the user; empty when valid."""
    errors: list[str] = []
    seen: set[str] = set()
    for track in song.tracks:
        where = say(f'track "{track.id}"', f'traccia "{track.id}"')
        if not MODULE_ID.fullmatch(track.id):
            errors.append(
                say(
                    f"{where}: invalid id (lowercase ASCII, digits, - and _)",
                    f"{where}: id non valido (minuscole ASCII, cifre, - e _)",
                )
            )
        if track.id in seen:
            errors.append(say(f"{where}: repeated id", f"{where}: id ripetuto"))
        seen.add(track.id)
        errors += [f"{where}: {e}" for e in patch_errors(track.patch, catalog)]
        changes = [
            {"module": a.module, "param": a.param, "value": p.value}
            for a in track.automation
            for p in a.points
        ]
        errors += [f"{where}: {e}" for e in param_errors(track.patch, changes, catalog)]
        known = track.patch.scenes or {}
        missing = sorted({e.scene for e in track.scenes if e.scene not in known})
        if missing:
            errors.append(
                say(
                    f"{where}: the patch has no scenes {', '.join(missing)}",
                    f"{where}: la patch non ha le scene {', '.join(missing)}",
                )
            )
        curves = [(a.module, a.param) for a in track.automation]
        if len(curves) != len(set(curves)):
            errors.append(
                say(
                    f"{where}: two curves on the same parameter",
                    f"{where}: due curve sullo stesso parametro",
                )
            )
        short = [
            n
            for clip in track.clips
            for n in clip.played()
            if song.seconds(n.length_beats) < MIN_NOTE_S
        ]
        if short:
            errors.append(
                say(
                    f"{where}: {len(short)} notes are shorter than {MIN_NOTE_S * 1000:g} ms",
                    f"{where}: {len(short)} note durano meno di {MIN_NOTE_S * 1000:g} ms",
                )
            )
    notes = sum(len(c.played()) for t in song.tracks for c in t.clips)
    if notes > MAX_SONG_NOTES:
        errors.append(
            say(
                f"the song has {notes} notes, at most {MAX_SONG_NOTES}",
                f"il brano ha {notes} note, al più {MAX_SONG_NOTES}",
            )
        )
    if song.duration_s() > MAX_SONG_S:
        errors.append(
            say(
                f"the song lasts {song.duration_s():.1f} s, at most {MAX_SONG_S:g} "
                "(shorten length_beats or the clips)",
                f"il brano dura {song.duration_s():.1f} s, al più {MAX_SONG_S:g} "
                "(accorcia length_beats o le clip)",
            )
        )
    return errors


def checked_song(song: Song, catalog: Catalog) -> Song:
    """The song itself when valid; InvalidSong with every problem otherwise."""
    errors = song_errors(song, catalog)
    if errors:
        raise InvalidSong("; ".join(errors))
    return song
