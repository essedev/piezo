"""The first account created in the page, on a real Postgres of its own: the shared test database
has users, and two requests at once need two real transactions."""

import asyncio
import io
from collections.abc import AsyncIterator, Iterator

import pytest
from alembic import command
from httpx import ASGITransport, AsyncClient
from sqlalchemy import URL, select, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.auth.deps import COOKIE_NAME
from app.core.config import get_settings
from app.core.db import get_session
from app.main import app
from app.users import cli
from app.users.models import User
from tests.conftest import alembic_config, recreate_database, server_url

PASSWORD = "correct horse battery"
PATH = "/api/auth/first-account"
OWNER = {"email": " Ada@Example.com ", "display_name": " Ada ", "password": PASSWORD}

Sessions = async_sessionmaker[AsyncSession]


@pytest.fixture(scope="module")
def empty_database() -> URL:
    url = recreate_database(f"{server_url().database}_first_account_test")
    command.upgrade(alembic_config(url), "head")
    return url


@pytest.fixture(scope="module")
async def engine(empty_database: URL) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(empty_database)
    yield engine
    await engine.dispose()


@pytest.fixture
async def sessions(engine: AsyncEngine) -> Sessions:
    """Real commits on a database without users."""
    async with engine.begin() as conn:
        await conn.execute(text('TRUNCATE "user" CASCADE'))
    return async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
async def http(sessions: Sessions) -> AsyncIterator[AsyncClient]:
    """A client whose requests each get their own session, as in production."""

    async def own_session() -> AsyncIterator[AsyncSession]:
        async with sessions() as session:
            yield session

    app.dependency_overrides[get_session] = own_session
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
            headers={"Origin": get_settings().public_url, "X-Piezo-Language": "it"},
        ) as client:
            yield client
    finally:
        app.dependency_overrides.clear()


@pytest.fixture
def enabled(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(get_settings(), "first_account_setup", True)
    yield


async def users(sessions: Sessions) -> list[User]:
    async with sessions() as session:
        return list(await session.scalars(select(User)))


async def waiting_for_a_lock(sessions: Sessions) -> None:
    """Returns once some transaction of this database waits for a lock."""
    blocked = text(
        "SELECT count(*) FROM pg_locks JOIN pg_database ON pg_database.oid = pg_locks.database"
        " WHERE NOT granted AND datname = current_database()"
    )
    async with sessions() as probe:
        while not await probe.scalar(blocked):  # noqa: ASYNC110 - Postgres sends no event
            await asyncio.sleep(0.02)


async def test_it_creates_the_owner_logs_them_in_and_closes(
    http: AsyncClient, sessions: Sessions, enabled: None
) -> None:
    assert (await http.get(PATH)).json() == {"open": True}
    created = await http.post(PATH, json=OWNER)
    assert created.status_code == 201, created.text
    assert created.json()["email"] == "ada@example.com"
    assert created.json()["display_name"] == "Ada"
    assert COOKIE_NAME in created.cookies
    # The cookie of the answer is a session: no login in between.
    assert (await http.get("/api/me")).json()["id"] == created.json()["id"]

    assert (await http.get(PATH)).json() == {"open": False}
    again = await http.post(PATH, json={**OWNER, "email": "eve@example.com"})
    assert again.status_code == 409
    assert COOKIE_NAME not in again.cookies
    assert [user.email for user in await users(sessions)] == ["ada@example.com"]


async def test_off_by_default(http: AsyncClient, sessions: Sessions) -> None:
    assert (await http.get(PATH)).json() == {"open": False}
    assert (await http.post(PATH, json=OWNER)).status_code == 409
    assert await users(sessions) == []


async def test_requests_at_once_make_one_user(
    http: AsyncClient, sessions: Sessions, enabled: None
) -> None:
    answers = await asyncio.gather(
        *(http.post(PATH, json={**OWNER, "email": f"user{i}@example.com"}) for i in range(5))
    )
    assert sorted(answer.status_code for answer in answers) == [201, 409, 409, 409, 409]
    assert len(await users(sessions)) == 1


async def test_a_request_waits_for_an_account_the_cli_is_creating(
    http: AsyncClient, sessions: Sessions, enabled: None
) -> None:
    async with sessions() as other:
        other.add(User(email="cli@example.com", display_name="Cli", password_hash="x"))
        await other.flush()  # inserted, not committed: nobody else sees it yet
        request = asyncio.create_task(http.post(PATH, json=OWNER))
        async with asyncio.timeout(10):
            await waiting_for_a_lock(sessions)
        assert not request.done()
        await other.commit()
    assert (await request).status_code == 409
    assert [user.email for user in await users(sessions)] == ["cli@example.com"]


async def test_a_deactivated_account_keeps_it_closed(
    http: AsyncClient, sessions: Sessions, enabled: None
) -> None:
    assert (await http.post(PATH, json=OWNER)).status_code == 201
    argv = ["deactivate", "--email", "ada@example.com"]
    assert await cli.run(argv, sessions, stdout=io.StringIO()) == 0
    assert (await http.get(PATH)).json() == {"open": False}
    assert (await http.post(PATH, json=OWNER)).status_code == 409


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"password": "short"}, "almeno 12 caratteri"),
        ({"email": "not an email"}, "email non valida"),
        ({"display_name": "  "}, "nome non può essere vuoto"),
    ],
)
async def test_the_cli_rules_apply_and_a_refusal_leaves_it_open(
    http: AsyncClient, sessions: Sessions, enabled: None, change: dict[str, str], message: str
) -> None:
    refused = await http.post(PATH, json={**OWNER, **change})
    assert refused.status_code == 422
    assert message in refused.json()["detail"]
    assert await users(sessions) == []
    assert (await http.get(PATH)).json() == {"open": True}


async def test_another_origin_is_refused(
    http: AsyncClient, sessions: Sessions, enabled: None
) -> None:
    foreign = await http.post(PATH, json=OWNER, headers={"Origin": "https://evil.example"})
    assert foreign.status_code == 403
    assert await users(sessions) == []
