"""The MCP tools that let the model hear, in numbers: an offline render of the live patch
(render_patch, with how close it sounds to an intent), and the user's saved moments with their
measures and judgments (list_moments, get_moment, search_moments by description). All
patch:read: a render changes nothing and saves nothing, and only the user saves moments and
judges them, from the page (docs/ARCHITECTURE.md#Decisioni chiave).
"""

import uuid
from typing import Annotated, Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field

from app.clap.encoder import ClapUnavailable
from app.clap.runtime import text_embedding
from app.engine import host
from app.engine.catalog import get_catalog
from app.mcp.context import current_call
from app.mcp.describe import patch_summary
from app.mcp.hearing import FEATURE_GUIDE, digest, hearing
from app.mcp.read_tools import NO_LIVE_PATCH, as_text
from app.moments import service
from app.moments.models import MAX_DURATION_S, TEMPO_RANGE_BPM, Annotation, Moment
from app.moments.search import SIMILARITY_SCALE, nearest
from app.moments.sequence import (
    DEFAULT_TAIL_S,
    InvalidSequence,
    Note,
    Notes,
    moment_duration,
    notes_json,
    notes_sound,
)
from app.oauth import scopes
from app.patch.schema import Patch
from app.patch.service import find_live_patch
from app.render.embedding import audio_embedding
from app.render.engine import RENDER_SAMPLE_RATE, Rendered, RenderFailed, render_in_worker
from app.render.service import renders_of

# Without notes: middle C held one second, then the release; a patch without a keyboard plays
# by itself for a few seconds.
TEST_NOTE = Note(time_s=0.0, note=60, velocity=0.8, duration_s=1.0)
SELF_PLAYING_S = 4.0
MAX_DESCRIPTION = 500
NO_CLAP = "The CLAP model is not available on the server: no comparison with descriptions."
DESCRIPTION_HINT = (
    "In English, as a caption of the sound: timbre, texture, register, motion, mood "
    "(e.g. 'a dark slow pad that swells in', 'short bright plucked notes'). CLAP was trained "
    "on English captions and matches other languages far worse: translate the user's words."
)


