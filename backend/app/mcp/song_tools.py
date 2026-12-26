"""The MCP tools on songs: create and change them (patch:write), read and render them
(patch:read).

A song is the arrangement an agent delivers: tracks, each with its own copy of a patch, gain,
pan, clips of notes on a beat grid and automation curves (app/songs/schema.py). Rendering takes
minutes for long or polyphonic songs, so render_song starts the work and waits a little;
get_song_render follows it until the mix and the tracks are ready as FLAC links. Songs never
touch the live patch.
"""

import uuid
from collections.abc import Collection
from typing import Annotated, Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.audio.service import AUDIO_PATH
from app.clap.encoder import ClapUnavailable
from app.clap.runtime import text_embedding
from app.core.config import get_settings
from app.engine.catalog import get_catalog
from app.library.factory import factory_voices
from app.library.given import given_patch
from app.library.names import InvalidName, checked_name
from app.library.service import InvalidPatch, PatchNotFound, get_patch
from app.mcp.context import McpCall, current_call
from app.mcp.describe import patch_summary
from app.mcp.hearing import FEATURE_GUIDE, digest, hearing
from app.mcp.moment_tools import DESCRIPTION_HINT, MAX_DESCRIPTION, NO_CLAP
from app.mcp.read_tools import as_text
from app.mcp.voice_tools import saved_voice
from app.moments.models import TEMPO_RANGE_BPM
from app.moments.search import SIMILARITY_SCALE
from app.oauth import scopes
from app.patch.schema import Patch
from app.patch.service import find_live_patch
from app.render.curve import InvalidWindow, window_features
from app.render.engine import RENDER_SAMPLE_RATE, one_at_a_time
from app.songs import drafts
from app.songs.cues import CueSheetInput, onset_check
from app.songs.examples import ExampleNotFound, ExampleSong, example_songs, find_example
from app.songs.instrument import (
    MAX_POLYPHONY,
    VOICE,
    NotAnInstrument,
    arrangement_warnings,
    default_polyphony,
    instrument_patch,
    own_modules,
    polyphony_of,
    set_instrument,
    source_of,
    space_of,
    voice_of,
)
from app.songs.models import SavedSong, SongRender
from app.songs.render import (
    MAX_PENDING_PER_USER,
    TooManyRenders,
    mix_samples,
    render_files,
    request_render,
    wait_render,
)
from app.songs.schema import (
    GAIN_DB_RANGE,
    LIMITER_DB_RANGE,
    LOUDNESS_TARGET_RANGE,
    MAX_SONG_S,
    MAX_TRACK_NAME,
    MAX_TRACKS,
    Automation,
    AutomationPoint,
    Clip,
    InvalidSong,
    Meter,
    SceneEvent,
    Song,
    Track,
)
from app.songs.service import (
    MAX_SONGS_PER_USER,
    SongConflict,
    SongLimit,
    SongNotFound,
    change_song,
    create_song,
    delete_song,
    document_of,
    get_song,
    list_songs,
)
from app.songs.taste import Judged, judgments_of, similar_songs

MAX_WAIT_S = 50
DEFAULT_WAIT_S = 20


