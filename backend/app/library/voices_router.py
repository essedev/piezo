"""HTTP endpoint of the library of voices, under /api/voices (cookie session): the saved
patches the page can put in a patch as sub-patches, with their taste
(docs/features/subpatch.md #Libreria delle voci)."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.engine.catalog import Catalog, get_catalog
from app.library.voices import face, list_voices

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


class VoiceSummary(BaseModel):
    """A voice: its saved patch whole, to copy, its jacks and knobs by id, its taste."""

    id: uuid.UUID
    name: str
    patch: dict[str, Any]
    inputs: list[str]
    outputs: list[str]
    knobs: list[str]
    taste: VoiceTaste


@router.get("")
async def get_voices(
    user: CurrentUser, session: SessionDep, catalog: CatalogDep
) -> list[VoiceSummary]:
    """The user's voices, the most liked first."""
    voices = await list_voices(session, user.id, catalog)
    return [
        VoiceSummary(
            id=v.id,
            name=v.name,
            patch=v.patch.to_json(),
            **face(v.patch),
            taste=VoiceTaste.model_validate(v.taste, from_attributes=True),
        )
        for v in voices
    ]
