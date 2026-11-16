"""Server-side web sessions: a random token in the cookie, its SHA-256 in web_session.

Not a JWT, so logging out or deactivating a user is a real revocation. Expiry slides: every
use pushes it forward, but at most once per TOUCH_INTERVAL, to avoid a write per request.
Every function runs in the caller's transaction.
"""

import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import WebSession
from app.users.models import User

SESSION_LIFETIME = timedelta(days=30)
TOUCH_INTERVAL = timedelta(minutes=5)


def hash_token(token: str) -> str:
    """The SHA-256 of a session token, as stored in web_session.token_hash."""
    return hashlib.sha256(token.encode()).hexdigest()


@dataclass(frozen=True)
class ResolvedSession:
    """A valid session with its user; touched says the expiry moved and the cookie should too."""

    user: User
    web_session: WebSession
    touched: bool


async def create_web_session(session: AsyncSession, user_id: uuid.UUID, now: datetime) -> str:
    """The token (256 random bits) of a new session for the user, for the cookie."""
    token = secrets.token_urlsafe(32)
    session.add(
        WebSession(
            user_id=user_id,
            token_hash=hash_token(token),
            expires_at=now + SESSION_LIFETIME,
            last_seen_at=now,
        )
    )
    await session.flush()
    return token


async def resolve_web_session(
    session: AsyncSession, token: str, now: datetime
) -> ResolvedSession | None:
    """The session of a token and its user; None if unknown, expired, revoked or user deleted."""
    row = (
        await session.execute(
            select(WebSession, User)
            .join(User, User.id == WebSession.user_id)
            .where(
                WebSession.token_hash == hash_token(token),
                WebSession.revoked_at.is_(None),
                WebSession.expires_at > now,
                User.deleted_at.is_(None),
            )
        )
    ).one_or_none()
    if row is None:
        return None
    web_session, user = row
    touched = now - web_session.last_seen_at >= TOUCH_INTERVAL
    if touched:
        web_session.last_seen_at = now
        web_session.expires_at = now + SESSION_LIFETIME
        await session.flush()
    return ResolvedSession(user=user, web_session=web_session, touched=touched)


async def revoke_web_session(session: AsyncSession, token: str, now: datetime) -> None:
    """Revokes the session of a token, if it is still active."""
    await session.execute(
        update(WebSession)
        .where(WebSession.token_hash == hash_token(token), WebSession.revoked_at.is_(None))
        .values(revoked_at=now)
    )


async def revoke_user_sessions(session: AsyncSession, user_id: uuid.UUID, now: datetime) -> None:
    """Revokes every active session of a user (password reset, deactivation)."""
    await session.execute(
        update(WebSession)
        .where(WebSession.user_id == user_id, WebSession.revoked_at.is_(None))
        .values(revoked_at=now)
    )