class TrackInput(BaseModel):
    """A track to add, or the fields of an existing track to change."""

    model_config = ConfigDict(extra="forbid")

    id: Annotated[
        str,
        Field(description="Lowercase ASCII id, unique in the song (kick, bass, pad-2)."),
    ]
    name: Annotated[
        str | None,
        Field(min_length=1, max_length=MAX_TRACK_NAME, description="What the user reads."),
    ] = None
    voice: Annotated[
        str | None,
        Field(
            max_length=80,
            description="What plays: the id of a voice from list_voices "
            '("factory:bass-acid"). The track becomes a keyboard, the voice and a speaker, '
            "already wired. The way to go unless you need a patch of your own.",
        ),
    ] = None
    polyphony: Annotated[
        int | None,
        Field(
            ge=1,
            le=MAX_POLYPHONY,
            description="With a voice: how many notes at once; the voice's own if left out. A "
            "chord needs as many as its notes, more if its release overlaps the next.",
        ),
    ] = None
    knobs: Annotated[
        dict[str, float] | None,
        Field(
            description="With a voice: where its knobs stand, by id ({brightness: 0.7, space: "
            "0.2}); the others stay. To move one over the song use automation, with module "
            f'"{VOICE}" and the knob as param.'
        ),
    ] = None
    space: Annotated[
        float | None,
        Field(
            ge=0,
            le=1,
            description="With a voice: a room around it, from 0 (dry) to 1, for a sound that is "
            "too dry; 0.1 to 0.3 is usual, 0.3 to 0.6 on a kick or a bass, whose low end stays "
            "out of the room. It works on every voice, also beside its own knob of that name. To "
            'move it over the song: automation with module "space", param "master".',
        ),
    ] = None
    patch: Annotated[
        dict[str, Any] | None,
        Field(
            description="Instead of a voice, the track's patch as JSON, as in get_patch: modules "
            "and cables; parameters left out take their default, the layout may be left out. To "
            "add a module to a voice, read the track with get_song and track_id, extend its "
            "patch and send it back here."
        ),
    ] = None
    patch_id: Annotated[
        uuid.UUID | None, Field(description="Copy a saved patch (list_patches) as the patch.")
    ] = None
    from_live: Annotated[
        bool, Field(description="Copy the live patch as it is now as the patch.")
    ] = False
    gain_db: Annotated[
        float | None,
        Field(ge=GAIN_DB_RANGE[0], le=GAIN_DB_RANGE[1], description="Level in the mix, dB."),
    ] = None
    pan: Annotated[
        float | None,
        Field(ge=-1, le=1, description="Balance: -1 left only, 0 untouched, 1 right only."),
    ] = None
    muted: Annotated[bool | None, Field(description="Left out of the mix and stems.")] = None
    clips: Annotated[
        list[Clip] | None,
        Field(
            description="Replaces all the clips: {start_beat, length_beats, notes: [{beat "
            "(from the clip's start), note (MIDI), velocity (0 to 1), length_beats}], "
            "loop_beats}. A beat is a quarter note; a note held past its clip's end is cut. "
            "With loop_beats the notes are a pattern that long, repeated until the clip ends: "
            "a kick on every beat of 24 bars is one note, loop_beats 1, length_beats 96."
        ),
    ] = None
    automation: Annotated[
        list[Automation] | None,
        Field(
            description="Replaces all the curves: {module, param, points: [{beat, value}]}, "
            "points in order; the knob moves in a straight line between points, holds the "
            "first value from the start and the last after the end; two points on one beat "
            "jump."
        ),
    ] = None
    level: Annotated[
        list[AutomationPoint] | None,
        Field(
            description="Replaces the track's level curve: [{beat, value}] in dB on top of "
            "gain_db, from -60 (silence) to 12, in order of beat; it moves in a straight line "
            "between points, holds the first value from the start and the last after the end, "
            "two points on one beat jump. A fade, a track coming in or dropping out. [] takes "
            "it away."
        ),
    ] = None
    scenes: Annotated[
        list[SceneEvent] | None,
        Field(
            description="Replaces all the scene events: {beat, scene (an id in the patch's "
            "scenes), morph_beats}, in order of beat; from the event the scene's knobs glide "
            "to its values over morph_beats, its choices change on the next bar. On a knob a "
            "curve also moves, whichever started last holds it."
        ),
    ] = None


SongId = Annotated[uuid.UUID, Field(description="The id of a song, from list_songs.")]
ExpectedVersion = Annotated[
    int | None,
    Field(
        ge=1,
        description="Refuse instead of changing if the song is no longer at this version.",
    ),
]
Wait = Annotated[
    int,
    Field(
        ge=0,
        le=MAX_WAIT_S,
        description="How many seconds to wait for the render to end before answering.",
    ),
]


async def _track_patch(call: McpCall, given: TrackInput) -> tuple[Patch, uuid.UUID | None] | None:
    """The patch a track input brings, and the saved patch it comes from; None if none."""
    sources = sum(
        [
            given.voice is not None,
            given.patch is not None,
            given.patch_id is not None,
            given.from_live,
        ]
    )
    if sources > 1:
        raise ToolError(f'Track "{given.id}": pass one of voice, patch, patch_id and from_live.')
    if given.voice is not None:
        catalog = get_catalog()
        voice = await saved_voice(call, given.voice, catalog)
        polyphony = given.polyphony or default_polyphony(voice.factory)
        try:
            made = instrument_patch(
                voice.patch, voice.name, voice.id, catalog, polyphony, given.knobs, given.space
            )
        except NotAnInstrument as error:
            raise ToolError(f'Track "{given.id}": {error}.') from None
        return made, None if voice.factory else uuid.UUID(voice.id)
    if given.patch is not None:
        try:
            return given_patch(given.patch, get_catalog()), None
        except InvalidPatch as error:
            raise ToolError(f'Track "{given.id}": {error}.') from None
    async with call.sessions() as session:
        if given.patch_id is not None:
            try:
                row = await get_patch(session, call.access.user_id, given.patch_id)
            except PatchNotFound:
                raise ToolError(f"No saved patch {given.patch_id}: see list_patches.") from None
            return Patch.model_validate(row.graph), row.id
        if given.from_live:
            live = await find_live_patch(session, call.access.user_id)
            if live is None:
                raise ToolError("The user has no live patch to copy.")
            return Patch.model_validate(live.patch), live.document_id
    return None


async def _track(call: McpCall, given: TrackInput, existing: Track | None) -> Track:
    """The track a track input makes, over the existing one with the same id if any."""
    source = await _track_patch(call, given)
    fields: dict[str, Any] = {
        key: value
        for key, value in {
            "name": given.name,
            "gain_db": given.gain_db,
            "pan": given.pan,
            "muted": given.muted,
            "clips": given.clips,
            "automation": given.automation,
            "scenes": given.scenes,
            "level": given.level,
        }.items()
        if value is not None
    }
    if source is not None:
        fields["patch"], fields["source_patch_id"] = source
    turned = given.polyphony is not None or given.knobs or given.space is not None
    if given.voice is None and turned:
        playing = fields.get("patch") or (existing.patch if existing else None)
        if playing is not None:
            try:
                fields["patch"] = set_instrument(
                    playing, get_catalog(), given.polyphony, given.knobs, given.space
                )
            except NotAnInstrument as error:
                raise ToolError(f'Track "{given.id}": {error}.') from None
    if existing is not None:
        return existing.model_copy(update=fields)
    if source is None:
        raise ToolError(
            f'New track "{given.id}" needs something to play: a voice, or a patch, patch_id or '
            "from_live."
        )
    try:
        return Track.model_validate({"id": given.id, "name": given.name or given.id, **fields})
    except ValidationError as error:
        raise ToolError(f'Track "{given.id}": {error}') from None


