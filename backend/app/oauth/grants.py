"""The user's connected clients, as the page lists and revokes them.

A grant is listed while it can still reach /mcp: not revoked, its client not retired, and an
access token or an unused refresh token still valid. Every function runs in the caller's
transaction and filters on the user: another user's grant answers like a missing one.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Exists, and_, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.oauth.clients import metadata_of
from app.oauth.models import OAuthClient, OAuthGrant, OAuthToken
from app.oauth.tokens import revoke_grant


@dataclass(frozen=True)
class ConnectedClient:
    """A live grant with what the page shows about its client."""

    grant_id: uuid.UUID
    client_name: str | None
    client_id: str
    registration: str
    scopes: list[str]
    created_at: datetime
    # The last time the client got tokens: the code exchange or its latest refresh.
    last_issued_at: datetime


def _live(now: datetime) -> Exists:
    return exists().where(
        OAuthToken.grant_id == OAuthGrant.id,
        OAuthToken.revoked_at.is_(None),
        OAuthToken.expires_at > now,
        or_(
            OAuthToken.kind == "access",
            and_(OAuthToken.kind == "refresh", OAuthToken.used_at.is_(None)),
        ),
    )


async def connected_clients(
    session: AsyncSession, user_id: uuid.UUID, now: datetime
) -> list[ConnectedClient]:
    """The user's live grants, the most recently used first."""
    last_issued = (
        select(func.max(OAuthToken.created_at))
        .where(OAuthToken.grant_id == OAuthGrant.id, OAuthToken.kind == "access")
        .scalar_subquery()
    )
    rows = await session.execute(
        select(OAuthGrant, OAuthClient, last_issued)
        .join(OAuthClient, OAuthClient.id == OAuthGrant.oauth_client_id)
        .where(
            OAuthGrant.user_id == user_id,
            OAuthGrant.revoked_at.is_(None),
            OAuthClient.deleted_at.is_(None),
            _live(now),
        )
        .order_by(last_issued.desc(), OAuthGrant.created_at.desc())
    )
    return [
        ConnectedClient(
            grant_id=grant.id,
            client_name=metadata_of(client)["client_name"],
            client_id=client.client_id,
            registration=client.registration,
            scopes=list(grant.scopes),
            created_at=grant.created_at,
            last_issued_at=issued or grant.created_at,
        )
        for grant, client, issued in rows
    ]


async def revoke_user_grant(
    session: AsyncSession, user_id: uuid.UUID, grant_id: uuid.UUID, now: datetime
) -> bool:
    """Revokes one of the user's grants; False when it is not theirs or already revoked."""
    owned = await session.scalar(
        select(OAuthGrant.id).where(
            OAuthGrant.id == grant_id,
            OAuthGrant.user_id == user_id,
            OAuthGrant.revoked_at.is_(None),
        )
    )
    if owned is None:
        return False
    await revoke_grant(session, grant_id, now)
    return True
