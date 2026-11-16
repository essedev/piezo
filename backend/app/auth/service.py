"""Login with email and password: throttle, constant-ish timing, rehash, a new web session.

Runs in the caller's transaction; on InvalidCredentials the caller still commits, so the
failure counts for the throttle.
"""

from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.passwords import hash_password, needs_rehash, verify_password
from app.auth.sessions import create_web_session
from app.auth.throttle import check_throttle, record_attempt
from app.users.models import User
from app.users.service import active_user, normalize_email


class InvalidCredentials(Exception):
    """Wrong password or unknown email: the two are never told apart."""


async def login(
    session: AsyncSession, email: str, password: str, ip: str, now: datetime
) -> tuple[User, str]:
    """The user and the token of their new session; raises InvalidCredentials or LoginThrottled."""
    email = normalize_email(email)
    await check_throttle(session, email, ip, now)
    user = await active_user(session, email)
    # An unknown email is verified against a dummy hash: same time as a wrong password.
    matches = await verify_password(user.password_hash if user else None, password)
    if user is None or not matches:
        await record_attempt(session, email, ip, succeeded=False, now=now)
        raise InvalidCredentials
    await record_attempt(session, email, ip, succeeded=True, now=now)
    if needs_rehash(user.password_hash):
        user.password_hash = await hash_password(password)
    return user, await create_web_session(session, user.id, now)
