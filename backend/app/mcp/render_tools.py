"""The MCP tools that render a patch offline: render_patch measures it, render_audio also hands
over its audio as a FLAC behind a temporary link.

Both take the live patch, a saved patch or a patch given as JSON: a client can try sounds
without touching what the user has open (no change, no history, nothing in the page). Both are
patch:read: a render changes none of the user's patches, and the file it leaves expires.
"""

import uuid
from typing import Annotated, Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, ConfigDict, Field

from app.audio.service import MAX_FILENAME, AudioLink, AudioQuota, file_name, store_audio
from app.clap.encoder import ClapUnavailable
from app.clap.runtime import text_embedding
from app.engine.catalog import get_catalog
from app.library.given import given_patch
from app.library.service import InvalidPatch, PatchNotFound, get_patch
from app.mcp.context import McpCall, current_call
from app.mcp.hearing import FEATURE_GUIDE, hearing
from app.mcp.moment_tools import DESCRIPTION_HINT, MAX_DESCRIPTION, NO_CLAP
from app.mcp.read_tools import NO_LIVE_PATCH, as_text
from app.moments.models import MAX_DURATION_S, TEMPO_RANGE_BPM
from app.moments.search import SIMILARITY_SCALE
from app.moments.sequence import (
    DEFAULT_TAIL_S,
    InvalidSequence,
    Note,
    Notes,
    ParamChanges,
    moment_duration,
    notes_json,
    notes_sound,
    param_errors,
    params_json,
)
from app.oauth import scopes
from app.patch.schema import Patch
from app.patch.service import find_live_patch
from app.render.curve import InvalidWindow, beat_segments, curve, even_segments, window_features
from app.render.embedding import audio_embedding
from app.render.engine import (
    AUDIO_MEDIA_TYPE,
    Rendered,
    RenderFailed,
    one_at_a_time,
    render_in_worker,
)

# Without notes: middle C held one second, then the release; a patch without a keyboard plays
# by itself for a few seconds.
TEST_NOTE = Note(time_s=0.0, note=60, velocity=0.8, duration_s=1.0)
SELF_PLAYING_S = 4.0

GivenPatch = Annotated[
    dict[str, Any] | None,
    Field(
        description="A patch as JSON to render instead of the live patch, without opening it: "
        "modules [{id, type, params}] and cables [{from: {module, port}, to: {module, port}, "
        "amount}] as in get_patch. Parameters you leave out take their default, and the "
        "layout may be left out."
    ),
]
SavedPatchId = Annotated[
    uuid.UUID | None,
    Field(description="A saved patch to render instead of the live patch (list_patches)."),
]
PlayedNotes = Annotated[
    Notes | None,
    Field(
        description="The notes to play on the patch's keyboard: time_s (start, seconds from "
        "0), note (MIDI, 60 is middle C), velocity (0 to 1), duration_s (how long held). Leave "
        "out for one test note, middle C held for a second; [] for none."
    ),
]
Duration = Annotated[
    float | None,
    Field(
        gt=0,
        le=MAX_DURATION_S,
        description="How long to render, in seconds. Default: until the last note ends plus "
        f"{DEFAULT_TAIL_S:g} s of release, or {SELF_PLAYING_S:g} s without notes.",
    ),
]
Tempo = Annotated[
    float | None,
    Field(
        ge=TEMPO_RANGE_BPM[0],
        le=TEMPO_RANGE_BPM[1],
        description="The tempo you meant for the notes, reported as is; otherwise the tempo is "
        "measured.",
    ),
]
Automation = Annotated[
    ParamChanges | None,
    Field(
        description="Knobs turned while it plays: {time_s, module, param, value}, each change "
        "a step (the engine smooths it over a few ms). For a sweep, send a change every 10 to "
        "20 ms."
    ),
]


class Window(BaseModel):
    """A stretch of the render to measure on its own, in seconds from the start."""

    model_config = ConfigDict(extra="forbid")

    start_s: float = Field(ge=0, description="Where the window starts.")
    end_s: float | None = Field(
        default=None, gt=0, description="Where it ends; the end of the render if left out."
    )


MeasuredWindow = Annotated[
    Window | None,
    Field(
        description="Measure also this stretch on its own (features and hearing of the window "
        "only), for instance the drop of a piece or the bars after a cut."
    ),
]
CurveSeconds = Annotated[
    float | None,
    Field(
        ge=0.05,
        le=60,
        description="Cut the render (or the window) into segments this many seconds long and "
        "measure each: level, peak, brightness, onsets. Where a structure gives way shows here.",
    ),
]
CurveBeats = Annotated[
    float | None,
    Field(
        gt=0,
        le=64,
        description="As curve_every_s, in beats of tempo_bpm (needed), labelled with beat and "
        "bar: 4 is one point per bar of 4/4.",
    ),
]


