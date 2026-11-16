"""Every table, imported in one place for Alembic and the tests."""

from app.auth.models import LoginAttempt, WebSession
from app.core.db import Base
from app.oauth.models import OAuthAttempt, OAuthClient, OAuthGrant, OAuthRequest, OAuthToken
from app.patch.models import LivePatch, PatchChange, SavedPatch
from app.users.models import User

__all__ = [
    "Base",
    "LivePatch",
    "LoginAttempt",
    "OAuthAttempt",
    "OAuthClient",
    "OAuthGrant",
    "OAuthRequest",
    "OAuthToken",
    "PatchChange",
    "SavedPatch",
    "User",
    "WebSession",
]
