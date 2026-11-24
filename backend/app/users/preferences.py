"""The user's preferences for the page, kept on the server so every browser shows the same.

GET and PUT /api/me/preferences. The backend does not know the features: the page owns their
list and their defaults, and a feature left out of the map keeps its default.
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session

router = APIRouter(prefix="/api/me")

SessionDep = Annotated[AsyncSession, Depends(get_session)]

FeatureId = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,39}$")]


class Preferences(BaseModel):
    """Which optional features of the page are on, by id."""

    model_config = ConfigDict(extra="forbid")

    features: dict[FeatureId, StrictBool] = Field(default_factory=dict, max_length=64)


@router.get("/preferences")
async def get_preferences(user: CurrentUser) -> Preferences:
    """The user's preferences; empty until the first change."""
    return Preferences.model_validate(user.preferences)


@router.put("/preferences")
async def put_preferences(
    preferences: Preferences, user: CurrentUser, session: SessionDep
) -> Preferences:
    """Replaces the user's preferences and returns them as stored."""
    user.preferences = preferences.model_dump()
    session.add(user)
    await session.commit()
    return preferences
