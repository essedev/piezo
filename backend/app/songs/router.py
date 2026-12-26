"""HTTP endpoints of the user's songs for the page, under /api/songs (cookie session, CSRF guard).

Songs are written by MCP clients (app/mcp/song_tools.py) and by hand in the page, which reads
and saves the whole document (docs/features/songs.md #The page (P5)); the page also lists songs,
plays the mix of their renders and records the user's judgments, which only this API creates.
Judging a render keeps it (app/songs/taste.py). Another user's song and a deleted one answer
404; problems the user can fix answer 409 or 422 with a readable `detail`.
"""

import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import Text, read, say
from app.engine.catalog import Catalog, get_catalog
from app.library.names import InvalidName, checked_name
from app.moments.text import clean_note, clean_words
from app.moments.views import AnnotationView, NewAnnotation
from app.songs import taste
from app.songs.examples import ExampleNotFound, example_songs, find_example
from app.songs.models import SavedSong, SongRender
from app.songs.schema import InvalidSong, Song
from app.songs.service import (
    MAX_SONGS_PER_USER,
    SongConflict,
    SongLimit,
    SongNotFound,
    change_song,
    create_song,
    delete_song,
    get_song,
    list_songs,
)

router = APIRouter(prefix="/api/songs", tags=["songs"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]
CatalogDep = Annotated[Catalog, Depends(get_catalog)]

NOT_FOUND = Text("Song not found.", "Brano non trovato.")
EXAMPLE_NOT_FOUND = Text("Example song not found.", "Brano di esempio non trovato.")
RENDER_NOT_FOUND = Text(
    "Render not found, or expired: ask for the song's render again.",
    "Render non trovato, o scaduto: chiedi di nuovo il render del brano.",
)
RENDER_NOT_DONE = Text(
    "The render is not done yet, or it failed: there is no audio to judge.",
    "Il render non è ancora finito, o è fallito: non c'è audio da giudicare.",
)
JUDGMENT_NOT_FOUND = Text("Judgment not found.", "Giudizio non trovato.")
SONG_LIMIT = Text(
    f"You already have {MAX_SONGS_PER_USER} songs: delete some.",
    f"Hai già {MAX_SONGS_PER_USER} brani: eliminane qualcuno.",
)
SONG_CONFLICT = Text(
    "The song changed in the meantime (an agent or another page): reload it.",
    "Il brano è cambiato nel frattempo (un agente o un'altra pagina): ricaricalo.",
)
JUDGMENT_EMPTY = Text(
    "an empty judgment: give valence, arousal, words or a note",
    "un giudizio vuoto: dai valenza, attivazione, parole o una nota",
)
# The renders of a song the page shows, newest first.
MAX_RENDERS_SHOWN = 10


class SongRenderView(BaseModel):
    """A done render of a song with its mix: what the page plays and the user judges."""

    id: uuid.UUID
    song_version: int
    kept: bool
    expires_at: datetime | None
    duration_s: float
    features: dict[str, Any]
    curve: list[dict[str, Any]] | None
    audio_url: str
    created_at: datetime

    @classmethod
    def of(cls, row: SongRender) -> SongRenderView:
        """The public view of a done render."""
        report = row.report or {}
        mix = report.get("mix", {})
        return cls(
            id=row.id,
            song_version=row.song_version,
            kept=row.expires_at is None,
            expires_at=row.expires_at,
            duration_s=report.get("duration_s", 0.0),
            features=mix.get("features", {}),
            curve=mix.get("curve"),
            audio_url=f"/api/songs/{row.song_id}/renders/{row.id}/audio",
            created_at=row.created_at,
        )


class SongJudgmentView(AnnotationView):
    """A judgment of a song: which render it heard, of which version of the song."""

    song_render_id: uuid.UUID | None
    song_version: int


class SongSummary(BaseModel):
    """A song in the page's list: its shape, its latest listenable render and judgment."""

    id: uuid.UUID
    title: str
    version: int
    tempo_bpm: float
    meter: str
    duration_s: float
    track_count: int
    updated_at: datetime
    render: SongRenderView | None
    judgment: SongJudgmentView | None
    judgment_count: int


class SongDetail(SongSummary):
    """A song with its listenable renders and every judgment."""

    tracks: list[dict[str, Any]]
    renders: list[SongRenderView]
    judgments: list[SongJudgmentView]


class SimilarSong(BaseModel):
    """Another song and how close its sound is, from 1 (the same) down."""

    id: uuid.UUID
    title: str
    similarity: float


class ExampleView(BaseModel):
    """A song piezo comes with, to copy into the library."""

    id: str
    title: str
    description: dict[str, str]
    use: str
    tempo_bpm: float
    duration_s: float
    track_count: int


class NewSong(BaseModel):
    """A song the page starts: a title, and a document if it brings one (empty otherwise)."""

    title: str = Field(max_length=480)
    document: dict[str, Any] | None = None


class SongDocument(BaseModel):
    """A song whole, as the page edits it: the document and the version it was read at."""

    id: uuid.UUID
    title: str
    version: int
    document: dict[str, Any]


class SongEdit(BaseModel):
    """The document the page saves over a song, and the version it edited."""

    document: dict[str, Any]
    expected_version: int = Field(ge=1)
    title: str | None = Field(default=None, max_length=480)


def _document(data: dict[str, Any] | None) -> Song:
    try:
        return Song.model_validate(data or {})
    except ValidationError as error:
        problems = "; ".join(
            f"{'.'.join(str(part) for part in e['loc']) or say('song', 'brano')}: {e['msg']}"
            for e in error.errors()
        )
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, problems) from None


