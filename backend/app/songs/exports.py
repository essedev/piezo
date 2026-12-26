"""Downloads shared by owner-only routes and expiring MCP links."""

import asyncio
import tempfile
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import IO
from urllib.parse import quote
from zipfile import ZipFile

from fastapi import HTTPException, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audio.models import AudioFile
from app.audio.service import unexpired
from app.core.locale import Text, read
from app.songs.models import SongRender

MISSING = Text(
    "This file has expired or is not available. Render again.",
    "File scaduto o non disponibile. Rifai il render.",
)


def attachment(filename: str) -> dict[str, str]:
    return {
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename, safe='')}",
        "Cache-Control": "private, no-store",
    }


def wav_response(filename: str, wav: bytes | None) -> Response:
    if wav is None:
        raise HTTPException(404, read(MISSING))
    return Response(
        content=wav,
        media_type="audio/wav",
        headers=attachment(filename.removesuffix(".flac") + ".wav"),
    )


async def mix_download(session: AsyncSession, render: SongRender, *, wav: bool) -> Response:
    """Read only the format requested, never both large columns."""
    column = AudioFile.wav if wav else AudioFile.content
    row = (
        await session.execute(
            select(AudioFile.filename, column).where(
                AudioFile.song_render_id == render.id,
                AudioFile.track_id.is_(None),
                unexpired(AudioFile.expires_at, datetime.now(UTC)),
            )
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(404, read(MISSING))
    filename, content = row
    if wav:
        return wav_response(filename, content)
    return Response(content, media_type="audio/flac", headers=attachment(filename))


def chunks(file: IO[bytes]) -> Iterator[bytes]:
    with file:
        while data := file.read(256 * 1024):
            yield data


async def stems_download(
    session: AsyncSession, render: SongRender, *, public: bool = False
) -> Response:
    """Build on disk, one track in memory. A missing stem fails before sending any bytes."""
    tracks = (render.report or {}).get("tracks", [])
    if not render.stems_token or not tracks:
        raise HTTPException(404, read(MISSING))
    now = datetime.now(UTC)
    query = select(AudioFile.content).where(
        AudioFile.song_render_id == render.id,
        AudioFile.media_type == "audio/wav",
        unexpired(AudioFile.expires_at, now),
    )
    if public:
        query = query.where(AudioFile.link_expires_at > now)
    file = await asyncio.to_thread(tempfile.TemporaryFile)
    try:
        with ZipFile(file, "w") as archive:
            for index, track in enumerate(tracks, 1):
                content = await session.scalar(query.where(AudioFile.track_id == track["id"]))
                if content is None:
                    raise HTTPException(404, read(MISSING))
                filename = f"{index:02d}-{track['id']}.wav"
                await asyncio.to_thread(archive.writestr, filename, content)
                del content
        headers = attachment(f"{render.song_id}-tracce.zip")
        headers["Content-Length"] = str(file.tell())
        file.seek(0)
        return StreamingResponse(chunks(file), media_type="application/zip", headers=headers)
    except BaseException:
        file.close()
        raise
