"""Search of the user's moments by CLAP embedding: by a description, or by likeness to a moment.

A moment's sound is the embedding of its latest render that has one of the current model
(app.clap.EMBEDDING_MODEL): vectors of other models live in another space and are left out.
The scan is exact, over the user's own active moments only: a library is a few thousand
renders at most, a few milliseconds (docs/DATABASE_SCHEMA.md#render).
"""

import uuid
from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray
from sqlalchemy import Subquery, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from app.clap import EMBEDDING_MODEL
from app.moments import service
from app.moments.models import Moment
from app.render.models import Render

# What a cosine similarity between a description and a render tends to mean, measured on piezo
# renders and simple signals with English descriptions (docs/features/moments.md#Embedding).
SIMILARITY_SCALE = (
    "cosine similarity of CLAP embeddings, -1 to 1: between a description and a sound, about "
    "0.1 is unrelated, 0.3 and up a good match, 0.5 and up a strong one; between two sounds, "
    "0.9 and up is nearly the same sound. Compare values with each other rather than reading "
    "one alone."
)


class NoEmbedding(Exception):
    """The moment has no embedding of the current model yet."""


@dataclass(frozen=True)
class Match:
    """A moment close to the query, with the render whose sound matched."""

    moment: Moment
    render_id: uuid.UUID
    distance: float

    @property
    def similarity(self) -> float:
        """1 minus the cosine distance: 1 the same direction, 0 unrelated."""
        return 1.0 - self.distance


def _latest_embeddings(user_id: uuid.UUID) -> Subquery:
    return (
        select(Render.moment_id, Render.id.label("render_id"), Render.audio_embedding)
        .join(Moment, Moment.id == Render.moment_id)
        .where(
            Moment.user_id == user_id,
            Moment.deleted_at.is_(None),
            Render.deleted_at.is_(None),
            Render.embedding_model == EMBEDDING_MODEL,
        )
        .ext(distinct_on(Render.moment_id))
        .order_by(Render.moment_id, Render.created_at.desc(), Render.id.desc())
        .subquery()
    )


async def nearest(
    session: AsyncSession,
    user_id: uuid.UUID,
    vector: NDArray[np.float32],
    *,
    limit: int,
    exclude: uuid.UUID | None = None,
) -> list[Match]:
    """The user's active moments closest to a unit vector, closest first."""
    latest = _latest_embeddings(user_id)
    distance = latest.c.audio_embedding.cosine_distance(vector).label("distance")
    query = (
        select(Moment, latest.c.render_id, distance)
        .join(latest, latest.c.moment_id == Moment.id)
        .order_by(distance, Moment.id)
        .limit(limit)
    )
    if exclude is not None:
        query = query.where(Moment.id != exclude)
    rows = (await session.execute(query)).all()
    return [Match(moment=m, render_id=r, distance=float(d)) for m, r, d in rows]


async def moment_embedding(
    session: AsyncSession, user_id: uuid.UUID, moment_id: uuid.UUID
) -> NDArray[np.float32]:
    """The embedding that stands for a moment's sound; MomentNotFound, or NoEmbedding when
    none of its renders has one of the current model."""
    await service.get_moment(session, user_id, moment_id)
    latest = _latest_embeddings(user_id)
    vector: Any = await session.scalar(
        select(latest.c.audio_embedding).where(latest.c.moment_id == moment_id)
    )
    if vector is None:
        raise NoEmbedding
    return np.asarray(vector, dtype=np.float32)
