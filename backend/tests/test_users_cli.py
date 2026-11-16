"""The account CLI against the test database: create, reset the password, deactivate."""

import io
import uuid
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.auth.models import WebSession
from app.auth.passwords import verify_password
from app.auth.sessions import create_web_session
from app.users.cli import run
from app.users.service import active_user

PASSWORD = "correct horse battery"


@pytest.fixture
async def sessions(db_engine: AsyncEngine) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    # The CLI commits for real: the rows stay in the test database, under unique emails.
    yield async_sessionmaker(db_engine, expire_on_commit=False)


async def cli(sessions: async_sessionmaker[AsyncSession], *argv: str, stdin: str = "") -> int:
    return await run(list(argv), sessions, stdin=io.StringIO(stdin), stdout=io.StringIO())


async def test_create_set_password_deactivate(sessions: async_sessionmaker[AsyncSession]) -> None:
    email = f"{uuid.uuid4().hex}@Example.com"
    create = ("create", "--email", email, "--name", " Ada ", "--password-stdin")
    assert await cli(sessions, *create, stdin=f"{PASSWORD}\n") == 0
    async with sessions() as session:
        user = await active_user(session, email)
        assert user is not None
        assert (user.email, user.display_name) == (email.lower(), "Ada")
        assert user.password_hash.startswith("$argon2id$")
        assert await verify_password(user.password_hash, PASSWORD)
        await create_web_session(session, user.id, user.created_at)
        await session.commit()

    # The same email again, or a short password, are refused without touching the database.
    assert await cli(sessions, *create, stdin=f"{PASSWORD}\n") == 1
    other = f"{uuid.uuid4().hex}@example.com"
    short = ("create", "--email", other, "--name", "Bo", "--password-stdin")
    assert await cli(sessions, *short, stdin="short\n") == 1

    reset = ("set-password", "--email", email, "--password-stdin")
    assert await cli(sessions, *reset, stdin="another long password\n") == 0
    async with sessions() as session:
        user = await active_user(session, email)
        assert user is not None
        assert await verify_password(user.password_hash, "another long password")
        revoked = await session.scalars(
            select(WebSession.revoked_at).where(WebSession.user_id == user.id)
        )
        assert all(at is not None for at in revoked)

    assert await cli(sessions, "deactivate", "--email", email) == 0
    async with sessions() as session:
        assert await active_user(session, email) is None
        assert await active_user(session, other) is None
    assert await cli(sessions, "deactivate", "--email", email) == 1
    # A deactivated email can be given to a new account.
    assert await cli(sessions, *create, stdin=f"{PASSWORD}\n") == 0
