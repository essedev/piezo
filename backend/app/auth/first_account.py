"""The first account of a self-hosted piezo, created in the page instead of with the CLI.

Registration is closed. The one exception is an installation that turns FIRST_ACCOUNT_SETUP on
and has no account yet: whoever opens the page first creates the owner. Any row in the user
table closes it for good, a deactivated account included: from then on accounts come from the
CLI (app/users/cli.py). Everything runs in the caller's transaction.
"""

from datetime import datetime

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.sessions import create_web_session
from app.core.config import get_settings
from app.users.models import User
from app.users.service import create_user


class FirstAccountClosed(Exception):
    """An account exists already, or this installation does not create the first one in the page."""


async def first_account_open(session: AsyncSession) -> bool:
    """Whether the first account can still be created in the page."""
    if not get_settings().first_account_setup:
        return False
    return await session.scalar(select(User.id).limit(1)) is None


async def create_first_account(
    session: AsyncSession, email: str, display_name: str, password: str, now: datetime
) -> tuple[User, str]:
    """The first user and the token of their session.

    Raises FirstAccountClosed, or what create_user raises on a bad email, name or password.
    """
    # Without the lock first: once closed, an anonymous request must not hold the table.
    if not await first_account_open(session):
        raise FirstAccountClosed
    # Held until the commit. It conflicts with itself and with every insert, the CLI's too, so of
    # two requests at once the second waits here, then sees the first one's user.
    await session.execute(text('LOCK TABLE "user" IN SHARE ROW EXCLUSIVE MODE'))
    if not await first_account_open(session):
        raise FirstAccountClosed
    user = await create_user(session, email, display_name, password)
    return user, await create_web_session(session, user.id, now)
