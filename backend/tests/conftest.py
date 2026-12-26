"""Test fixtures: a real Postgres database per run (the compose server, a "_test" database).

The database is dropped and recreated at the start of each run, so only one pytest run at a
time can use it.
"""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import URL, make_url, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from app.core.config import get_settings
from app.core.db import get_session
from app.engine.catalog import Catalog, get_catalog
from app.main import app

BACKEND = Path(__file__).resolve().parents[1]


def server_url() -> URL:
    """The app's database URL; tests create their own databases next to it."""
    return make_url(get_settings().database_url)


async def _recreate(name: str) -> None:
    admin = create_async_engine(server_url().set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        async with admin.connect() as conn:
            await conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
            await conn.execute(text(f'CREATE DATABASE "{name}"'))
    finally:
        await admin.dispose()


def recreate_database(name: str) -> URL:
    """An empty database on the dev server, dropped first if a previous run left it."""
    asyncio.run(_recreate(name))
    return server_url().set(database=name)


def alembic_config(url: URL) -> Config:
    """Alembic pointed at a test database, leaving pytest's logging alone."""
    config = Config(BACKEND / "alembic.ini")
    # configparser interpolates '%': escape it in case the password has one.
    config.set_main_option("sqlalchemy.url", url.render_as_string(False).replace("%", "%%"))
    config.attributes["configure_logger"] = False
    return config


@pytest.fixture(scope="session")
def database_url() -> URL:
    """The test database, migrated to head through Alembic like production."""
    url = recreate_database(f"{server_url().database}_test")
    command.upgrade(alembic_config(url), "head")
    return url


@pytest.fixture(scope="session")
async def db_engine(database_url: URL) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(database_url)
    yield engine
    await engine.dispose()


@pytest.fixture
async def session(db_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """A session whose work is rolled back after the test; commits become savepoints."""
    async with db_engine.connect() as conn:
        transaction = await conn.begin()
        session = AsyncSession(
            bind=conn, join_transaction_mode="create_savepoint", expire_on_commit=False
        )
        try:
            yield session
        finally:
            await session.close()
            await transaction.rollback()


@pytest.fixture(scope="session")
def catalog() -> Catalog:
    """The real catalog of the built engine.wasm."""
    return get_catalog()


@pytest.fixture
async def client(session: AsyncSession) -> AsyncIterator[AsyncClient]:
    """An HTTP client on the app, with the test's session and the headers of a
    page in Italian by default."""

    async def test_session() -> AsyncIterator[AsyncSession]:
        yield session

    app.dependency_overrides[get_session] = test_session
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
            headers={"Origin": get_settings().allowed_origins[0], "X-Piezo-Language": "it"},
        ) as http:
            yield http
    finally:
        app.dependency_overrides.clear()