async def _patch_of(
    call: McpCall, patch: dict[str, Any] | None, patch_id: uuid.UUID | None
) -> tuple[Patch, dict[str, Any]]:
    """The patch to render and where it comes from."""
    if patch is not None and patch_id is not None:
        raise ToolError("Pass either patch or patch_id, not both.")
    catalog = get_catalog()
    if patch is not None:
        try:
            return given_patch(patch, catalog), {"source": "given", "version": None}
        except InvalidPatch as error:
            raise ToolError(f"{error}. Check types and ports with get_catalog.") from None
    async with call.sessions() as session:
        if patch_id is not None:
            try:
                row = await get_patch(session, call.access.user_id, patch_id)
            except PatchNotFound:
                raise ToolError(f"No saved patch {patch_id}: see list_patches.") from None
            source = {"source": "saved", "patch_id": str(row.id), "name": row.name}
            return Patch.model_validate(row.graph), {**source, "version": None}
        live = await find_live_patch(session, call.access.user_id)
    if live is None:
        raise ToolError(f"Nothing to render. {NO_LIVE_PATCH}")
    return Patch.model_validate(live.patch), {"source": "live", "version": live.version}


async def _render(
    patch: Patch,
    notes: list[Note] | None,
    duration_s: float | None,
    tempo_bpm: float | None,
    automation: ParamChanges | None,
) -> tuple[Rendered, dict[str, Any], bool]:
    """The render, what was rendered, and whether the notes reached a keyboard."""
    data = patch.to_json()
    heard = notes_sound(data)
    played = ([TEST_NOTE] if heard else []) if notes is None else notes
    changes = params_json(automation or [])
    errors = param_errors(patch, changes, get_catalog())
    if errors:
        raise ToolError(f"Invalid automation: {'; '.join(errors)}.")
    if duration_s is None and not played:
        duration_s = SELF_PLAYING_S
    try:
        duration = moment_duration(played, duration_s)
        rendered = await render_in_worker(
            data,
            notes_json(played),
            duration,
            keyboard_hears=heard,
            tempo_bpm=tempo_bpm,
            params=changes,
        )
    except InvalidSequence as error:
        raise ToolError(f"Invalid notes: {error}.") from None
    except RenderFailed:
        raise ToolError(
            "Too many events at the same instant for the engine: spread them."
        ) from None
    summary = {
        "duration_s": duration,
        "notes": len(played),
        "automation": len(changes),
        "sample_rate": rendered.sample_rate,
        "engine_version": rendered.engine_version,
        "samples_sha256": rendered.samples_sha256,
    }
    return rendered, summary, bool(played) and not heard


NOTES_IGNORED = (
    "No keyboard module (Keyboard) with a cable out: the notes reached nothing, this is what "
    "the patch does by itself."
)


async def render_patch_tool(
    notes: PlayedNotes = None,
    duration_s: Duration = None,
    tempo_bpm: Tempo = None,
    intent: Annotated[
        str | None,
        Field(
            min_length=1,
            max_length=MAX_DESCRIPTION,
            description="What the result should sound like, to measure how close it is: "
            + DESCRIPTION_HINT,
        ),
    ] = None,
    patch: GivenPatch = None,
    patch_id: SavedPatchId = None,
    automation: Automation = None,
    window: MeasuredWindow = None,
    curve_every_s: CurveSeconds = None,
    curve_every_beats: CurveBeats = None,
) -> str:
    """Renders a patch offline, with the very engine the user's browser runs, and measures
    what it sounds like: level (and silence, clipping), brightness, roughness, attack, register
    (pitch), key and mode, tempo. By default the user's live patch; with `patch` (JSON) or
    `patch_id` (a saved patch) any other, without opening it: the live patch, its history and
    the page stay as they are, so try variations this way. Bit for bit what the page would play
    for these notes, started from a fresh patch at time 0. Nothing is saved and the user hears
    nothing. Use it after your changes, to check they sound as you meant before asking the user
    to listen: a silent result, clipping, a pitch or a mode you did not intend. With `intent`,
    it also says how close the sound is to that description (CLAP, audio and text in one
    space): render, change, render again with the same intent and keep what moves the
    similarity up. Notes reach only keyboard modules (Keyboard); a patch with a clock plays by
    itself. Over time: attack.onset_times_s says when each sound starts; `window` measures a
    stretch on its own, and `curve_every_s` or `curve_every_beats` give a point per segment.
    To hand over the audio itself, use render_audio."""
    call = current_call(scopes.READ)
    if curve_every_s is not None and curve_every_beats is not None:
        raise ToolError("Pass either curve_every_s or curve_every_beats, not both.")
    if curve_every_beats is not None and tempo_bpm is None:
        raise ToolError("curve_every_beats needs tempo_bpm, the tempo the beats count at.")
    played, source = await _patch_of(call, patch, patch_id)
    rendered, summary, ignored = await _render(played, notes, duration_s, tempo_bpm, automation)
    data: dict[str, Any] = {
        **source,
        "rendered": summary,
        "hearing": hearing(rendered.features),
        "features": rendered.features,
        "guide": FEATURE_GUIDE,
    }
    data |= await _over_time(rendered, window, curve_every_s, curve_every_beats, tempo_bpm)
    if intent is not None:
        data["intent"] = await _closeness(rendered, intent)
    if ignored:
        data["notes_ignored"] = NOTES_IGNORED
    return as_text(data)


