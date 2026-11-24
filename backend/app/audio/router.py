"""GET /api/audio/{token}: an audio file by its temporary link, without a session.

The token is the credential, so an MCP client (or whoever it hands the link to) downloads the
file with a plain GET. A GET passes the Origin check of /api (only unsafe methods need it).
"""

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.audio.service import AUDIO_PATH, find_audio
from app.core.db import get_session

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
        raise HTTPException(status.HTTP_404_NOT_FOUND, "link scaduto o inesistente")
    return Response(
        content=row.content,
        media_type=row.media_type,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(row.filename)}",
            "Cache-Control": "private, no-store",
            "ETag": f'"{row.samples_sha256}"',
        },
    )
