"""CLAP embeddings of renders: computed on the stored FLAC when a render is made, and filled in
later for renders that have none, or one of another model (embed_missing).

The embedding is of the audio as stored and served, 16-bit FLAC, so a render embedded when it is
made and one embedded later from its FLAC get the same vector. A render never fails for its
embedding: without CLAP it is stored without one, and the reason is logged.
"""

import io
import logging
import uuid
from dataclasses import dataclass
from functools import partial

import numpy as np
import soundfile
from numpy.typing import NDArray
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.clap import EMBEDDING_MODEL
from app.clap.encoder import ClapUnavailable
from app.clap.runtime import get_clap
from app.moments.models import Moment
from app.render.engine import one_at_a_time
from app.render.models import Render, RenderAudio

log = logging.getLogger(__name__)

# Renders embedded per transaction by embed_missing: a few MB of FLAC read at a time.
BATCH = 20


def embed_flac(flac: bytes) -> NDArray[np.float32]:
    """The unit CLAP embedding of a render's FLAC, both channels summed; ClapUnavailable
    without the model. Runs in the calling thread."""
    samples, rate = soundfile.read(io.BytesIO(flac), dtype="float32", always_2d=True)
    return get_clap().embed_audio(samples.mean(axis=1), rate)


async def audio_embedding(flac: bytes) -> NDArray[np.float32] | None:
    """embed_flac in the render worker; None, logged, when CLAP is unavailable or fails."""
    try:
        return await one_at_a_time(partial(embed_flac, flac))
    except ClapUnavailable as error:
        log.warning("render without CLAP embedding: %s", error)
    except Exception:
        # A bug of the embedding must not cost the user a moment they just saved: the render
        # is stored without it, and embed-missing computes it once the bug is fixed.
        log.exception("render without CLAP embedding: the embedding failed")
    return None


@dataclass(frozen=True)
class Backfill:
    """What embed_missing did: renders embedded, renders whose embedding failed."""

    embedded: int
    failed: list[uuid.UUID]


async def embed_missing(sessions: async_sessionmaker[AsyncSession]) -> Backfill:
    """Embeds every active render of an active moment that has no embedding of the current
    model, a batch per transaction; ClapUnavailable before touching anything without CLAP.

    A render whose embedding fails is skipped and listed, the others go on.
    """
    get_clap()
    embedded = 0
    failed: list[uuid.UUID] = []
    while True:
        async with sessions() as session, session.begin():
            rows = (
                await session.execute(
                    select(Render, RenderAudio.content)
                    .join(RenderAudio, RenderAudio.render_id == Render.id)
                    .join(Moment, Moment.id == Render.moment_id)
                    .where(
                        Render.deleted_at.is_(None),
                        Moment.deleted_at.is_(None),
                        or_(
                            Render.embedding_model.is_(None),
                            Render.embedding_model != EMBEDDING_MODEL,
                        ),
                        Render.id.not_in(failed),
                    )
                    .order_by(Render.created_at, Render.id)
                    .limit(BATCH)
                )
            ).all()
            if not rows:
                return Backfill(embedded=embedded, failed=failed)
            for render, flac in rows:
                try:
                    vector = await one_at_a_time(partial(embed_flac, flac))
                except ClapUnavailable:
                    raise
                except Exception:
                    log.exception("render %s: CLAP embedding failed", render.id)
                    failed.append(render.id)
                    continue
                render.audio_embedding = vector
                render.embedding_model = EMBEDDING_MODEL
                embedded += 1
