"""The MCP tools of rounds of drafts (M7, docs/features/drafts.md): open a round for an intent,
read rounds and their drafts with their status, renders and the user's judgments, discard a
draft with the reason. Drafts are written with create_song (round_id, commitments); the choice
is the user's, in the page.
"""

import uuid
from typing import Annotated, Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field

from app.library.names import InvalidName, checked_name
from app.mcp.context import current_call
from app.mcp.hearing import digest
from app.mcp.read_tools import as_text
from app.oauth import scopes
from app.songs import drafts, taste
from app.songs.cues import HITS, CueSheet, CueSheetInput, fit_tempo, onset_check
from app.songs.models import MAX_INTENT, SavedSong, SongRound
from app.songs.novelty import DEFAULT_THRESHOLD, reason_text, threshold_of
from app.songs.service import SongNotFound, document_of, get_song
from app.users.models import User

RoundId = Annotated[uuid.UUID, Field(description="The round, from start_round or list_rounds.")]


def _round_head(row: SongRound) -> dict[str, Any]:
    return {
        "round_id": str(row.id),
        "title": row.title,
        "intent": row.intent,
        "avoid": row.avoid,
        "cues": row.cues,
        "chosen_song_id": str(row.chosen_song_id) if row.chosen_song_id else None,
        "created_at": row.created_at.isoformat(),
    }


def _draft(
    song: SavedSong, renders: list[Any], judged: list[taste.Judged], sheet: CueSheet | None
) -> dict[str, Any]:
    document = document_of(song)
    render = renders[0] if renders else None
    mix = (render.report or {}).get("mix", {}) if render else {}
    onsets = mix.get("features", {}).get("attack", {}).get("onset_times_s")
    return {
        "song_id": str(song.id),
        "title": song.title,
        "version": song.version,
        "status": song.draft_status,
        "discard_reason": reason_text(song.discard_reason),
        "commitments": song.commitments,
        "novelty": song.novelty,
        "nearest_song_id": str(song.nearest_song_id) if song.nearest_song_id else None,
        "tempo_bpm": document.tempo_bpm,
        "duration_s": round(document.duration_s(), 3),
        "tracks": [t.id for t in document.tracks],
        "render": None
        if render is None
        else {
            "render_id": str(render.id),
            "song_version": render.song_version,
            "kept": render.expires_at is None,
            "measures": digest(mix["features"]) if "features" in mix else None,
            "cue_check": None if sheet is None or onsets is None else onset_check(sheet, onsets),
        },
        "judgments": [
            {
                "valence": j.annotation.valence,
                "arousal": j.annotation.arousal,
                "words": j.annotation.words,
                "note": j.annotation.note,
                "song_version": j.song_version,
            }
            for j in judged
        ],
    }


async def start_round_tool(
    title: Annotated[str, Field(max_length=480, description="A short name for the round.")],
    intent: Annotated[
        str,
        Field(
            min_length=1,
            max_length=MAX_INTENT,
            description="What the music is for, in the user's words: use, length, character.",
        ),
    ],
    avoid: Annotated[
        list[str],
        Field(
            max_length=drafts.MAX_AVOID,
            description="What no draft may do, one short line each: the user's dislikes and "
            "the clichés to stay away from (bells, a riser on every cut, all on the grid).",
        ),
    ] = [],  # noqa: B006 - pydantic copies defaults
    cues: Annotated[
        CueSheetInput | None,
        Field(description="The cues of a video the music goes with, as in fit_tempo."),
    ] = None,
) -> str:
    """Opens a round of drafts: several songs proposed together for one intent, each committed
    to different premises (a genre, a tempo, a palette, a rule), so they differ by
    construction, not by chance. Then write each draft with create_song, passing round_id and
    its commitments, render each with render_song, and tell the user to listen and choose in
    the page (Drafts): the choice and the judgment are theirs. Before proposing, read what they
    liked: list_songs, search_songs, list_moments."""
    call = current_call(scopes.WRITE)
    try:
        name = checked_name(title)
        lines = drafts.clean_lines(
            avoid, most=drafts.MAX_AVOID, longest=drafts.MAX_AVOID_ITEM, what="lines to avoid"
        )
    except (InvalidName, drafts.InvalidDraft) as error:
        raise ToolError(f"{error}.") from None
    async with call.sessions() as session, session.begin():
        try:
            row = await drafts.start_round(
                session,
                call.access.user_id,
                title=name,
                intent=" ".join(intent.split()),
                avoid=lines,
                cues=cues.sheet().model_dump() if cues else None,
            )
        except drafts.RoundLimit:
            raise ToolError(
                f"The user has {drafts.MAX_ROUNDS_PER_USER} rounds: ask them to clean up."
            ) from None
        return as_text({**_round_head(row), "drafts": []})


