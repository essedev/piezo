"""The library of voices (docs/features/subpatch.md #Libreria delle voci): the saved patches that
can enter another as a sub-patch, with what the user thought of the music they played in.

A voice is not judged on its own: it has no notes, and an Ingresso plays nothing alone. Its
judgments are those of the moments and song renders that used it, through a definition copied
from it (source_patch_id) or a moment played on the voice itself. Nothing is stored apart: the
link is in the patches the judgments are of.
"""

import uuid
from collections import Counter
from dataclasses import dataclass, field
from statistics import fmean
from typing import Any

from sqlalchemy import ColumnElement, cast, func, literal, select
from sqlalchemy.dialects.postgresql import JSONB, JSONPATH
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine.catalog import Catalog
from app.library.service import InvalidPatch, list_patches, parse_graph
from app.moments.models import Annotation, Moment
from app.patch.models import SavedPatch
from app.patch.schema import INLET, OUTLET, Patch
from app.patch.voice import is_voice
from app.songs.models import SongRender

# The words of a voice's judgments it reports, the most frequent first.
MAX_WORDS = 8


@dataclass
class Taste:
    """What the user thought of the music a voice played in."""

    judged: int = 0
    # Judgments with a positive valence: the user liked what they heard.
    liked: int = 0
    valence: float | None = None
    arousal: float | None = None
    words: list[str] = field(default_factory=list)


@dataclass
class Voice:
    """A saved patch that can be a sub-patch, its face and its taste."""

    id: uuid.UUID
    name: str
    patch: Patch
    taste: Taste


def face(patch: Patch) -> dict[str, list[str]]:
    """The jacks and exposed knobs of a voice, by id, as an instance shows them."""
    return {
        "inputs": [m.id for m in patch.modules if m.type == INLET],
        "outputs": [m.id for m in patch.modules if m.type == OUTLET],
        "knobs": [m.id for m in patch.macros or []],
    }


async def list_voices(session: AsyncSession, user_id: uuid.UUID, catalog: Catalog) -> list[Voice]:
    """The user's voices, the most liked first, then by name."""
    voices: list[Voice] = []
    # Only the patches with an Uscita are read whole.
    candidates = [
        row.id for row in await list_patches(session, user_id) if OUTLET in row.module_types
    ]
    for saved in await session.scalars(select(SavedPatch).where(SavedPatch.id.in_(candidates))):
        try:
            patch = parse_graph(saved.graph, catalog)
        except InvalidPatch:
            continue  # a patch the engine no longer plays cannot enter another one either
        if is_voice(patch):
            voices.append(Voice(saved.id, saved.name, patch, Taste()))
    tastes = await _tastes(session, user_id, {v.id for v in voices})
    for voice in voices:
        voice.taste = tastes.get(voice.id, Taste())
    return sorted(voices, key=lambda v: (-v.taste.liked, -v.taste.judged, v.name.lower()))


async def _tastes(
    session: AsyncSession, user_id: uuid.UUID, voice_ids: set[uuid.UUID]
) -> dict[uuid.UUID, Taste]:
    if not voice_ids:
        return {}
    in_moment = _path(Moment.patch, "$.definitions.*.source_patch_id")
    in_song = _path(SongRender.document, "$.tracks[*].patch.definitions.*.source_patch_id")
    active = (Annotation.user_id == user_id, Annotation.deleted_at.is_(None))
    moments = await session.execute(
        select(Annotation, Moment.patch_id, in_moment)
        .join(Moment, Moment.id == Annotation.moment_id)
        .where(*active)
    )
    songs = await session.execute(
        select(Annotation, in_song)
        .join(SongRender, SongRender.id == Annotation.song_render_id)
        .where(*active)
    )
    used: dict[uuid.UUID, list[Annotation]] = {}
    for judgment, played_on, sources in moments:
        ids = _ids(sources) | ({played_on} if played_on else set())
        for voice_id in ids & voice_ids:
            used.setdefault(voice_id, []).append(judgment)
    for judgment, sources in songs:
        for voice_id in _ids(sources) & voice_ids:
            used.setdefault(voice_id, []).append(judgment)
    return {voice_id: _taste(judgments) for voice_id, judgments in used.items()}


def _path(column: Any, path: str) -> ColumnElement[Any]:
    return func.jsonb_path_query_array(column, cast(literal(path), JSONPATH), type_=JSONB)


def _ids(sources: list[Any]) -> set[uuid.UUID]:
    # A source_patch_id is any string in the document: only real ids can name a voice.
    ids: set[uuid.UUID] = set()
    for source in sources:
        try:
            ids.add(uuid.UUID(str(source)))
        except ValueError:
            continue
    return ids


def _taste(judgments: list[Annotation]) -> Taste:
    valences = [j.valence for j in judgments if j.valence is not None]
    arousals = [j.arousal for j in judgments if j.arousal is not None]
    words = Counter(w for j in judgments for w in j.words)
    return Taste(
        judged=len(judgments),
        liked=sum(1 for v in valences if v > 0),
        valence=fmean(valences) if valences else None,
        arousal=fmean(arousals) if arousals else None,
        words=[w for w, _ in words.most_common(MAX_WORDS)],
    )
