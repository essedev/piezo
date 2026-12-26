"""HTTP endpoints of the library of voices, under /api/voices (cookie session): the voices the
page can put in a patch as sub-patches, the user's and the factory's, with their taste, and each
one as an instrument for the track of a song (docs/features/subpatch.md #Voice library (S5))."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import say
from app.engine.catalog import Catalog, get_catalog
from app.library.service import InvalidPatch
from app.library.voices import VoiceNotFound, face, find_voice, list_voices
from app.patch.voice import NotAVoice
from app.songs.instrument import NotAnInstrument, default_polyphony, instrument_patch

router = APIRouter(prefix="/api/voices")

SessionDep = Annotated[AsyncSession, Depends(get_session)]
CatalogDep = Annotated[Catalog, Depends(get_catalog)]


class VoiceTaste(BaseModel):
    """What the user thought of the music a voice played in."""

    judged: int
    liked: int
    valence: float | None
    arousal: float | None
    words: list[str]


class FactoryFacts(BaseModel):
    """What piezo says of a voice of its own."""

    role: str
    description: dict[str, str]
    polyphony: int
    low: int | None
    high: int | None
    tags: list[str]


class VoiceSummary(BaseModel):
    """A voice: its patch whole, to copy, its jacks and knobs by id, its taste."""

    id: str
    name: str
    patch: dict[str, Any]
    inputs: list[str]
    outputs: list[str]
    knobs: list[str]
    taste: VoiceTaste
    # None for a voice the user saved.
    factory: FactoryFacts | None


class Instrument(BaseModel):
    """A voice between a keyboard and a speaker, ready for a track."""

    name: str
    patch: dict[str, Any]


@router.get("")
async def get_voices(
    user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> list[VoiceSummary]:
    """The user's voices and the factory's, the most liked first."""
    voices = await list_voices(session, user.id, catalog)
    return [
        VoiceSummary(
            id=v.id,
            name=v.name,
            patch=v.patch.to_json(),
            **face(v.patch),
            taste=VoiceTaste.model_validate(v.taste, from_attributes=True),
            factory=FactoryFacts.model_validate(v.factory, from_attributes=True)
            if v.factory
            else None,
        )
        for v in voices
    ]


@router.get("/{voice_id}/instrument")
async def get_instrument(
    voice_id: str, user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> Instrument:
    """The voice as the patch of a song's track; 409 if a keyboard cannot play it."""
    try:
        voice = await find_voice(session, user.id, voice_id, catalog)
        patch = instrument_patch(
            voice.patch, voice.name, voice.id, catalog, default_polyphony(voice.factory)
        )
    except VoiceNotFound:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, say("voice not found", "voce non trovata")
        ) from None
    except (NotAVoice, InvalidPatch) as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from None
    except NotAnInstrument:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            say(
                "the voice has no inlet for the pitch or for the gate",
                "la voce non ha un ingresso per l'altezza o per il gate",
            ),
        ) from None
    return Instrument(name=voice.name, patch=patch.to_json())