async def list_rounds_tool() -> str:
    """The user's rounds of drafts, newest first: intent, what to avoid, how many drafts and
    which one the user chose."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        rows = await drafts.list_rounds(session, call.access.user_id)
        made = await drafts.drafts_of(session, [r.id for r in rows])
    rounds = []
    for row in rows:
        mine = made.get(row.id, [])
        rounds.append(
            {
                **_round_head(row),
                "drafts": len(mine),
                "discarded": sum(1 for s in mine if s.draft_status == "discarded"),
            }
        )
    return as_text({"rounds": rounds})


async def get_round_tool(round_id: RoundId) -> str:
    """One round: its intent, what to avoid, its cues, and every draft with its commitments,
    status (proposed, discarded with the reason, chosen), its latest render's measures, its
    novelty (1 minus the likeness of its sound to the closest song already made; a draft below
    the user's threshold is discarded by itself when its render is measured), how its onsets fall
    on the round's cues (cue_check: each cue's nearest onset and the offset in ms, and whether
    every accent lands within half a frame) and the user's judgments. Read it after the user
    chose, to learn what they liked and why."""
    call = current_call(scopes.READ)
    async with call.sessions() as session:
        try:
            row = await drafts.get_round(session, call.access.user_id, round_id)
        except drafts.RoundNotFound:
            raise ToolError("No round with this id: see list_rounds.") from None
        songs = (await drafts.drafts_of(session, [row.id])).get(row.id, [])
        ids = [s.id for s in songs]
        renders = await taste.listenable_renders(session, ids)
        judged = await taste.judgments_of(session, ids)
        user = await session.get(User, call.access.user_id)
        threshold = threshold_of(user) if user else DEFAULT_THRESHOLD
    sheet = CueSheet.model_validate(row.cues) if row.cues else None
    return as_text(
        {
            **_round_head(row),
            "novelty_threshold": threshold,
            "drafts": [
                _draft(s, renders.get(s.id, []), judged.get(s.id, []), sheet) for s in songs
            ],
        }
    )


async def discard_draft_tool(
    song_id: Annotated[uuid.UUID, Field(description="The draft to discard.")],
    reason: Annotated[
        str,
        Field(min_length=1, max_length=300, description="Why, in one line for the user."),
    ],
) -> str:
    """Discards a draft of a round, with the reason: one that broke its commitments or sounds
    like what was already made. It stays in the round, so the user sees it and why; they may
    still choose it."""
    call = current_call(scopes.WRITE)
    async with call.sessions() as session, session.begin():
        try:
            song = await get_song(session, call.access.user_id, song_id, for_update=True)
            drafts.discard(song, reason)
        except SongNotFound:
            raise ToolError("No song with this id: see list_songs.") from None
        except drafts.NotADraft:
            raise ToolError("This song is not a draft of a round.") from None
        except drafts.InvalidDraft as error:
            raise ToolError(f"{error}.") from None
        return as_text(
            {
                "song_id": str(song.id),
                "status": song.draft_status,
                "reason": reason_text(song.discard_reason),
            }
        )


async def fit_tempo_tool(
    cues: Annotated[
        CueSheetInput | None,
        Field(
            description='The video\'s cues: {"length_s": 24, "cues": [{"time_s": 6, "kind": "cut", '
            '"label": "product"}, ...]}, or in frames with fps. Leave out the cue at 0.'
        ),
    ] = None,
    round_id: Annotated[
        uuid.UUID | None, Field(description="Instead of cues: the cues of this round.")
    ] = None,
    low_bpm: Annotated[float, Field(ge=20, le=400)] = 60.0,
    high_bpm: Annotated[float, Field(ge=20, le=400)] = 180.0,
    subdivision: Annotated[
        int,
        Field(ge=1, le=8, description="1 puts cues on beats, 2 on eighths, 4 on sixteenths."),
    ] = 1,
    kinds: Annotated[
        list[str] | None,
        Field(description="The kinds of cue to fit; left out, the accents and the cuts."),
    ] = None,
    free_phase: Annotated[
        bool,
        Field(
            description="Let the grid start off beat 0 (phase_beats): the music then sits at "
            "phase_beats + k. False keeps the grid on the song's beat 0."
        ),
    ] = True,
) -> str:
    """The tempos that put a video's accents and cuts on the beat: up to five different ones,
    the best first, with the phase of the grid (phase_beats: write the music at phase_beats + k
    beats from the song's start), how far the worst cue falls from the grid (ms) and the position
    in beats from the start of each cue in `fitted` (cue_beats). `ignored` are the cues of other
    kinds. Pass either cues or round_id. Pick one before writing drafts on cues, so the hits are
    notes on the grid instead of fractions of a beat."""
    call = current_call(scopes.READ)
    if (cues is None) == (round_id is None):
        raise ToolError("Pass either cues or round_id.")
    if low_bpm >= high_bpm:
        raise ToolError("low_bpm must be below high_bpm.")
    sheet = None if cues is None else cues.sheet()
    if round_id is not None:
        async with call.sessions() as session:
            try:
                row = await drafts.get_round(session, call.access.user_id, round_id)
            except drafts.RoundNotFound:
                raise ToolError("No round with this id: see list_rounds.") from None
        if row.cues is None:
            raise ToolError("This round has no cues.")
        sheet = CueSheet.model_validate(row.cues)
    assert sheet is not None
    wanted = kinds or list(HITS)
    fits = fit_tempo(
        sheet,
        low_bpm=low_bpm,
        high_bpm=high_bpm,
        subdivision=subdivision,
        free_phase=free_phase,
        kinds=wanted,
    )
    if not fits:
        raise ToolError(f"No cue to fit: none is of kind {' or '.join(wanted)}.")

    def named(fitted: bool) -> list[dict[str, Any]]:
        return [
            {"time_s": round(sheet.seconds(c.frame), 4), "kind": c.kind, "label": c.label}
            for c in sheet.cues
            if (c.kind in wanted) == fitted
        ]

    return as_text(
        {
            # As it was given, when it was: a song lasts a whole number of samples of it.
            "duration_s": (cues and cues.length_s) or round(sheet.duration_s(), 9),
            "fitted": named(True),
            "ignored": named(False),
            "tempos": fits,
        }
    )
