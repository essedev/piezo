"""The user's preferences for the page, kept on the server so every browser shows the same.

GET and PUT /api/me/preferences. The backend does not know the features: the page owns their
list and their defaults, and a feature left out of the map keeps its default. The novelty
threshold of drafts is read by the backend too (app/songs/novelty.py).
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import Locale

router = APIRouter(prefix="/api/me")

SessionDep = Annotated[AsyncSession, Depends(get_session)]

FeatureId = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,39}$")]


class Preferences(BaseModel):
    """Which optional features of the page are on, by id, the novelty threshold of drafts
    (app/songs/novelty.py), None for its default, and the language of the page, None while the
    browser decides."""

    model_config = ConfigDict(extra="forbid")

    features: dict[FeatureId, StrictBool] = Field(default_factory=dict, max_length=64)
    novelty_threshold: float | None = Field(default=None, ge=0, le=1)
    language: Locale | None = None


@router.get("/preferences", response_model_exclude_none=True)
async def get_preferences(user: CurrentUser) -> Preferences:
    """The user's preferences; empty until the first change."""
    return Preferences.model_validate(user.preferences)


@router.put("/preferences", response_model_exclude_none=True)
async def put_preferences(
    preferences: Preferences, user: CurrentUser, session: SessionDep
) -> Preferences:
    """Replaces the user's preferences and returns them as stored."""
    user.preferences = preferences.model_dump(exclude_none=True)
    session.add(user)
    await session.commit()
    return preferences
