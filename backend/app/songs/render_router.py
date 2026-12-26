"""Owner-only song renders for the editor and draft cards. No public tokens in responses."""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.audio.service import unexpired
from app.auth.deps import CurrentUser
from app.core.db import get_sessionmaker
from app.core.locale import say
from app.songs.exports import mix_download, stems_download
from app.songs.models import SongRender
from app.songs.render import (
    MAX_PENDING_PER_USER,
    TooManyRenders,
    failure_text,
    render_files,
    request_render,
)
from app.songs.router import (
    NOT_FOUND,
    RENDER_NOT_FOUND,
    SONG_CONFLICT,
    SessionDep,
    render_for,
    song_for,
)
from app.songs.service import SongConflict, SongNotFound

router = APIRouter(prefix="/api/songs/{song_id}/renders", tags=["songs"])


class RenderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_version: int = Field(ge=1)
    loop: bool = False
    stems: bool = False


class RenderState(BaseModel):
    id: uuid.UUID
    song_version: int
    current_version: int
    status: str
    progress: float
    error: str | None
    loop: bool
    stems: bool
    wav: bool
    frames: int
    expires_at: datetime | None
    stems_expire_at: datetime | None


async def state(session: AsyncSession, row: SongRender, version: int) -> RenderState:
    report = row.report or {}
    stems, expires = row.stems, None
    if row.status == "done":
        files = await render_files(session, row.id, public_links=False)
        if None not in files:
            raise HTTPException(404, RENDER_NOT_FOUND)
        stems = bool(row.stems_token) and all(t["id"] in files for t in report["tracks"])
        if stems:
            expires = min(files[t["id"]].expires_at for t in report["tracks"])
    return RenderState(
        id=row.id,
        song_version=row.song_version,
        current_version=version,
        status=row.status,
        progress=row.progress,
        error=failure_text(row.error),
        loop=row.loop,
        stems=stems,
        wav="frames" in report,
        frames=report.get("frames", round(report.get("duration_s", 0) * 48000)),
        expires_at=row.expires_at,
        stems_expire_at=expires,
    )


@router.post("")
async def start(
    request: Request,
    song_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    sessions: Annotated[async_sessionmaker[AsyncSession], Depends(get_sessionmaker)],
    body: RenderRequest,
) -> RenderState:
    try:
        row, _ = await request_render(
            request.app,
            sessions,
            user.id,
            song_id,
            stems=body.stems,
            loop=body.loop,
            expected_version=body.expected_version,
            public_links=False,
        )
    except SongNotFound:
        raise HTTPException(404, NOT_FOUND) from None
    except SongConflict:
        raise HTTPException(409, SONG_CONFLICT) from None
    except TooManyRenders:
        raise HTTPException(
            429,
            say(
                f"You already have {MAX_PENDING_PER_USER} renders in progress. Try again later.",
                f"Hai già {MAX_PENDING_PER_USER} render in corso. Riprova più tardi.",
            ),
        ) from None
    return await state(session, row, row.song_version)


@router.get("")
async def latest(
    song_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    loop: bool = False,
) -> RenderState | None:
    song = await song_for(session, user, song_id)
    row = await session.scalar(
        select(SongRender)
        .where(
            SongRender.song_id == song.id,
            SongRender.loop == loop,
            unexpired(SongRender.expires_at, datetime.now(UTC)),
        )
        .order_by(SongRender.created_at.desc())
        .limit(1)
    )
    return await state(session, row, song.version) if row else None


@router.get("/{render_id}")
async def follow(
    song_id: uuid.UUID,
    render_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> RenderState:
    song = await song_for(session, user, song_id)
    row = await session.scalar(
        select(SongRender).where(
            SongRender.song_id == song.id,
            SongRender.id == render_id,
            unexpired(SongRender.expires_at, datetime.now(UTC)),
        )
    )
    if row is None:
        raise HTTPException(404, RENDER_NOT_FOUND)
    return await state(session, row, song.version)


@router.get("/{render_id}/download/{format}")
async def download(
    song_id: uuid.UUID,
    render_id: uuid.UUID,
    format: Literal["flac", "wav", "stems.zip"],
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    song = await song_for(session, user, song_id)
    render = await render_for(session, song, render_id)
    if format == "stems.zip":
        return await stems_download(session, render)
    return await mix_download(session, render, wav=format == "wav")
