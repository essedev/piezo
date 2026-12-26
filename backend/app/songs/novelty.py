"""The novelty of a draft (G5, docs/features/drafts.md): how far its sound is from the songs
already made. A draft that sounds too much like one of them is discarded, with the reason, as
soon as its render is measured.

Audio against audio, not text against audio: the CLAP likeness of a text depends a lot on how
it is written. The threshold is the user's (a preference of the account), DEFAULT_THRESHOLD
until they tune it.
"""

import re
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.locale import say
from app.songs.models import SavedSong
from app.songs.taste import similar_songs
from app.users.models import User

# Below this novelty (1 minus the highest likeness) a draft is discarded.
DEFAULT_THRESHOLD = 0.12


def threshold_of(user: User) -> float:
    """The user's novelty threshold: their preference, or the default."""
    value: Any = (user.preferences or {}).get("novelty_threshold")
    return float(value) if isinstance(value, int | float) else DEFAULT_THRESHOLD


def reason(nearest: SavedSong, likeness: float) -> str:
    """Why a draft is discarded for its likeness to a song, as it is stored: in English, since
    nobody is asking while the render is measured."""
    return f'too close to "{nearest.title}" (likeness {likeness:.2f})'


# A reason written by `reason`, or in Italian by a piezo that spoke only that.
_TOO_CLOSE = (
    re.compile(r'too close to "(.*)" \(likeness (\d[.]\d\d)\)', re.DOTALL),
    re.compile(r"somiglia troppo a «(.*)» \(somiglianza (\d,\d\d)\)", re.DOTALL),
)


def reason_text(stored: str | None) -> str | None:
    """Why a draft was discarded, for who asks: the reason above in their language, one written
    by the user or by an agent as it is."""
    for pattern in _TOO_CLOSE:
        if found := pattern.fullmatch(stored or ""):
            title, likeness = found[1], found[2].replace(",", ".")
            return say(
                f'too close to "{title}" (likeness {likeness})',
                f"somiglia troppo a «{title}» (somiglianza {likeness.replace('.', ',')})",
            )
    return stored


async def measure_novelty(session: AsyncSession, song: SavedSong) -> bool:
    """Measures the novelty of a draft from its embedding, and discards it with the reason when
    it is below the user's threshold and still proposed; True when it was discarded.

    Nothing to compare with (no song made yet) leaves the novelty empty.
    """
    if song.round_id is None or song.audio_embedding is None:
        return False
    found = await similar_songs(
        session,
        song.user_id,
        list(song.audio_embedding),
        exclude=[song.id],
        limit=1,
        made_outside=song.round_id,
    )
    song.novelty_version = song.embedding_version
    if not found:
        song.novelty = None
        song.nearest_song_id = None
        return False
    closest = found[0]
    song.novelty = round(1.0 - closest.similarity, 4)
    song.nearest_song_id = closest.song.id
    user = await session.get(User, song.user_id)
    if user is None or song.draft_status != "proposed" or song.novelty >= threshold_of(user):
        return False
    song.draft_status = "discarded"
    song.discard_reason = reason(closest.song, closest.similarity)
    return True