def _song(song: Song) -> Song:
    """The song validated again as a whole: model_copy skips the validators."""
    try:
        return Song.model_validate(song.model_dump())
    except ValidationError as error:
        raise ToolError(f"Invalid song: {error}") from None


def _head(row: SavedSong, song: Song) -> dict[str, Any]:
    """The song without its tracks, and what its arrangement would lose silently."""
    ranges = {
        v.id: (v.low, v.high)
        for v in factory_voices().values()
        if v.low is not None and v.high is not None
    }
    data: dict[str, Any] = {
        "song_id": str(row.id),
        "title": row.title,
        "version": row.version,
        "tempo_bpm": song.tempo_bpm,
        "meter": f"{song.meter.beats}/{song.meter.unit}",
        "length_beats": song.length_beats,
        "length_s": song.length_s,
        "duration_s": round(song.duration_s(), 3),
        "limiter_db": song.limiter_db,
        "loudness_target": song.loudness_target,
    }
    if row.round_id:
        data["round_id"] = str(row.round_id)
        data["draft_status"] = row.draft_status
        data["commitments"] = row.commitments
    if warnings := arrangement_warnings(song, ranges):
        data["warnings"] = warnings
    return data


def _brief(track: Track) -> dict[str, Any]:
    """A track in one line of a list: what plays it, where it sits, how much it plays."""
    data: dict[str, Any] = {
        "id": track.id,
        "name": track.name,
        "gain_db": track.gain_db,
        "pan": track.pan,
        "muted": track.muted,
    }
    playing = voice_of(track.patch)
    source = source_of(track.patch)
    if playing is not None:
        module, macros = playing
        data["voice"] = source or module.label
        data["knobs"] = {m.id: round(module.params.get(m.id, m.default), 4) for m in macros}
        data["polyphony"] = polyphony_of(track.patch)
        if space := space_of(track.patch):
            data["space"] = round(space, 4)
        if added := own_modules(track.patch):
            data["added_modules"] = added
    else:
        data["modules"] = len(track.patch.modules)
    if track.source_patch_id:
        data["from_saved_patch"] = str(track.source_patch_id)
    data["clips"] = len(track.clips)
    data["notes"] = sum(len(c.played()) for c in track.clips)
    if track.automation:
        data["automation"] = [f"{a.module}.{a.param}" for a in track.automation]
    if track.scenes:
        data["scene_events"] = len(track.scenes)
    if track.level:
        data["level_points"] = len(track.level)
    return data


def _summary(row: SavedSong, song: Song) -> dict[str, Any]:
    return {**_head(row, song), "tracks": [_brief(t) for t in song.tracks]}


async def _change(
    call: McpCall,
    song_id: uuid.UUID,
    edit: Any,
    expected_version: int | None,
    title: str | None = None,
    changed: Collection[str] = (),
) -> str:
    """Reads a song for update, applies `edit` (Song -> Song, may await), saves it. Answers with
    the song's head and, of its tracks, only those named by `changed`: a client that turned a
    fader knows the rest already."""
    async with call.sessions() as session, session.begin():
        try:
            row = await get_song(session, call.access.user_id, song_id, for_update=True)
        except SongNotFound:
            raise ToolError("No song with this id: see list_songs.") from None
        song = _song(await edit(document_of(row)))
        try:
            await change_song(
                session, row, song, get_catalog(), title=title, expected_version=expected_version
            )
        except SongConflict as error:
            raise ToolError(
                f"The song is at version {error.actual}, not {error.expected}: read it again "
                "with get_song."
            ) from None
        except InvalidSong as error:
            raise ToolError(f"Invalid song, nothing changed: {error}.") from None
        data = _head(row, song)
        if changed:
            data["tracks"] = [_brief(t) for t in song.tracks if t.id in changed]
        return as_text(data)


LengthS = Annotated[
    float | None,
    Field(
        ge=0,
        le=MAX_SONG_S,
        description="The exact length in seconds, for a picture: it wins over length_beats and "
        "over the notes, and the render has that many samples.",
    ),
]


