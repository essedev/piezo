"""Rounds of drafts (M7, docs/features/drafts.md): songs proposed together for one intent, each
committed to different premises, so they diverge by construction; the user chooses one.

An MCP client opens a round and writes its drafts; the page lists them, plays them and records
the choice with the user's judgment, which keeps the chosen render. A draft is a song like any
other, with its round, commitments and status on its row.
"""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.moments.models import Annotation
from app.songs import taste
from app.songs.models import MAX_REASON, SavedSong, SongRender, SongRound

MAX_ROUNDS_PER_USER = 200
MAX_DRAFTS_PER_ROUND = 8
MAX_COMMITMENTS = 8
MAX_COMMITMENT = 200
MAX_AVOID = 12
MAX_AVOID_ITEM = 200


class RoundNotFound(Exception):
    """No active round with this id belongs to the user."""


class RoundLimit(Exception):
    """The user has MAX_ROUNDS_PER_USER rounds already."""


class RoundFull(Exception):
    """The round has MAX_DRAFTS_PER_ROUND drafts already."""


class NotADraft(Exception):
    """The song is not a draft of this round."""


class InvalidDraft(ValueError):
    """Commitments, a reason or a list to avoid that do not fit; the message is English."""


def clean_lines(lines: Sequence[str], *, most: int, longest: int, what: str) -> list[str]:
    """Short sentences without blanks or repeats, in order; InvalidDraft past the limits."""
    cleaned: list[str] = []
    for line in lines:
        text = " ".join(line.split())
        if not text or text in cleaned:
            continue
        if len(text) > longest:
            raise InvalidDraft(f"each of the {what} takes at most {longest} characters")
        cleaned.append(text)
    if len(cleaned) > most:
        raise InvalidDraft(f"at most {most} {what}")
    return cleaned


def clean_reason(reason: str) -> str:
    """Why a draft is discarded, one line; InvalidDraft when empty or too long."""
    text = " ".join(reason.split())
    if not text:
        raise InvalidDraft("say why the draft is discarded")
    if len(text) > MAX_REASON:
        raise InvalidDraft(f"the reason takes at most {MAX_REASON} characters")
    return text


async def start_round(
    session: AsyncSession,
    user_id: uuid.UUID,
    *,
    title: str,
    intent: str,
    avoid: list[str],
    cues: dict[str, Any] | None,
) -> SongRound:
    """A new round of the user, flushed; RoundLimit when there are too many."""
    count = await session.scalar(
        select(func.count())
        .select_from(SongRound)
        .where(SongRound.user_id == user_id, SongRound.deleted_at.is_(None))
    )
    if (count or 0) >= MAX_ROUNDS_PER_USER:
        raise RoundLimit
    now = datetime.now(UTC)
    row = SongRound(
        user_id=user_id,
        title=title,
        intent=intent,
        avoid=avoid,
        cues=cues,
        created_at=now,
        updated_at=now,
    )
    session.add(row)
    await session.flush()
    return row


async def get_round(
    session: AsyncSession, user_id: uuid.UUID, round_id: uuid.UUID, *, for_update: bool = False
) -> SongRound:
    """One of the user's active rounds; RoundNotFound otherwise."""
    query = select(SongRound).where(
        SongRound.id == round_id, SongRound.user_id == user_id, SongRound.deleted_at.is_(None)
    )
    row = await session.scalar(query.with_for_update() if for_update else query)
    if row is None:
        raise RoundNotFound
    return row


async def list_rounds(session: AsyncSession, user_id: uuid.UUID) -> Sequence[SongRound]:
    """The user's rounds, newest first."""
    rows = await session.scalars(
        select(SongRound)
        .where(SongRound.user_id == user_id, SongRound.deleted_at.is_(None))
        .order_by(SongRound.created_at.desc(), SongRound.id.desc())
    )
    return rows.all()


async def drafts_of(
    session: AsyncSession, round_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, list[SavedSong]]:
    """The active drafts of some rounds, in the order they were made, by round."""
    rows = await session.scalars(
        select(SavedSong)
        .where(SavedSong.round_id.in_(round_ids), SavedSong.deleted_at.is_(None))
        .order_by(SavedSong.created_at, SavedSong.id)
    )
    result: dict[uuid.UUID, list[SavedSong]] = defaultdict(list)
    for row in rows:
        assert row.round_id is not None
        result[row.round_id].append(row)
    return result


async def delete_round(session: AsyncSession, round_row: SongRound) -> int:
    """Soft deletes a round and its drafts, except the chosen one, which stays a song of the
    library; how many drafts went with it."""
    now = datetime.now(UTC)
    round_row.deleted_at = now
    gone = 0
    for song in (await drafts_of(session, [round_row.id])).get(round_row.id, []):
        if song.id != round_row.chosen_song_id:
            song.deleted_at = now
            gone += 1
    await session.flush()
    return gone


async def check_room(session: AsyncSession, round_row: SongRound) -> None:
    """RoundFull when the round cannot take another draft."""
    count = await session.scalar(
        select(func.count())
        .select_from(SavedSong)
        .where(SavedSong.round_id == round_row.id, SavedSong.deleted_at.is_(None))
    )
    if (count or 0) >= MAX_DRAFTS_PER_ROUND:
        raise RoundFull


def discard(song: SavedSong, reason: str) -> None:
    """Marks a draft discarded, with why; NotADraft for a song outside rounds."""
    if song.round_id is None:
        raise NotADraft
    song.draft_status = "discarded"
    song.discard_reason = clean_reason(reason)
    song.updated_at = datetime.now(UTC)


async def choose(
    session: AsyncSession,
    round_row: SongRound,
    song: SavedSong,
    render: SongRender,
    *,
    valence: float | None,
    arousal: float | None,
    words: list[str],
    note: str | None,
) -> Annotation:
    """The user's choice of a draft: their judgment of the render they heard (which keeps it),
    the draft chosen and the round's choice. A draft chosen before goes back to proposed; a
    discarded draft can be chosen, the user has the last word. NotADraft when the song is not
    in this round; KeptLimit (app/songs/taste.py) as for any judgment."""
    if song.round_id != round_row.id:
        raise NotADraft
    annotation = await taste.judge(
        session, song, render, valence=valence, arousal=arousal, words=words, note=note
    )
    now = datetime.now(UTC)
    if round_row.chosen_song_id not in (None, song.id):
        previous = await session.get(SavedSong, round_row.chosen_song_id)
        if previous is not None and previous.draft_status == "chosen":
            previous.draft_status = "proposed"
    song.draft_status = "chosen"
    song.discard_reason = None
    round_row.chosen_song_id = song.id
    round_row.updated_at = now
    await session.flush()
    return annotation