def _title(title: str) -> str:
    try:
        return checked_name(title)
    except InvalidName as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Titolo: {error}.") from None


def judged_view(judged: taste.Judged) -> SongJudgmentView:
    """The public view of a judgment of a song."""
    base = AnnotationView.model_validate(judged.annotation).model_dump()
    return SongJudgmentView(
        **base,
        song_render_id=judged.annotation.song_render_id,
        song_version=judged.song_version,
    )


def song_summary(
    row: SavedSong, renders: list[SongRender], judged: list[taste.Judged]
) -> dict[str, Any]:
    """The fields of SongSummary for a song, its listenable renders and its judgments."""
    song = Song.model_validate(row.document)
    return {
        "id": row.id,
        "title": row.title,
        "version": row.version,
        "tempo_bpm": song.tempo_bpm,
        "meter": f"{song.meter.beats}/{song.meter.unit}",
        "duration_s": round(song.duration_s(), 3),
        "track_count": len(song.tracks),
        "updated_at": row.updated_at,
        "render": SongRenderView.of(renders[0]) if renders else None,
        "judgment": judged_view(judged[0]) if judged else None,
        "judgment_count": len(judged),
    }


async def song_for(session: AsyncSession, user: CurrentUser, song_id: uuid.UUID) -> SavedSong:
    try:
        return await get_song(session, user.id, song_id)
    except SongNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None


async def render_for(session: AsyncSession, song: SavedSong, render_id: uuid.UUID) -> SongRender:
    """A render of the song the user can hear; 404 or 409 as HTTP errors otherwise."""
    try:
        return await taste.heard_render(session, song, render_id)
    except taste.RenderNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(RENDER_NOT_FOUND)) from None
    except taste.RenderNotDone:
        raise HTTPException(status.HTTP_409_CONFLICT, read(RENDER_NOT_DONE)) from None


@router.get("")
async def get_songs(user: CurrentUser, session: SessionDep) -> list[SongSummary]:
    """The user's songs, last changed first."""
    rows = await list_songs(session, user.id)
    ids = [row.id for row in rows]
    renders = await taste.listenable_renders(session, ids)
    judged = await taste.judgments_of(session, ids)
    return [
        SongSummary(**song_summary(row, renders.get(row.id, []), judged.get(row.id, [])))
        for row in rows
    ]


@router.get("/examples")
async def get_examples(user: CurrentUser) -> list[ExampleView]:
    """The songs piezo comes with, in order."""
    return [
        ExampleView(
            id=e.id,
            title=e.title,
            description=e.description,
            use=e.use,
            tempo_bpm=e.song.tempo_bpm,
            duration_s=round(e.song.duration_s(), 3),
            track_count=len(e.song.tracks),
        )
        for e in example_songs().values()
    ]


@router.post("/examples/{example_id}", status_code=status.HTTP_201_CREATED)
async def copy_example(
    example_id: str, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> SongDocument:
    """A copy of an example song in the user's library; 409 when the library is full."""
    try:
        example = find_example(example_id)
        row = await create_song(session, user.id, example.title, example.song, catalog)
    except ExampleNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(EXAMPLE_NOT_FOUND)) from None
    except SongLimit:
        raise HTTPException(status.HTTP_409_CONFLICT, read(SONG_LIMIT)) from None
    await session.commit()
    return SongDocument(id=row.id, title=row.title, version=row.version, document=row.document)