async def create_song_tool(
    title: Annotated[str, Field(max_length=480, description="The song's title.")],
    tempo_bpm: Annotated[
        float, Field(ge=TEMPO_RANGE_BPM[0], le=TEMPO_RANGE_BPM[1], description="Quarter notes.")
    ] = 120.0,
    meter: Annotated[Meter | None, Field(description="Default 4/4.")] = None,
    length_beats: Annotated[
        float | None,
        Field(gt=0, description="The length; left out, until the last note ends plus 2 s."),
    ] = None,
    length_s: LengthS = None,
    tracks: Annotated[
        list[TrackInput] | None,
        Field(max_length=MAX_TRACKS, description="The tracks, each with its voice."),
    ] = None,
    limiter_db: Annotated[
        float | None,
        Field(
            ge=LIMITER_DB_RANGE[0],
            le=LIMITER_DB_RANGE[1],
            description="A limiter on the mix holding its peaks under this many dBFS (-1 is "
            "usual); left out, the mix is the sum of the tracks.",
        ),
    ] = None,
    loudness_target: Annotated[
        float | None,
        Field(
            ge=LOUDNESS_TARGET_RANGE[0],
            le=LOUDNESS_TARGET_RANGE[1],
            description="Bring the mix to this loudness in LUFS (-14 to -9 is released music), "
            "then limit it (at limiter_db, or -1 dBFS); left out, the mix stays as the tracks "
            "sum.",
        ),
    ] = None,
    round_id: Annotated[
        uuid.UUID | None,
        Field(description="Make it a draft of this round (start_round)."),
    ] = None,
    commitments: Annotated[
        list[str] | None,
        Field(
            max_length=drafts.MAX_COMMITMENTS,
            description="With round_id: what this draft commits to, one short line each (a "
            "genre, a tempo, a palette, a rule), different from its sister drafts'.",
        ),
    ] = None,
) -> str:
    """Creates a song in the user's library: an arrangement of tracks over a beat grid, at one
    tempo. Each track has a voice (list_voices), or a patch of its own (JSON, a saved patch or
    the live patch), gain, pan, clips of notes and automation curves; the whole song in one call.
    `warnings` in the answer say what would be lost: chords wider than the polyphony, notes
    outside a voice's range.
    Songs never touch the live patch. Render it with render_song; change it with set_tracks,
    remove_track and update_song. Up to 16 tracks and 5 minutes. With round_id and
    commitments it is a draft of a round of proposals (start_round)."""
    call = current_call(scopes.WRITE)
    try:
        name = checked_name(title)
    except InvalidName as error:
        raise ToolError(f"Invalid title: {error}.") from None
    if (round_id is None) != (commitments is None):
        raise ToolError("A draft takes both round_id and commitments; a song neither.")
    lines: list[str] | None = None
    if commitments is not None:
        try:
            lines = drafts.clean_lines(
                commitments,
                most=drafts.MAX_COMMITMENTS,
                longest=drafts.MAX_COMMITMENT,
                what="commitments",
            )
        except drafts.InvalidDraft as error:
            raise ToolError(f"{error}.") from None
        if not lines:
            raise ToolError("Say what the draft commits to: at least one commitment.")
    built: list[Track] = []
    for given in tracks or []:
        if any(t.id == given.id for t in built):
            raise ToolError(f'Two tracks with id "{given.id}".')
        built.append(await _track(call, given, None))
    song = _song(
        Song(
            tempo_bpm=tempo_bpm,
            meter=meter or Meter(beats=4, unit=4),
            length_beats=length_beats,
            length_s=length_s or None,
            tracks=built,
            limiter_db=limiter_db,
            loudness_target=loudness_target,
        )
    )
    async with call.sessions() as session, session.begin():
        try:
            if round_id is not None:
                round_row = await drafts.get_round(
                    session, call.access.user_id, round_id, for_update=True
                )
                await drafts.check_room(session, round_row)
            row = await create_song(
                session,
                call.access.user_id,
                name,
                song,
                get_catalog(),
                round_id=round_id,
                commitments=lines,
            )
        except drafts.RoundNotFound:
            raise ToolError("No round with this id: see list_rounds.") from None
        except drafts.RoundFull:
            raise ToolError(
                f"The round has {drafts.MAX_DRAFTS_PER_ROUND} drafts: open another one."
            ) from None
        except InvalidSong as error:
            raise ToolError(f"Invalid song, nothing saved: {error}.") from None
        except SongLimit:
            raise ToolError(
                f"The user has {MAX_SONGS_PER_USER} songs: ask them to delete some."
            ) from None
    return as_text(_summary(row, song))


async def list_example_songs_tool() -> str:
    """The songs piezo comes with: finished arrangements of factory voices, for a video (an exact
    length, something on every cue) or as a seamless loop. Read one with get_example_song to see
    how a song is written before writing yours, or copy it with copy_example_song and change it."""
    current_call(scopes.READ)
    return as_text(
        {
            "examples": [
                {
                    "example_id": e.id,
                    "title": e.title,
                    "description": e.description["en"],
                    "use": e.use,
                    "tempo_bpm": e.song.tempo_bpm,
                    "duration_s": round(e.song.duration_s(), 3),
                    "voices": [t["voice"] for t in e.arrangement["tracks"]],
                }
                for e in example_songs().values()
            ]
        }
    )


ExampleId = Annotated[str, Field(max_length=80, description="From list_example_songs.")]


def _example(example_id: str) -> ExampleSong:
    try:
        return find_example(example_id)
    except ExampleNotFound:
        raise ToolError(f'No example song "{example_id}": see list_example_songs.') from None


