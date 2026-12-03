"""The migrations go up and down cleanly, and match the models."""

import asyncio

from alembic import command
from sqlalchemy import URL, text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.conftest import alembic_config, recreate_database, server_url

TABLES = {
    "user",
    "live_patch",
    "patch_change",
    "patch_folder",
    "patch",
    "web_session",
    "login_attempt",
    "oauth_client",
    "oauth_request",
    "oauth_grant",
    "oauth_token",
    "oauth_attempt",
    "moment",
    "render",
    "render_audio",
    "annotation",
    "audio_file",
    "song",
    "song_render",
    "song_round",
}


async def _tables(url: URL) -> set[str]:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            rows = await conn.execute(
                text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
            )
            return {row[0] for row in rows} - {"alembic_version"}
    finally:
        await engine.dispose()


def test_upgrade_downgrade_upgrade() -> None:
    # Its own database: going down to base must not pull tables from under other tests.
    url = recreate_database(f"{server_url().database}_test_migrations")
    config = alembic_config(url)
    command.upgrade(config, "head")
    assert asyncio.run(_tables(url)) == TABLES
    # The models and the migrations describe the same schema: nothing left to autogenerate.
    command.check(config)
    command.downgrade(config, "base")
    assert asyncio.run(_tables(url)) == set()
    command.upgrade(config, "head")
    assert asyncio.run(_tables(url)) == TABLES
