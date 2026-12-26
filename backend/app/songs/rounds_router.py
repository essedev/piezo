"""HTTP endpoints of the rounds of drafts for the page, under /api/rounds (cookie session, CSRF
guard): the rounds MCP clients opened, their drafts with what each commits to, and the user's
choice, which judges the render they heard and keeps it (docs/features/drafts.md).
"""

import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import Text, read, say
from app.moments.text import clean_note, clean_words
from app.moments.views import NewAnnotation
from app.songs import drafts, taste
from app.songs.cues import CueSheet, onset_check
from app.songs.models import SavedSong, SongRender, SongRound
from app.songs.novelty import reason_text, threshold_of
from app.songs.router import (
    JUDGMENT_EMPTY,
    SongJudgmentView,
    SongSummary,
    judged_view,
    render_for,
    song_summary,
)
from app.songs.service import SongNotFound, get_song

router = APIRouter(prefix="/api/rounds", tags=["rounds"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]

NOT_FOUND = Text("Round of drafts not found.", "Giro di bozze non trovato.")
NOT_A_DRAFT = Text(
    "This song is not a draft of this round.", "Questo brano non è una bozza di questo giro."
)


class RoundSummary(BaseModel):
    """A round in the page's list."""

    id: uuid.UUID
    title: str
    intent: str
    avoid: list[str]
    has_cues: bool
    chosen_song_id: uuid.UUID | None
    draft_count: int
    discarded_count: int
    created_at: datetime


class DraftView(SongSummary):
    """A draft: a song with what it commits to and its status in the round."""

    commitments: list[str]
    status: str
    discard_reason: str | None
    # 1 minus the likeness to the closest song already made, and that song's title.
    novelty: float | None
    nearest_title: str | None
    # With cues: the worst distance of an accent from an onset of the mix, and the verdict.
    worst_accent_ms: float | None
    accents_within: bool | None


class RoundDetail(RoundSummary):
    """A round with its cues and every draft, in the order they were made."""

    cues: dict[str, Any] | None
    drafts: list[DraftView]
    # Below it a draft is discarded when its render is measured: the user's preference.
    novelty_threshold: float


class Choice(NewAnnotation):
    """The user's choice of a draft: the render they heard and their judgment of it."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    song_id: uuid.UUID
    render_id: uuid.UUID = Field(description="The render of the draft the user listened to.")


def _summary(row: SongRound, made: list[Any]) -> dict[str, Any]:
    return {
        "id": row.id,
        "title": row.title,
        "intent": row.intent,
        "avoid": row.avoid,
        "has_cues": row.cues is not None,
        "chosen_song_id": row.chosen_song_id,
        "draft_count": len(made),
        "discarded_count": sum(1 for s in made if s.draft_status == "discarded"),
        "created_at": row.created_at,
    }


def _accents(sheet: CueSheet | None, renders: list[SongRender]) -> dict[str, Any]:
    """How the accents of the round's cues land on the latest render of a draft."""
    report = renders[0].report if renders else None
    if sheet is None or report is None:
        return {"worst_accent_ms": None, "accents_within": None}
    onsets = report["mix"]["features"]["attack"].get("onset_times_s", [])
    checked = onset_check(sheet, onsets)
    return {
        "worst_accent_ms": checked["worst_accent_ms"],
        "accents_within": checked["accents_within"],
    }


async def _round(session: AsyncSession, user: CurrentUser, round_id: uuid.UUID) -> SongRound:
    try:
        return await drafts.get_round(session, user.id, round_id, for_update=True)
    except drafts.RoundNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_FOUND)) from None


@router.get("")
async def get_rounds(user: CurrentUser, session: SessionDep) -> list[RoundSummary]:
    """The user's rounds, newest first."""
    rows = await drafts.list_rounds(session, user.id)
    made = await drafts.drafts_of(session, [r.id for r in rows])
    return [RoundSummary(**_summary(r, made.get(r.id, []))) for r in rows]


@router.get("/{round_id}")
async def get_one(round_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> RoundDetail:
    """A round with its drafts, each with its latest listenable render and judgments."""
    row = await _round(session, user, round_id)
    songs = (await drafts.drafts_of(session, [row.id])).get(row.id, [])
    ids = [s.id for s in songs]
    renders = await taste.listenable_renders(session, ids)
    judged = await taste.judgments_of(session, ids)
    nearest_ids = [s.nearest_song_id for s in songs if s.nearest_song_id]
    nearest = {
        song.id: song.title
        for song in await session.scalars(select(SavedSong).where(SavedSong.id.in_(nearest_ids)))
    }
    sheet = CueSheet.model_validate(row.cues) if row.cues else None
    return RoundDetail(
        **_summary(row, songs),
        cues=row.cues,
        novelty_threshold=threshold_of(user),
        drafts=[
            DraftView(
                **song_summary(s, renders.get(s.id, []), judged.get(s.id, [])),
                commitments=s.commitments,
                status=s.draft_status or "proposed",
                discard_reason=reason_text(s.discard_reason),
                novelty=s.novelty,
                nearest_title=nearest.get(s.nearest_song_id) if s.nearest_song_id else None,
                **_accents(sheet, renders.get(s.id, [])),
            )
            for s in songs
        ],
    )


@router.post("/{round_id}/choose", status_code=status.HTTP_201_CREATED)
async def choose(
    round_id: uuid.UUID, body: Choice, user: CurrentUser, session: SessionDep
) -> SongJudgmentView:
    """The user's choice of a draft, with their judgment of the render they heard: the render
    is kept and the draft becomes the round's choice. 422 for an empty judgment."""
    row = await _round(session, user, round_id)
    try:
        song = await get_song(session, user.id, body.song_id, for_update=True)
    except SongNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_A_DRAFT)) from None
    render = await render_for(session, song, body.render_id)
    words = clean_words(body.words)
    note = clean_note(body.note)
    if body.valence is None and body.arousal is None and not words and note is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, JUDGMENT_EMPTY)
    try:
        annotation = await drafts.choose(
            session,
            row,
            song,
            render,
            valence=body.valence,
            arousal=body.arousal,
            words=words,
            note=note,
        )
    except drafts.NotADraft:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(NOT_A_DRAFT)) from None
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


@router.delete("/{round_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_one(round_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> None:
    """Deletes a round (soft) with its drafts; the chosen draft stays in the library."""
    row = await _round(session, user, round_id)
    await drafts.delete_round(session, row)
    await session.commit()
