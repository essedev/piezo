"""GET /api/audio/{token}: an audio file by its temporary link, without a session.

The token is the credential, so an MCP client (or whoever it hands the link to) downloads the
file with a plain GET. A GET passes the Origin check of /api (only unsafe methods need it).
"""

from datetime import UTC, datetime
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audio.models import AudioFile
from app.audio.service import AUDIO_PATH, find_audio, unexpired
from app.core.db import get_session
from app.core.locale import say
from app.songs.exports import MISSING, stems_download, wav_response
from app.songs.models import SongRender

router = APIRouter(prefix=AUDIO_PATH, tags=["audio"])

SessionDep = Annotated[AsyncSession, Depends(get_session)]
# Long enough for any real token (token_urlsafe(32) is 43 characters), short enough to refuse
# junk before a query.
MAX_TOKEN = 128


@router.get("/{token}")
async def get_audio_file(token: str, session: SessionDep) -> Response:
    """The file, as an attachment; 404 when the link is unknown or expired."""
    row = await find_audio(session, token) if len(token) <= MAX_TOKEN else None
    if row is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            say("this link has expired or does not exist", "link scaduto o inesistente"),
        )
    return Response(
        content=row.content,
        media_type=row.media_type,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(row.filename)}",
            "Cache-Control": "private, no-store",
            "ETag": f'"{row.samples_sha256}"',
        },
    )


@router.get("/{token}/wav")
async def get_mix_wav(token: str, session: SessionDep) -> Response:
    """The same mix token authorizes its 24-bit version."""
    if len(token) > MAX_TOKEN:
        raise HTTPException(404, MISSING)
    now = datetime.now(UTC)
    row = (
        await session.execute(
            select(AudioFile.filename, AudioFile.wav).where(
                AudioFile.token == token,
                AudioFile.link_expires_at > now,
                unexpired(AudioFile.expires_at, now),
            )
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(404, MISSING)
    return wav_response(*row)


@router.get("/{token}/stems.zip")
async def get_stems(token: str, session: SessionDep) -> Response:
    """A distinct token: sharing a mix must never grant access to the stems."""
    if len(token) > MAX_TOKEN:
        raise HTTPException(404, MISSING)
    render = await session.scalar(
        select(SongRender).where(
            SongRender.stems_token == token,
            SongRender.status == "done",
            unexpired(SongRender.expires_at, datetime.now(UTC)),
        )
    )
    if render is None:
        raise HTTPException(404, MISSING)
    return await stems_download(session, render, public=True)