def _example_cues(example: ExampleSong) -> dict[str, Any] | None:
    if not example.cues:
        return None
    return {"length_s": example.song.duration_s(), "cues": list(example.cues)}


async def get_example_song_tool(example_id: ExampleId) -> str:
    """An example song whole: `create_song` holds the arguments that make it, `cues` (when it goes
    with a picture) the ones fit_tempo and render_song take. A model of form, levels and
    automation: learn from it, do not hand its notes over as new music."""
    current_call(scopes.READ)
    example = _example(example_id)
    return as_text(
        {
            "description": example.description["en"],
            "use": example.use,
            "cues": _example_cues(example),
            "create_song": {"title": example.title, **example.arrangement},
        }
    )


async def copy_example_song_tool(
    example_id: ExampleId,
    title: Annotated[
        str | None, Field(max_length=480, description="Left out, the example's own.")
    ] = None,
) -> str:
    """Copies an example song into the user's library, to render it or change it with set_tracks
    and update_song. Good to show at once what piezo sounds like."""
    call = current_call(scopes.WRITE)
    example = _example(example_id)
    try:
        name = checked_name(title or example.title)
    except InvalidName as error:
        raise ToolError(f"Invalid title: {error}.") from None
    async with call.sessions() as session, session.begin():
        try:
            row = await create_song(session, call.access.user_id, name, example.song, get_catalog())
        except SongLimit:
            raise ToolError(
                f"The user has {MAX_SONGS_PER_USER} songs: ask them to delete some."
            ) from None
    return as_text(_summary(row, example.song))


async def update_song_tool(
    song_id: SongId,
    title: Annotated[str | None, Field(max_length=480)] = None,
    tempo_bpm: Annotated[float | None, Field(ge=TEMPO_RANGE_BPM[0], le=TEMPO_RANGE_BPM[1])] = None,
    meter: Meter | None = None,
    length_beats: Annotated[
        float | None,
        Field(
            ge=0,
            description="The length in beats; 0 to last until the last note ends. It takes the "
            "place of an exact length_s.",
        ),
    ] = None,
    length_s: LengthS = None,
    limiter_db: Annotated[
        float | None,
        Field(
            ge=LIMITER_DB_RANGE[0],
            le=LIMITER_DB_RANGE[1],
            description="A limiter on the mix holding its peaks under this many dBFS (-1 is "
            "usual); left out, the mix is the sum of the tracks.",
        ),
    ] = None,
    loudness_target: Annotated[
        float | None,
        Field(
            ge=LOUDNESS_TARGET_RANGE[0],
            le=LOUDNESS_TARGET_RANGE[1],
            description="Bring the mix to this loudness in LUFS (-14 to -9 is released music), "
            "then limit it (at limiter_db, or -1 dBFS); left out, the mix stays as the tracks "
            "sum.",
        ),
    ] = None,
    no_loudness_target: Annotated[
        bool, Field(description="Leave the mix's level as the tracks sum.")
    ] = False,
    no_limiter: Annotated[bool, Field(description="Take the limiter off the mix.")] = False,
    expected_version: ExpectedVersion = None,
) -> str:
    """Changes a song's title, tempo, meter, length, limiter or loudness; what you leave out
    stays; length_s 0 takes the exact length away. Clips and curves are in beats, so a new tempo
    moves everything with it."""
    call = current_call(scopes.WRITE)
    name = None
    if title is not None:
        try:
            name = checked_name(title)
        except InvalidName as error:
            raise ToolError(f"Invalid title: {error}.") from None

    async def edit(song: Song) -> Song:
        fields: dict[str, Any] = {}
        if tempo_bpm is not None:
            fields["tempo_bpm"] = tempo_bpm
        if meter is not None:
            fields["meter"] = meter
        if length_beats is not None:
            fields["length_beats"] = length_beats or None
            fields["length_s"] = None
        if length_s is not None:
            fields["length_s"] = length_s or None
        if limiter_db is not None and no_limiter:
            raise ToolError("Pass limiter_db or no_limiter, not both.")
        if limiter_db is not None:
            fields["limiter_db"] = limiter_db
        if no_limiter:
            fields["limiter_db"] = None
        if loudness_target is not None and no_loudness_target:
            raise ToolError("Pass loudness_target or no_loudness_target, not both.")
        if loudness_target is not None:
            fields["loudness_target"] = loudness_target
        if no_loudness_target:
            fields["loudness_target"] = None
        return song.model_copy(update=fields)

    return await _change(call, song_id, edit, expected_version, title=name)


async def set_tracks_tool(
    song_id: SongId,
    tracks: Annotated[
        list[TrackInput],
        Field(
            min_length=1,
            max_length=MAX_TRACKS,
            description="A new id adds a track (it needs a voice or a patch); an existing id "
            "changes only the fields you pass, so {id, gain_db} turns a fader and {id, knobs} a "
            "knob; a new voice or patch replaces what plays.",
        ),
    ],
    expected_version: ExpectedVersion = None,
) -> str:
    """Adds tracks to a song or changes them, all in one call: voice or patch, knobs, space, name,
    gain, pan, mute, clips or automation. Clips and automation are replaced whole when given. All
    or nothing: with one mistake no track changes."""
    call = current_call(scopes.WRITE)
    ids = [t.id for t in tracks]
    if len(set(ids)) < len(ids):
        raise ToolError("The same track id is there twice: put its changes together.")

    async def edit(song: Song) -> Song:
        by_id = {t.id: t for t in song.tracks}
        for given in tracks:
            by_id[given.id] = await _track(call, given, by_id.get(given.id))
        return song.model_copy(update={"tracks": list(by_id.values())})

    return await _change(call, song_id, edit, expected_version, changed=ids)


