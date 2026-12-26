"""HTTP endpoints of the user's moments under /api/moments (cookie session, CSRF guard).

Saving a moment is the user's gesture: only this API creates moments and annotations, never
an MCP client. A moment is rendered when it is saved, in the same transaction, so every moment
has the audio the user then listens to and labels; POST .../render renders it again only when
the engine changed. Another user's moment and a deleted one answer 404. Problems the user can
fix answer 422 or 409 with a readable `detail`.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import Text, read, say
from app.engine.catalog import Catalog, get_catalog
from app.library.service import InvalidPatch, PatchNotFound, get_patch, parse_graph
from app.moments import service
from app.moments.models import Moment
from app.moments.sequence import InvalidSequence, moment_duration
from app.moments.text import clean_note, clean_title, clean_words
from app.moments.views import (
    AnnotationView,
    MomentDetail,
    MomentPage,
    MomentSummary,
    NewAnnotation,
    NewMoment,
    RenderView,
    Retitle,
)
from app.patch.schema import Patch
from app.patch.service import find_live_patch
from app.render.engine import RenderFailed
from app.render.service import (
    RenderNotFound,
    audio_of,
    audio_sizes,
    ensure_render,
    get_render,
    renders_of,
)

router = APIRouter(prefix="/api/moments")

SessionDep = Annotated[AsyncSession, Depends(get_session)]
CatalogDep = Annotated[Catalog, Depends(get_catalog)]

NOT_FOUND = Text("moment not found", "momento non trovato")
RENDER_NOT_FOUND = Text("render not found", "render non trovato")
ANNOTATION_NOT_FOUND = Text("judgment not found", "giudizio non trovato")
NO_LIVE_PATCH = Text(
    "there is no live patch yet to take the moment from",
    "non c'è ancora una patch dal vivo da cui prendere il momento",
)
LIVE_MOVED = Text(
    "the live patch changed while you were recording: try again",
    "la patch dal vivo è cambiata mentre registravi: riprova",
)
LIBRARY_FULL = Text(
    f"you already have {service.MAX_MOMENTS_PER_USER} moments: delete some",
    f"hai già {service.MAX_MOMENTS_PER_USER} momenti: eliminane qualcuno",
)


def _unprocessable(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, message)


async def _detail(session: AsyncSession, moment: Moment) -> MomentDetail:
    renders = (await renders_of(session, [moment.id])).get(moment.id, [])
    sizes = await audio_sizes(session, [r.id for r in renders])
    views = [RenderView.of(r, sizes.get(r.id)) for r in renders]
    annotations = (await service.annotations_of(session, [moment.id])).get(moment.id, [])
    summary = MomentSummary.of(moment, views[0] if views else None, annotations)
    return MomentDetail(
        **summary.model_dump(),
        patch=moment.patch,
        notes=moment.notes,
        renders=views,
        annotations=[AnnotationView.model_validate(a) for a in annotations],
    )


async def _moment(session: AsyncSession, user: CurrentUser, moment_id: uuid.UUID) -> Moment:
    try:
        return await service.get_moment(session, user.id, moment_id)
    except service.MomentNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None


@router.get("")
async def get_moments(
    user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    before: uuid.UUID | None = None,
) -> MomentPage:
    """The user's moments, newest first, with their latest render and judgment."""
    try:
        rows = await service.list_moments(session, user.id, limit=limit + 1, before=before)
    except service.MomentNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    page = rows[:limit]
    ids = [m.id for m in page]
    renders = await renders_of(session, ids)
    latest = {mid: rs[0] for mid, rs in renders.items() if rs}
    sizes = await audio_sizes(session, [r.id for r in latest.values()])
    annotations = await service.annotations_of(session, ids)
    moments = [
        MomentSummary.of(
            m,
            RenderView.of(latest[m.id], sizes.get(latest[m.id].id)) if m.id in latest else None,
            annotations.get(m.id, []),
        )
        for m in page
    ]
    return MomentPage(moments=moments, next_before=page[-1].id if len(rows) > limit else None)


