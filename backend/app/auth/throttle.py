"""Throttle on failed logins, per email and per IP, kept in Postgres (login_attempt).

No state in memory: the process can restart or run twice. A throttled request is refused
before the password is checked and is not recorded, so the log grows by at most the limit per
window for each IP. A success clears the email's count (an attacker cannot lock the owner out
for longer than the window), never the IP's.
"""

import math
from datetime import datetime, timedelta

from sqlalchemy import ColumnElement, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import LoginAttempt

WINDOW = timedelta(minutes=15)
MAX_FAILURES_PER_EMAIL = 5
MAX_FAILURES_PER_IP = 20
# The log only serves the window: older rows are technical bookkeeping, not user data.
RETENTION = timedelta(days=1)


class LoginThrottled(Exception):
    """Too many failed logins: retry after retry_after seconds."""

    def __init__(self, retry_after: int) -> None:
        super().__init__(f"too many failed logins, retry in {retry_after} s")
        self.retry_after = retry_after


async def _retry_after(
    session: AsyncSession, where: ColumnElement[bool], limit: int, now: datetime
) -> int | None:
    # The limit-th most recent failure: when it leaves the window, the count drops under limit.
    failures = list(
        await session.scalars(
            select(LoginAttempt.created_at)
            .where(where, LoginAttempt.succeeded.is_(False), LoginAttempt.created_at > now - WINDOW)
            .order_by(LoginAttempt.created_at.desc())
            .limit(limit)
        )
    )
    if len(failures) < limit:
        return None
    return max(1, math.ceil((failures[-1] + WINDOW - now).total_seconds()))


async def check_throttle(session: AsyncSession, email: str, ip: str, now: datetime) -> None:
    """Raises LoginThrottled when the email or the IP has too many recent failures."""
    last_success = (
        select(func.max(LoginAttempt.created_at))
        .where(LoginAttempt.email == email, LoginAttempt.succeeded.is_(True))
        .scalar_subquery()
    )
    by_email = (LoginAttempt.email == email) & (
        (LoginAttempt.created_at > last_success) | last_success.is_(None)
    )
    waits = [
        await _retry_after(session, by_email, MAX_FAILURES_PER_EMAIL, now),
        await _retry_after(session, LoginAttempt.ip == ip, MAX_FAILURES_PER_IP, now),
    ]
    longest = max((wait for wait in waits if wait is not None), default=None)
    if longest is not None:
        raise LoginThrottled(longest)


async def record_attempt(
    session: AsyncSession, email: str, ip: str, succeeded: bool, now: datetime
) -> None:
    """Logs an attempt and prunes the rows older than the retention."""
    session.add(LoginAttempt(email=email, ip=ip, succeeded=succeeded, created_at=now))
    await session.execute(delete(LoginAttempt).where(LoginAttempt.created_at < now - RETENTION))
    await session.flush()