async def restore_song_tool(
    song_id: SongId,
    render_id: Annotated[
        uuid.UUID, Field(description="A render of this song: the version it heard comes back.")
    ],
    expected_version: ExpectedVersion = None,
) -> str:
    """Brings a song back to what one of its renders heard, as a new version: the way back when a
    change made it worse. A render lasts a day, or for good once the user has judged it. The title
    stays."""
    call = current_call(scopes.WRITE)
    async with call.sessions() as session:
        row = await session.get(SongRender, render_id)
    if row is None or row.user_id != call.access.user_id or row.song_id != song_id:
        raise ToolError("This song has no such render, or it expired.")
    heard = Song.model_validate(row.document)

    async def edit(_: Song) -> Song:
        return heard

    return await _change(call, song_id, edit, expected_version)


async def remove_track_tool(
    song_id: SongId,
    track_id: Annotated[str, Field(description="The id of one of the song's tracks.")],
    expected_version: ExpectedVersion = None,
) -> str:
    """Removes a track from a song. To silence it and keep it, set_tracks with muted."""
    call = current_call(scopes.WRITE)

    async def edit(song: Song) -> Song:
        if song.track(track_id) is None:
            raise ToolError(f'The song has no track "{track_id}": see get_song.')
        return song.model_copy(update={"tracks": [t for t in song.tracks if t.id != track_id]})

    return await _change(call, song_id, edit, expected_version)


async def delete_song_tool(song_id: SongId) -> str:
    """Deletes a song from the user's library. Only when the user asks: the library is theirs."""
    call = current_call(scopes.WRITE)
    async with call.sessions() as session, session.begin():
        try:
            await delete_song(session, call.access.user_id, song_id)
        except SongNotFound:
            raise ToolError("No song with this id: see list_songs.") from None
    return as_text({"deleted": True, "song_id": str(song_id)})


def _judgment(judged: Judged) -> dict[str, Any]:
    annotation = judged.annotation
    return {
        "valence": annotation.valence,
        "arousal": annotation.arousal,
        "words": annotation.words,
        "note": annotation.note,
        "song_version": judged.song_version,
        "render_id": str(annotation.song_render_id),
        "at": annotation.created_at.isoformat(),
    }


async def list_songs_tool() -> str:
    """The user's songs, last changed first: id, title, version, tempo, length, tracks and the
    user's latest judgment (valence -1 unpleasant to 1 pleasant, arousal -1 calm to 1
    agitated, free words). Those judgments say what the user feels a song conveys and which
    songs they liked: read them before proposing new music."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        rows = await list_songs(session, call.access.user_id)
        judged = await judgments_of(session, [row.id for row in rows])
    songs = []
    for row in rows:
        song = document_of(row)
        mine = judged.get(row.id, [])
        songs.append(
            {
                "song_id": str(row.id),
                "title": row.title,
                "version": row.version,
                "updated_at": row.updated_at.isoformat(),
                "tempo_bpm": song.tempo_bpm,
                "duration_s": round(song.duration_s(), 3),
                "tracks": [t.id for t in song.tracks],
                "judgment": _judgment(mine[0]) if mine else None,
                "judgments": len(mine),
            }
        )
    return as_text({"songs": songs})


async def search_songs_tool(
    description: Annotated[
        str | None,
        Field(
            min_length=1,
            max_length=MAX_DESCRIPTION,
            description="The music to look for. " + DESCRIPTION_HINT,
        ),
    ] = None,
    like_song_id: Annotated[
        uuid.UUID | None,
        Field(description="Instead of a description: the songs that sound like this one."),
    ] = None,
    limit: Annotated[int, Field(ge=1, le=20, description="How many, closest first.")] = 5,
) -> str:
    """Searches the user's songs by what they sound like (the CLAP embedding of the mix of
    each song's latest render): by a description, or by likeness to another song. Closest
    first, with how close and the user's latest judgment. Use like_song_id to see whether a
    new song repeats what was already made: audio against audio is a firmer measure than text
    against audio. Songs never rendered with the model are left out."""
    call = current_call(scopes.READ)
    if (description is None) == (like_song_id is None):
        raise ToolError("Pass either description or like_song_id.")
    async with call.sessions() as session:
        if like_song_id is not None:
            try:
                row = await get_song(session, call.access.user_id, like_song_id)
            except SongNotFound:
                raise ToolError("No song with this id: see list_songs.") from None
            if row.audio_embedding is None:
                raise ToolError("That song has no measured render yet: render_song first.")
            wanted = list(row.audio_embedding)
            exclude = [row.id]
        else:
            assert description is not None
            try:
                wanted = list(await text_embedding(description))
            except ClapUnavailable:
                raise ToolError(f"{NO_CLAP} Browse with list_songs instead.") from None
            exclude = []
        found = await similar_songs(
            session, call.access.user_id, wanted, exclude=exclude, limit=limit
        )
        judged = await judgments_of(session, [f.song.id for f in found])
    songs = []
    for match in found:
        mine = judged.get(match.song.id, [])
        songs.append(
            {
                "song_id": str(match.song.id),
                "title": match.song.title,
                "similarity": match.similarity,
                "measured_version": match.song.embedding_version,
                "judgment": _judgment(mine[0]) if mine else None,
            }
        )
    return as_text({"songs": songs, "scale": SIMILARITY_SCALE})


async def get_song_tool(
    song_id: SongId,
    track_id: Annotated[
        str | None,
        Field(description="One track whole: its clips, curves and patch, to edit them exactly."),
    ] = None,
    include_patches: Annotated[
        bool,
        Field(description="The full document, every clip and patch included; it is very long."),
    ] = False,
) -> str:
    """One song: tempo, meter, length, each track in short (its voice and knobs, level, how much
    it plays), what the arrangement would lose, and every judgment the user gave its renders.
    With track_id, that track whole; read it before you rewrite its clips."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        try:
            row = await get_song(session, call.access.user_id, song_id)
        except SongNotFound:
            raise ToolError("No song with this id: see list_songs.") from None
        judged = (await judgments_of(session, [row.id])).get(row.id, [])
    song = document_of(row)
    if track_id is not None:
        track = song.track(track_id)
        if track is None:
            known = ", ".join(t.id for t in song.tracks) or "none"
            raise ToolError(f'The song has no track "{track_id}": its tracks are {known}.')
        return as_text(
            {
                "song_id": str(row.id),
                "version": row.version,
                "track": track.model_dump(mode="json", exclude_none=True),
                "patch_summary": patch_summary(track.patch, get_catalog()),
            }
        )
    data = _summary(row, song)
    data["judgments"] = [_judgment(j) for j in judged]
    if include_patches:
        data["document"] = song.to_json()
    return as_text(data)


