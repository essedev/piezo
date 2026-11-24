"""The MCP tools on the user's saved moments, with their measures and judgments: list_moments,
get_moment, search_moments by description. All patch:read: only the user saves moments and
judges them, from the page (docs/ARCHITECTURE.md#Decisioni chiave). Renders of patches are in
app/mcp/render_tools.py.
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
from app.mcp.read_tools import as_text
from app.moments import service
from app.moments.models import Annotation, Moment
from app.moments.search import SIMILARITY_SCALE, nearest
from app.oauth import scopes
from app.patch.schema import Patch
from app.render.service import renders_of

MAX_DESCRIPTION = 500
NO_CLAP = "The CLAP model is not available on the server: no comparison with descriptions."
DESCRIPTION_HINT = (
    "In English, as a caption of the sound: timbre, texture, register, motion, mood "
    "(e.g. 'a dark slow pad that swells in', 'short bright plucked notes'). CLAP was trained "
    "on English captions and matches other languages far worse: translate the user's words."
)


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