async def render_patch_tool(
    notes: Annotated[
        Notes | None,
        Field(
            description="The notes to play on the patch's keyboard: time_s (start, seconds "
            "from 0), note (MIDI, 60 is middle C), velocity (0 to 1), duration_s (how long "
            "held). Leave out for one test note, middle C held for a second; [] for none."
        ),
    ] = None,
    duration_s: Annotated[
        float | None,
        Field(
            gt=0,
            le=MAX_DURATION_S,
            description="How long to render, in seconds. Default: until the last note ends "
            f"plus {DEFAULT_TAIL_S:g} s of release, or {SELF_PLAYING_S:g} s without notes.",
        ),
    ] = None,
    tempo_bpm: Annotated[
        float | None,
        Field(
            ge=TEMPO_RANGE_BPM[0],
            le=TEMPO_RANGE_BPM[1],
            description="The tempo you meant for the notes, reported as is; otherwise the "
            "tempo is measured.",
        ),
    ] = None,
    intent: Annotated[
        str | None,
        Field(
            min_length=1,
            max_length=MAX_DESCRIPTION,
            description="What the result should sound like, to measure how close it is: "
            + DESCRIPTION_HINT,
        ),
    ] = None,
) -> str:
    """Renders the user's live patch offline, with the very engine their browser runs, and
    measures what it sounds like: level (and silence, clipping), brightness, roughness,
    attack, register (pitch), key and mode, tempo. Bit for bit what the page would play for
    these notes, started from a fresh patch at time 0. Nothing is saved and the user hears
    nothing. Use it after your changes, to check they sound as you meant before asking the
    user to listen: a silent result, clipping, a pitch or a mode you did not intend. With
    `intent`, it also says how close the sound is to that description (CLAP, audio and text in
    one space): render, change, render again with the same intent and keep what moves the
    similarity up. Notes reach only keyboard modules (Tastiera); a patch with a clock plays by
    itself."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        live = await find_live_patch(session, call.access.user_id)
    if live is None:
        raise ToolError(f"Nothing to render. {NO_LIVE_PATCH}")
    patch = live.patch
    heard = notes_sound(patch)
    played = ([TEST_NOTE] if heard else []) if notes is None else notes
    if duration_s is None and not played:
        duration_s = SELF_PLAYING_S
    try:
        duration = moment_duration(played, duration_s)
        rendered = await render_in_worker(
            patch, notes_json(played), duration, keyboard_hears=heard, tempo_bpm=tempo_bpm
        )
    except InvalidSequence as error:
        raise ToolError(f"Invalid notes: {error}.") from None
    except RenderFailed:
        raise ToolError("Too many notes at the same instant for the engine: spread them.") from None
    data: dict[str, Any] = {
        "version": live.version,
        "rendered": {
            "duration_s": duration,
            "notes": len(played),
            "sample_rate": RENDER_SAMPLE_RATE,
            "engine_version": rendered.engine_version,
        },
        "hearing": hearing(rendered.features),
        "features": rendered.features,
        "guide": FEATURE_GUIDE,
    }
    if intent is not None:
        data["intent"] = await _closeness(rendered, intent)
    if played and not heard:
        data["notes_ignored"] = (
            "No keyboard module (Tastiera) with a cable out: the notes reached nothing, this "
            "is what the patch does by itself."
        )
    return as_text(data)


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


async def search_moments_tool(
    description: Annotated[
        str,
        Field(
            min_length=1,
            max_length=MAX_DESCRIPTION,
            description="The sound to look for. " + DESCRIPTION_HINT,
        ),
    ],
    limit: Annotated[int, Field(ge=1, le=20, description="How many, closest first.")] = 5,
) -> str:
    """Searches the user's saved moments by what they sound like: the moments whose audio best
    fits a description, closest first, with how close (CLAP similarity of audio and text), the
    key measures of the render and the user's latest judgment. Use it to find examples in the
    user's library before building a sound they describe ("something like that dark pad I
    saved"), and to see how they judged sounds close to an intent. Read one in full with
    get_moment."""
    call = current_call(scopes.READ)
    try:
        wanted = await text_embedding(description)
    except ClapUnavailable:
        raise ToolError(f"{NO_CLAP} Browse with list_moments instead.") from None
    async with call.sessions() as session:
        matches = await nearest(session, call.access.user_id, wanted, limit=limit)
        renders = await renders_of(session, [m.moment.id for m in matches])
        annotations = await service.annotations_of(session, [m.moment.id for m in matches])
    found = []
    for match in matches:
        render = next(r for r in renders[match.moment.id] if r.id == match.render_id)
        judged = annotations.get(match.moment.id, [])
        found.append(
            {
                **_moment_head(match.moment),
                "similarity": round(match.similarity, 3),
                "measures": digest(render.features),
                "judgment": _judgment(judged[0]) if judged else None,
            }
        )
    return as_text({"description": description, "moments": found, "scale": SIMILARITY_SCALE})


async def list_moments_tool(
    limit: Annotated[int, Field(ge=1, le=50, description="How many, newest first.")] = 20,
    before: Annotated[
        uuid.UUID | None, Field(description="Only moments older than this one: next_before.")
    ] = None,
) -> str:
    """The moments the user saved in their library, newest first. A moment is a patch played
    with a sequence of notes, rendered when saved; each comes with the key measures of its
    latest render and the user's latest judgment: valence (-1 unpleasant or sad, 1 pleasant),
    arousal (-1 calm, 1 agitated), free words, a note. Those judgments say what the user feels
    a sound conveys: use them as examples when they ask for a feeling. Page back with
    `before`; read one in full with get_moment."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        try:
            rows = await service.list_moments(
                session, call.access.user_id, limit=limit + 1, before=before
            )
        except service.MomentNotFound:
            raise ToolError("Unknown `before`: pass a moment id from list_moments.") from None
        page = rows[:limit]
        renders = await renders_of(session, [m.id for m in page])
        annotations = await service.annotations_of(session, [m.id for m in page])
    moments = []
    for moment in page:
        latest = renders.get(moment.id, [])
        judged = annotations.get(moment.id, [])
        moments.append(
            {
                **_moment_head(moment),
                "measures": digest(latest[0].features) if latest else None,
                "judgment": _judgment(judged[0]) if judged else None,
                "judgments": len(judged),
            }
        )
    return as_text(
        {"moments": moments, "next_before": str(page[-1].id) if len(rows) > limit else None}
    )


async def get_moment_tool(
    moment_id: Annotated[uuid.UUID, Field(description="The id of a moment from list_moments.")],
) -> str:
    """One of the user's moments in full: its patch as it was played (JSON and a readable
    summary), the notes, every render with all its measures (`current_engine` is false for a
    render by an older engine), and every judgment of the user. To hear how the patch sounds
    now, open or rebuild it and use render_patch: moments never change."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        try:
            moment = await service.get_moment(session, call.access.user_id, moment_id)
        except service.MomentNotFound:
            raise ToolError("No moment with this id: list them with list_moments.") from None
        renders = (await renders_of(session, [moment.id])).get(moment.id, [])
        annotations = (await service.annotations_of(session, [moment.id])).get(moment.id, [])
    current = host.engine_version()
    return as_text(
        {
            **_moment_head(moment),
            "summary": patch_summary(Patch.model_validate(moment.patch), get_catalog()),
            "patch": moment.patch,
            "notes": moment.notes,
            "renders": [
                {
                    "id": str(r.id),
                    "at": r.created_at.isoformat(),
                    "current_engine": r.engine_version == current,
                    "hearing": hearing(r.features),
                    "features": r.features,
                }
                for r in renders
            ],
            "judgments": [_judgment(a) for a in annotations],
            "guide": FEATURE_GUIDE,
        }
    )


def _moment_head(moment: Moment) -> dict[str, Any]:
    return {
        "id": str(moment.id),
        "title": moment.title,
        "saved_at": moment.created_at.isoformat(),
        "duration_s": moment.duration_s,
        "tempo_bpm": moment.tempo_bpm,
        "notes_count": len(moment.notes),
        "from_saved_patch": str(moment.patch_id) if moment.patch_id else None,
        "module_types": [m["type"] for m in moment.patch["modules"]],
    }


def _judgment(annotation: Annotation) -> dict[str, Any]:
    return {
        "valence": annotation.valence,
        "arousal": annotation.arousal,
        "words": annotation.words,
        "note": annotation.note,
        "at": annotation.created_at.isoformat(),
    }