async def render_audio_tool(
    notes: PlayedNotes = None,
    duration_s: Duration = None,
    tempo_bpm: Tempo = None,
    patch: GivenPatch = None,
    patch_id: SavedPatchId = None,
    automation: Automation = None,
    name: Annotated[
        str | None,
        Field(
            min_length=1,
            max_length=MAX_FILENAME,
            description="The name of the downloaded file, without extension.",
        ),
    ] = None,
) -> str:
    """Renders a patch as render_patch does and hands over the audio: a link to a 16-bit
    stereo 48 kHz FLAC, downloadable without login (a plain GET) for a day, with the hash of
    its samples and of the engine that made them, and the short measures. Use it to deliver a
    sound or a part to the user or to another tool. For several parts played together (an
    arrangement with tracks, gain and pan), make a song (create_song) and render_song
    instead."""
    call = current_call(scopes.READ)
    played, source = await _patch_of(call, patch, patch_id)
    rendered, summary, ignored = await _render(played, notes, duration_s, tempo_bpm, automation)
    filename = file_name(name or source.get("name") or "piezo")
    async with call.sessions() as session, session.begin():
        try:
            row = await store_audio(
                session,
                call.access.user_id,
                filename=filename,
                media_type=AUDIO_MEDIA_TYPE,
                content=rendered.flac(),
                sample_rate=rendered.sample_rate,
                frames=rendered.frames,
                samples_sha256=rendered.samples_sha256,
                engine_version=rendered.engine_version,
            )
        except AudioQuota:
            raise ToolError(
                "Too much audio waiting to be downloaded for this user: links expire after "
                "a day; try again later."
            ) from None
        link = AudioLink.of(row)
    data: dict[str, Any] = {
        **source,
        "rendered": summary,
        "audio": link.to_json(),
        "hearing": hearing(rendered.features),
    }
    if ignored:
        data["notes_ignored"] = NOTES_IGNORED
    return as_text(data)


async def _over_time(
    rendered: Rendered,
    window: Window | None,
    every_s: float | None,
    every_beats: float | None,
    tempo_bpm: float | None,
) -> dict[str, Any]:
    """The window and the curve a render_patch call asked for, measured on the render."""
    total_s = rendered.frames / rendered.sample_rate
    start_s = window.start_s if window else 0.0
    end_s = min(total_s, window.end_s) if window and window.end_s is not None else total_s

    def measure_over_time() -> dict[str, Any]:
        out: dict[str, Any] = {}
        if window is not None:
            features = window_features(
                rendered.left,
                rendered.right,
                rendered.sample_rate,
                start_s,
                end_s,
                tempo_bpm=tempo_bpm,
            )
            out["window"] = {
                "start_s": start_s,
                "end_s": round(end_s, 3),
                "hearing": hearing(features),
                "features": features,
            }
        if every_s is not None or every_beats is not None:
            if every_beats is not None and tempo_bpm is not None:
                beat_s = 60.0 / tempo_bpm
                segments = beat_segments(
                    start_s / beat_s, end_s / beat_s, every_beats, tempo_bpm, 4
                )
            else:
                assert every_s is not None
                segments = even_segments(start_s, end_s, every_s)
            out["curve"] = curve(rendered.left, rendered.right, rendered.sample_rate, segments)
        return out

    try:
        return await one_at_a_time(measure_over_time)
    except InvalidWindow as error:
        raise ToolError(f"{error}.") from None


async def _closeness(rendered: Rendered, intent: str) -> dict[str, Any]:
    try:
        wanted = await text_embedding(intent)
    except ClapUnavailable:
        return {"text": intent, "error": NO_CLAP}
    heard = await audio_embedding(rendered.flac())
    if heard is None:
        return {"text": intent, "error": NO_CLAP}
    return {
        "text": intent,
        "similarity": round(float(wanted @ heard), 3),
        "scale": SIMILARITY_SCALE,
    }
