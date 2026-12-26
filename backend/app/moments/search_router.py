"""Search endpoints of the user's moments under /api/moments (cookie session): by a description
and by likeness to a moment, through CLAP embeddings (app/moments/search.py).

All reads, GET. Included before app/moments/router.py, so /api/moments/search is not taken
for a moment id. Without the CLAP model search by description answers 503; a moment whose
renders have no embedding yet answers 409 to search by likeness.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.clap import EMBEDDING_MODEL
from app.clap.encoder import ClapUnavailable, check_manifest
from app.clap.runtime import text_embedding
from app.core.config import get_settings
from app.core.db import get_session
from app.core.locale import Text, read, say
from app.moments import service
from app.moments.search import SIMILARITY_SCALE, Match, NoEmbedding, moment_embedding, nearest
from app.moments.views import MomentSummary, RenderView
from app.render.models import Render
from app.render.service import audio_sizes

router = APIRouter(prefix="/api/moments")

SessionDep = Annotated[AsyncSession, Depends(get_session)]
LimitQuery = Annotated[int, Query(ge=1, le=100)]

MAX_TEXT = 500
NO_CLAP = Text(
    "search by description is not available: the server lacks the CLAP model",
    "la ricerca per descrizione non è disponibile: manca il modello CLAP sul server",
)
NOT_FOUND = Text("moment not found", "momento non trovato")
NO_EMBEDDING = Text(
    "this moment has no embedding of its sound yet: the server computes it when the CLAP "
    "model is available",
    "questo momento non ha ancora un embedding del suono: il server lo calcola quando il "
    "modello CLAP è disponibile",
)


class SearchHit(BaseModel):
    """A moment and how close its sound is to the query."""

    moment: MomentSummary
    # The render whose embedding matched: the moment's latest with one.
    render_id: uuid.UUID
    # Cosine distance, 0 the same direction, 2 the opposite; similarity is 1 minus it.
    distance: float
    similarity: float


class SearchResults(BaseModel):
    """The closest moments first, with the model that compared them."""

    results: list[SearchHit]
    model: str
    scale: str


class SearchStatus(BaseModel):
    """Whether the server has the CLAP model that search by description needs."""

    by_description: bool


async def _results(session: AsyncSession, matches: list[Match]) -> SearchResults:
    renders = {
        r.id: r
        for r in await session.scalars(
            select(Render).where(Render.id.in_([m.render_id for m in matches]))
        )
    }
    sizes = await audio_sizes(session, list(renders))
    annotations = await service.annotations_of(session, [m.moment.id for m in matches])
    hits = []
    for match in matches:
        render = renders[match.render_id]
        summary = MomentSummary.of(
            match.moment,
            RenderView.of(render, sizes.get(render.id)),
            annotations.get(match.moment.id, []),
        )
        hits.append(
            SearchHit(
                moment=summary,
                render_id=render.id,
                distance=match.distance,
                similarity=match.similarity,
            )
        )
    return SearchResults(results=hits, model=EMBEDDING_MODEL, scale=SIMILARITY_SCALE)


@router.get("/search/status")
async def search_status(user: CurrentUser) -> SearchStatus:
    """Whether the model is installed, from its files alone: loading it takes 700 MB, too much
    to answer a question the page asks at every visit."""
    try:
        check_manifest(get_settings().clap_dir)
    except ClapUnavailable:
        return SearchStatus(by_description=False)
    return SearchStatus(by_description=True)


@router.get("/search")
async def search(
    user: CurrentUser,
    session: SessionDep,
    text: Annotated[str, Query(min_length=1, max_length=MAX_TEXT)],
    limit: LimitQuery = 20,
) -> SearchResults:
    """The user's moments whose sound best fits a description, closest first. CLAP understands
    English: an Italian description matches far worse."""
    if not text.strip():
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            say("an empty description", "una descrizione vuota"),
        )
    try:
        vector = await text_embedding(text.strip())
    except ClapUnavailable:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, read(NO_CLAP)) from None
    return await _results(session, await nearest(session, user.id, vector, limit=limit))


@router.get("/{moment_id}/similar")
async def similar(
    moment_id: uuid.UUID, user: CurrentUser, session: SessionDep, limit: LimitQuery = 20
) -> SearchResults:
    """The user's other moments that sound most like this one, closest first."""
    try:
        vector = await moment_embedding(session, user.id, moment_id)
    except service.MomentNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    except NoEmbedding:
        raise HTTPException(status.HTTP_409_CONFLICT, read(NO_EMBEDDING)) from None
    matches = await nearest(session, user.id, vector, limit=limit, exclude=moment_id)
    return await _results(session, matches)