@router.get("/{song_id}")
async def get_one(song_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> SongDetail:
    """A song with its tracks (no patches), its listenable renders and its judgments."""
    row = await song_for(session, user, song_id)
    renders = (await taste.listenable_renders(session, [row.id])).get(row.id, [])
    judged = (await taste.judgments_of(session, [row.id])).get(row.id, [])
    song = Song.model_validate(row.document)
    tracks = [
        {"id": t.id, "name": t.name, "muted": t.muted, "gain_db": t.gain_db, "pan": t.pan}
        for t in song.tracks
    ]
    return SongDetail(
        **song_summary(row, renders, judged),
        tracks=tracks,
        renders=[SongRenderView.of(r) for r in renders[:MAX_RENDERS_SHOWN]],
        judgments=[judged_view(j) for j in judged],
    )


@router.delete("/{song_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_one(song_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> None:
    """Deletes a song (soft), as the MCP tool delete_song does."""
    try:
        await delete_song(session, user.id, song_id)
    except SongNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    await session.commit()


@router.get("/{song_id}/renders/{render_id}/audio")
async def get_audio(
    song_id: uuid.UUID, render_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> Response:
    """The mix of a render, as FLAC; it never changes, so the browser may keep it."""
    row = await song_for(session, user, song_id)
    render = await render_for(session, row, render_id)
    audio = await taste.mix_audio(session, render)
    return Response(
        content=audio.content,
        media_type=audio.media_type,
        headers={
            "Cache-Control": "private, max-age=31536000, immutable",
            "ETag": f'"{audio.samples_sha256}"',
        },
    )


@router.post("/{song_id}/renders/{render_id}/annotations", status_code=status.HTTP_201_CREATED)
async def judge(
    song_id: uuid.UUID,
    render_id: uuid.UUID,
    body: NewAnnotation,
    user: CurrentUser,
    session: SessionDep,
) -> SongJudgmentView:
    """Records the user's judgment of a render of the song and keeps that render; 422 if the
    judgment says nothing, 409 when no more renders can be kept."""
    row = await song_for(session, user, song_id)
    render = await render_for(session, row, render_id)
    words = clean_words(body.words)
    note = clean_note(body.note)
    if body.valence is None and body.arousal is None and not words and note is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, read(JUDGMENT_EMPTY))
    try:
        annotation = await taste.judge(
            session,
            row,
            render,
            valence=body.valence,
            arousal=body.arousal,
            words=words,
            note=note,
        )
    except taste.KeptLimit:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            say(
                f"You already have {taste.MAX_KEPT_PER_USER} kept renders: delete some songs.",
                f"Hai già {taste.MAX_KEPT_PER_USER} render conservati: cancella qualche brano.",
            ),
        ) from None
    await session.commit()
    return judged_view(taste.Judged(annotation, render.song_version))


@router.delete("/{song_id}/annotations/{annotation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def deletejudged_view(
    song_id: uuid.UUID, annotation_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> None:
    """Deletes a judgment (soft); the render it kept stays kept."""
    row = await song_for(session, user, song_id)
    try:
        await taste.delete_judgment(session, row, annotation_id)
    except taste.JudgmentNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(JUDGMENT_NOT_FOUND)) from None
    await session.commit()


@router.get("/{song_id}/similar")
async def similar(
    song_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> list[SimilarSong]:
    """The other songs that sound most like this one, closest first; 409 while the song has
    no embedding (never rendered with the CLAP model)."""
    row = await song_for(session, user, song_id)
    if row.audio_embedding is None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            say(
                "The song has no render measured with CLAP yet.",
                "Il brano non ha ancora un render misurato con CLAP.",
            ),
        )
    found = await taste.similar_songs(
        session, user.id, list(row.audio_embedding), exclude=[row.id], limit=limit
    )
    return [SimilarSong(id=f.song.id, title=f.song.title, similarity=f.similarity) for f in found]


@router.post("", status_code=status.HTTP_201_CREATED)
async def post_song(
    body: NewSong, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> SongDocument:
    """A new song of the user, empty or from a document; 409 when the library is full."""
    title = _title(body.title)
    song = _document(body.document)
    try:
        row = await create_song(session, user.id, title, song, catalog)
    except InvalidSong as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from None
    except SongLimit:
        raise HTTPException(status.HTTP_409_CONFLICT, read(SONG_LIMIT)) from None
    await session.commit()
    return SongDocument(id=row.id, title=row.title, version=row.version, document=row.document)


@router.get("/{song_id}/document")
async def get_document(song_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> SongDocument:
    """A song whole, its patches brought to the current schema."""
    row = await song_for(session, user, song_id)
    document = Song.model_validate(row.document).to_json()
    return SongDocument(id=row.id, title=row.title, version=row.version, document=document)


@router.put("/{song_id}/document")
async def put_document(
    song_id: uuid.UUID,
    body: SongEdit,
    user: CurrentUser,
    session: SessionDep,
    catalog: CatalogDep,
) -> SongDocument:
    """Saves the document over a song, one version on; 409 when it changed since the page read
    it, 422 with every problem when the document is not valid."""
    song = _document(body.document)
    title = None if body.title is None else _title(body.title)
    try:
        row = await get_song(session, user.id, song_id, for_update=True)
    except SongNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None
    try:
        await change_song(
            session, row, song, catalog, title=title, expected_version=body.expected_version
        )
    except SongConflict:
        raise HTTPException(status.HTTP_409_CONFLICT, read(SONG_CONFLICT)) from None
    except InvalidSong as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from None
    await session.commit()
    return SongDocument(id=row.id, title=row.title, version=row.version, document=row.document)
