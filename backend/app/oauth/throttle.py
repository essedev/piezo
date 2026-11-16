"""Rate limit on the public OAuth endpoints that cost work, per IP, kept in Postgres.

/authorize may fetch a metadata document from the network and /register writes a row: both
are open to anyone. Like the login throttle, the memory is a table (oauth_attempt), so a
restart or a second process does not reset it. A refused call is not recorded.
"""

import math
from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.oauth.models import OAuthAttempt

# (calls, window) per IP: a person authorizes a few clients, a script hundreds.
LIMITS: dict[str, tuple[int, timedelta]] = {
    "authorize": (30, timedelta(minutes=10)),
    "register": (30, timedelta(hours=1)),
}
RETENTION = timedelta(days=1)


class RateLimited(Exception):
    """Too many calls from this IP: retry after retry_after seconds."""

    def __init__(self, retry_after: int) -> None:
        super().__init__(f"too many requests, retry in {retry_after} s")
        self.retry_after = retry_after


async def check_and_record(session: AsyncSession, kind: str, ip: str, now: datetime) -> None:
    """Records a call, or raises RateLimited when the IP is over the limit of this kind."""
    limit, window = LIMITS[kind]
    # The limit-th most recent call: when it leaves the window, a new call fits.
    recent = list(
        await session.scalars(
            select(OAuthAttempt.created_at)
            .where(
                OAuthAttempt.kind == kind,
                OAuthAttempt.ip == ip,
                OAuthAttempt.created_at > now - window,
            )
            .order_by(OAuthAttempt.created_at.desc())
            .limit(limit)
        )
    )
    if len(recent) >= limit:
        raise RateLimited(max(1, math.ceil((recent[-1] + window - now).total_seconds())))
    session.add(OAuthAttempt(kind=kind, ip=ip, created_at=now))
    await session.execute(delete(OAuthAttempt).where(OAuthAttempt.created_at < now - RETENTION))
    await session.flush()