class BeatWindow(BaseModel):
    """A stretch of a song in beats, to measure on its own."""

    model_config = ConfigDict(extra="forbid")

    start_beat: float = Field(ge=0, description="Where the stretch starts, in beats.")
    end_beat: float | None = Field(
        default=None, gt=0, description="Where it ends; the end of the song if left out."
    )


SongWindow = Annotated[
    BeatWindow | None,
    Field(
        description="Once the render is done, measure also this stretch of the mix on its own "
        "(features and hearing), for instance the bars after a drop."
    ),
]


async def _window(call: McpCall, row: SongRender, window: BeatWindow) -> dict[str, Any]:
    """The features of a stretch of a done render's mix."""
    song = Song.model_validate(row.document)
    async with call.sessions() as session:
        samples = await mix_samples(session, row.id)
    if samples is None:
        raise ToolError("The mix of this render expired: render the song again.")
    left, right = samples
    start_s = song.seconds(window.start_beat)
    end_s = len(left) / RENDER_SAMPLE_RATE
    if window.end_beat is not None:
        end_s = min(end_s, song.seconds(window.end_beat))
    try:
        features = await one_at_a_time(
            lambda: window_features(
                left, right, RENDER_SAMPLE_RATE, start_s, end_s, tempo_bpm=song.tempo_bpm
            )
        )
    except InvalidWindow as error:
        raise ToolError(f"{error}.") from None
    return {
        "start_beat": window.start_beat,
        "end_beat": round(end_s * song.tempo_bpm / 60.0, 4),
        "hearing": hearing(features),
        "features": features,
    }


async def _render_state(call: McpCall, row: SongRender, detail: bool) -> dict[str, Any]:
    """Where a render is and, once done, its audio and measures: enough to balance the mix, or
    with `detail` everything that was measured, bar by bar."""
    data: dict[str, Any] = {
        "render_id": str(row.id),
        "song_id": str(row.song_id),
        "song_version": row.song_version,
        "status": row.status,
        "progress": row.progress,
        "stems": row.stems,
        "loop": row.loop,
        "engine_version": row.engine_version,
        "expires_at": None if row.expires_at is None else row.expires_at.isoformat(),
        "kept": row.expires_at is None,
    }
    if row.status == "failed":
        data["error"] = row.error
    if row.status in ("queued", "rendering"):
        data["detail"] = "Still rendering: call get_song_render with this render_id."
    if row.status != "done" or row.report is None:
        return data
    async with call.sessions() as session:
        files = await render_files(session, row.id)
    report = row.report
    mix = report["mix"]
    mix_link = files.get(None)
    data["duration_s"] = report["duration_s"]
    if "frames" in report:
        data["frames"] = report["frames"]
        data["sample_rate"] = report["sample_rate"]
        if mix_link:
            data["wav_url"] = f"{mix_link.url}/wav"
        if row.stems_token and all(t["id"] in files for t in report["tracks"]):
            base = f"{get_settings().public_url}{AUDIO_PATH}"
            data["stems_zip_url"] = f"{base}/{row.stems_token}/stems.zip"
        data["stems"] = "stems_zip_url" in data
    data["mix"] = {
        "audio": mix_link.to_json() if mix_link else None,
        "hearing": hearing(mix["features"]),
        "loudness_lufs": mix.get("loudness_lufs"),
        "bands": mix.get("bands"),
        "balance": mix.get("balance", []),
        "master": mix.get("master"),
    }
    if detail:
        data["mix"] |= {
            "samples_sha256": mix["samples_sha256"],
            "features": mix["features"],
            "curve": mix.get("curve"),
        }
    tracks = []
    for track in report["tracks"]:
        link = files.get(track["id"])
        entry = {
            "id": track["id"],
            "loudness_lufs": track.get("loudness_lufs"),
            "bands": track.get("bands"),
            "measures": digest(track["features"]),
        }
        if link:
            entry["audio"] = link.to_json()
        if detail:
            entry |= {
                "name": track["name"],
                "samples_sha256": track["samples_sha256"],
                "hearing": hearing(track["features"]),
                "levels_dbfs": track.get("levels_dbfs"),
            }
        tracks.append(entry)
    data["tracks"] = tracks
    data["muted"] = report["muted"]
    if detail:
        data["guide"] = FEATURE_GUIDE
    return data


