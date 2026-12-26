"""The user's moments and annotations on Postgres: tables `moment` and `annotation`.

Every query filters on the owner and on deleted_at, so a user never reaches another user's
moments nor their own deleted ones: both look like a missing moment. A moment is created only
by a gesture of the user in the page (app/moments/router.py): the MCP tools read moments and
render patches, they never save one (docs/ARCHITECTURE.md#Key decisions).
"""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.locale import say
from app.moments.models import Annotation, Moment
from app.moments.sequence import Note, notes_json
from app.patch.schema import PATCH_SCHEMA_VERSION, Patch

# Past this the user deletes some, instead of the server dropping old ones on its own. A
# moment with its render is up to a few MB of audio.
MAX_MOMENTS_PER_USER = 2000


class MomentNotFound(Exception):
    """No active moment with this id belongs to the user."""


class AnnotationNotFound(Exception):
    """No active annotation with this id belongs to the moment."""


class MomentLimit(Exception):
    """The user already has MAX_MOMENTS_PER_USER moments."""


def moment_title(moment: Moment) -> str:
    """The title of a moment, or one made from the day it was saved: what a patch opened from
    it is called until it is saved."""
    return moment.title or say(
        f"Moment of {moment.created_at:%Y-%m-%d}", f"Momento del {moment.created_at:%d/%m/%Y}"
    )


def _active(user_id: uuid.UUID) -> list[Any]:
    return [Moment.user_id == user_id, Moment.deleted_at.is_(None)]


async def create_moment(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    patch: Patch,
    patch_id: uuid.UUID | None,
    notes: list[Note],
    duration_s: float,
    tempo_bpm: float | None,
    title: str | None,
) -> Moment:
    """A new moment of the user, flushed; MomentLimit when the library is full.

    The caller has checked the patch against the catalog and that patch_id is the user's.
    """
    count = await session.scalar(select(func.count()).select_from(Moment).where(*_active(user_id)))
    if (count or 0) >= MAX_MOMENTS_PER_USER:
        raise MomentLimit
    # The application's clock, not now(): moments created in one transaction keep their order.
    now = datetime.now(UTC)
    moment = Moment(
        user_id=user_id,
        title=title,
        patch=patch.to_json(),
        schema_version=PATCH_SCHEMA_VERSION,
        patch_id=patch_id,
        notes=notes_json(notes),
        duration_s=duration_s,
        tempo_bpm=tempo_bpm,
        created_at=now,
        updated_at=now,
    )
    session.add(moment)
    await session.flush()
    return moment


async def list_moments(
    session: AsyncSession, user_id: uuid.UUID, *, limit: int, before: uuid.UUID | None = None
) -> list[Moment]:
    """A page of the user's moments, newest first; `before` continues after that moment."""
    query = select(Moment).where(*_active(user_id))
    if before is not None:
        cursor = await get_moment(session, user_id, before)
        query = query.where(
            tuple_(Moment.created_at, Moment.id) < tuple_(cursor.created_at, cursor.id)
        )
    rows = await session.scalars(
        query.order_by(Moment.created_at.desc(), Moment.id.desc()).limit(limit)
    )
    return list(rows)


async def get_moment(session: AsyncSession, user_id: uuid.UUID, moment_id: uuid.UUID) -> Moment:
    """One of the user's moments; MomentNotFound if it is not theirs or is deleted."""
    moment = await session.scalar(select(Moment).where(Moment.id == moment_id, *_active(user_id)))
    if moment is None:
        raise MomentNotFound
    return moment


async def rename_moment(
    session: AsyncSession, user_id: uuid.UUID, moment_id: uuid.UUID, title: str | None
) -> Moment:
    """Gives a moment a new title, or none."""
    moment = await get_moment(session, user_id, moment_id)
    moment.title = title
    moment.updated_at = datetime.now(UTC)
    await session.flush()
    return moment


async def delete_moment(session: AsyncSession, user_id: uuid.UUID, moment_id: uuid.UUID) -> None:
    """Soft-deletes a moment; its renders and annotations go with it, unreachable."""
    moment = await get_moment(session, user_id, moment_id)
    moment.deleted_at = datetime.now(UTC)
    await session.flush()


async def add_annotation(
    session: AsyncSession,
    moment: Moment,
    *,
    render_id: uuid.UUID | None,
    valence: float | None,
    arousal: float | None,
    words: list[str],
    note: str | None,
) -> Annotation:
    """A new judgment of a moment by its owner, flushed."""
    now = datetime.now(UTC)
    annotation = Annotation(
        moment_id=moment.id,
        user_id=moment.user_id,
        render_id=render_id,
        valence=valence,
        arousal=arousal,
        words=words,
        note=note,
        created_at=now,
        updated_at=now,
    )
    session.add(annotation)
    await session.flush()
    return annotation


async def annotations_of(
    session: AsyncSession, moment_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[Annotation]]:
    """The active annotations of some moments, newest first, by moment."""
    rows = await session.scalars(
        select(Annotation)
        .where(Annotation.moment_id.in_(moment_ids), Annotation.deleted_at.is_(None))
        .order_by(Annotation.created_at.desc(), Annotation.id.desc())
    )
    result: dict[uuid.UUID, list[Annotation]] = defaultdict(list)
    for row in rows:
        if row.moment_id is not None:  # always, by the query: a judgment of a moment
            result[row.moment_id].append(row)
    return result


async def delete_annotation(
    session: AsyncSession, user_id: uuid.UUID, moment_id: uuid.UUID, annotation_id: uuid.UUID
) -> None:
    """Soft-deletes an annotation of one of the user's moments."""
    await get_moment(session, user_id, moment_id)
    annotation = await session.scalar(
        select(Annotation).where(
            Annotation.id == annotation_id,
            Annotation.moment_id == moment_id,
            Annotation.deleted_at.is_(None),
        )
    )
    if annotation is None:
        raise AnnotationNotFound
    annotation.deleted_at = datetime.now(UTC)
    await session.flush()
