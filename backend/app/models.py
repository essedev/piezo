"""Every table, imported in one place for Alembic and the tests."""

from app.audio.models import AudioFile
from app.auth.models import LoginAttempt, WebSession
from app.core.db import Base
from app.moments.models import Annotation, Moment
from app.oauth.models import OAuthAttempt, OAuthClient, OAuthGrant, OAuthRequest, OAuthToken
from app.patch.models import LivePatch, PatchChange, PatchFolder, SavedPatch
from app.render.models import Render, RenderAudio
from app.songs.models import SavedSong, SongRender, SongRound
from app.users.models import User

__all__ = [
    "Annotation",
    "AudioFile",
    "Base",
    "LivePatch",
    "LoginAttempt",
    "Moment",
    "OAuthAttempt",
    "OAuthClient",
    "OAuthGrant",
    "OAuthRequest",
    "OAuthToken",
    "PatchChange",
    "PatchFolder",
    "Render",
    "RenderAudio",
    "SavedPatch",
    "SavedSong",
    "SongRender",
    "SongRound",
    "User",
    "WebSession",
]