Detail = Annotated[
    bool,
    Field(
        description="Everything measured, with a guide: the mix's full features, its curve bar by "
        "bar, when each sound starts, each track's levels bar by bar. Long; ask for it when the "
        "short answer does not explain what you hear."
    ),
]


Cues = Annotated[
    CueSheetInput | None,
    Field(
        description="A video's cues, as in fit_tempo: once done, cue_check says how far the "
        "nearest sound falls from each and which tracks start there."
    ),
]


async def render_song_tool(
    song_id: SongId,
    stems: Annotated[
        bool,
        Field(description="ZIP of aligned float WAVs with gain, pan and level, before master."),
    ] = False,
    wait_s: Wait = DEFAULT_WAIT_S,
    window: SongWindow = None,
    loop: Annotated[
        bool,
        Field(
            description="A seamless loop: what rings past the end is mixed into the start, the "
            "length stays the same."
        ),
    ] = False,
    cues: Cues = None,
    detail: Detail = False,
) -> str:
    """Renders a song's current version with the engine the browser runs: every unmuted track
    mixed in stereo. mix.audio is FLAC, wav_url is 24-bit WAV at 48 kHz. With stems,
    stems_zip_url contains the pre-master tracks. Links expire after one day. The answer measures
    the mix (loudness, clipping, its share of energy in five bands, `balance` warnings, and in
    `master` how much the loudness target raised it and the limiter held it back) and each track
    (loudness with its gain and pan, before the master; bands): compare the tracks with each other,
    fix the gains, render again. Polyphonic
    patches render at about real time, so a long song takes minutes: this waits up to wait_s
    seconds, then answers with progress. Follow with get_song_render. Reuses matching unexpired
    files."""
    call = current_call(scopes.READ)
    try:
        row, _ = await request_render(
            call.app, call.sessions, call.access.user_id, song_id, stems=stems, loop=loop
        )
    except SongNotFound:
        raise ToolError("No song with this id: see list_songs.") from None
    except TooManyRenders:
        raise ToolError(
            f"{MAX_PENDING_PER_USER} renders of this user are already running: wait for them "
            "with get_song_render."
        ) from None
    return await _follow(call, row.id, wait_s, window, cues, detail)


async def get_song_render_tool(
    render_id: Annotated[uuid.UUID, Field(description="The render_id from render_song.")],
    wait_s: Wait = DEFAULT_WAIT_S,
    window: SongWindow = None,
    cues: Cues = None,
    detail: Detail = False,
) -> str:
    """The state of a song render: its progress while it runs (waiting up to wait_s seconds
    for it to end), FLAC, 24-bit WAV, optional stems ZIP and measures when done, or why it
    failed. Links expire in one day even for kept mixes."""
    call = current_call(scopes.READ)
    return await _follow(call, render_id, wait_s, window, cues, detail)


def onsets_of(measured: dict[str, Any]) -> list[float]:
    """When each sound of a mix or of a track starts, in seconds."""
    onsets: list[float] = measured["features"]["attack"].get("onset_times_s", [])
    return onsets


async def _follow(
    call: McpCall,
    render_id: uuid.UUID,
    wait_s: int,
    window: BeatWindow | None = None,
    cues: CueSheetInput | None = None,
    detail: bool = False,
) -> str:
    await wait_render(call.app, render_id, wait_s)
    async with call.sessions() as session:
        row = await session.get(SongRender, render_id)
    if row is None or row.user_id != call.access.user_id:
        raise ToolError("No render with this id, or it expired: render the song again.")
    data = await _render_state(call, row, detail)
    if window is not None and row.status == "done":
        data["window"] = await _window(call, row, window)
    if cues is not None and row.status == "done" and row.report is not None:
        data["cue_check"] = onset_check(
            cues.sheet(),
            onsets_of(row.report["mix"]),
            tracks={t["id"]: onsets_of(t) for t in row.report["tracks"]},
        )
    return as_text(data)