@router.post("", status_code=status.HTTP_201_CREATED)
async def post_moment(
    body: NewMoment, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> MomentDetail:
    """Saves a moment and renders it; 422 for invalid notes or patch, 409 if the live patch
    moved past `live_version` or the library is full."""
    try:
        duration = moment_duration(body.notes, body.duration_s)
    except InvalidSequence as error:
        raise _unprocessable(str(error)) from None
    title = clean_title(body.title)
    patch_id = body.patch_id
    if body.patch is None:
        live = await find_live_patch(session, user.id)
        if live is None:
            raise HTTPException(status.HTTP_409_CONFLICT, read(NO_LIVE_PATCH))
        if body.live_version is not None and live.version != body.live_version:
            raise HTTPException(status.HTTP_409_CONFLICT, read(LIVE_MOVED))
        patch = Patch.model_validate(live.patch)
        patch_id = live.document_id
    else:
        try:
            patch = parse_graph(body.patch, catalog)
            if patch_id is not None:
                await get_patch(session, user.id, patch_id)
        except InvalidPatch as error:
            raise _unprocessable(str(error)) from None
        except PatchNotFound:
            raise HTTPException(
                status.HTTP_404_NOT_FOUND, say("patch not found", "patch non trovata")
            ) from None
    try:
        moment = await service.create_moment(
            session,
            user.id,
            patch=patch,
            patch_id=patch_id,
            notes=body.notes,
            duration_s=duration,
            tempo_bpm=body.tempo_bpm,
            title=title,
        )
        await ensure_render(session, moment)
    except service.MomentLimit:
        raise HTTPException(status.HTTP_409_CONFLICT, read(LIBRARY_FULL)) from None
    except RenderFailed as error:
        raise _unprocessable(str(error)) from None
    await session.commit()
    return await _detail(session, moment)


@router.get("/{moment_id}")
async def get_one(moment_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> MomentDetail:
    """One moment with its patch, notes, renders and judgments."""
    return await _detail(session, await _moment(session, user, moment_id))


@router.patch("/{moment_id}")
async def retitle(
    moment_id: uuid.UUID, body: Retitle, user: CurrentUser, session: SessionDep
) -> MomentDetail:
    """Gives a moment a new title, or removes it with null."""
    try:
        moment = await service.rename_moment(session, user.id, moment_id, clean_title(body.title))
    except service.MomentNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    await session.commit()
    return await _detail(session, moment)


@router.delete("/{moment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_one(moment_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> None:
    """Deletes a moment (soft), with its renders and judgments."""
    try:
        await service.delete_moment(session, user.id, moment_id)
    except service.MomentNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    await session.commit()


@router.post("/{moment_id}/render")
async def render_one(
    moment_id: uuid.UUID, user: CurrentUser, session: SessionDep, response: Response
) -> RenderView:
    """The moment's render by the current engine: 201 if made now, 200 if it existed."""
    moment = await _moment(session, user, moment_id)
    try:
        render, created = await ensure_render(session, moment)
    except RenderFailed as error:
        raise _unprocessable(str(error)) from None
    await session.commit()
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    sizes = await audio_sizes(session, [render.id])
    return RenderView.of(render, sizes.get(render.id))


@router.get("/{moment_id}/renders/{render_id}/audio")
async def get_audio(
    moment_id: uuid.UUID, render_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    """The audio of a render, as FLAC; it never changes, so the browser may keep it."""
    await _moment(session, user, moment_id)
    try:
        render = await get_render(session, moment_id, render_id)
        audio = await audio_of(session, render)
    except RenderNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(RENDER_NOT_FOUND)) from None
    return Response(
        content=audio.content,
        media_type=audio.media_type,
        headers={
            "Cache-Control": "private, max-age=31536000, immutable",
            "ETag": f'"{render.samples_sha256}"',
        },
    )


@router.post("/{moment_id}/annotations", status_code=status.HTTP_201_CREATED)
async def annotate(
    moment_id: uuid.UUID, body: NewAnnotation, user: CurrentUser, session: SessionDep
) -> AnnotationView:
    """Records the user's judgment of a moment; 422 if it says nothing."""
    moment = await _moment(session, user, moment_id)
    words = clean_words(body.words)
    note = clean_note(body.note)
    if body.valence is None and body.arousal is None and not words and note is None:
        raise _unprocessable(
            say(
                "an empty judgment: give valence, arousal, words or a note",
                "un giudizio vuoto: dai valenza, attivazione, parole o una nota",
            )
        )
    render_id = body.render_id
    try:
        if render_id is not None:
            await get_render(session, moment.id, render_id)
        else:
            latest = (await renders_of(session, [moment.id])).get(moment.id, [])
            render_id = latest[0].id if latest else None
    except RenderNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(RENDER_NOT_FOUND)) from None
    annotation = await service.add_annotation(
        session,
        moment,
        render_id=render_id,
        valence=body.valence,
        arousal=body.arousal,
        words=words,
        note=note,
    )
    await session.commit()
    return AnnotationView.model_validate(annotation)


@router.delete("/{moment_id}/annotations/{annotation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_annotation(
    moment_id: uuid.UUID, annotation_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> None:
    """Deletes a judgment (soft)."""
    try:
        await service.delete_annotation(session, user.id, moment_id, annotation_id)
    except service.MomentNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    except service.AnnotationNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(ANNOTATION_NOT_FOUND)) from None
    await session.commit()
