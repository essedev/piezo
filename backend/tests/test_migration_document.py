"""The migration to the document model on real Postgres: existing live patches become untitled,
clean only if still untouched, and the downgrade drops the new columns with their data."""

import asyncio
import uuid
from pathlib import Path

from alembic import command
from sqlalchemy import URL, text
from sqlalchemy.ext.asyncio import create_async_engine

from tests.conftest import alembic_config, recreate_database, server_url

BEFORE = "4169556093b0"
BASE = Path(__file__).resolve().parents[2] / "contracts" / "patches" / "base.json"


async def _seed(url: URL) -> dict[int, uuid.UUID]:
    """Two users, one live patch each: at version 0 (untouched) and at version 5."""
    engine = create_async_engine(url)
    lives: dict[int, uuid.UUID] = {}
    try:
        async with engine.begin() as conn:
            for version in (0, 5):
                user_id, live_id = uuid.uuid4(), uuid.uuid4()
                await conn.execute(
                    text(
                        'INSERT INTO "user" (id, email, password_hash, display_name)'
                        " VALUES (:id, :email, 'not-a-hash', 'Doc')"
                    ),
                    {"id": user_id, "email": f"{user_id.hex}@example.com"},
                )
                await conn.execute(
                    text(
                        "INSERT INTO live_patch (id, user_id, patch, version)"
                        " VALUES (:id, :user, CAST(:patch AS jsonb), :version)"
                    ),
                    {"id": live_id, "user": user_id, "patch": BASE.read_text(), "version": version},
                )
                lives[version] = live_id
    finally:
        await engine.dispose()
    return lives


async def _documents(url: URL) -> dict[uuid.UUID, tuple[object, object]]:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            rows = await conn.execute(text("SELECT id, document_id, saved_version FROM live_patch"))
            return {row[0]: (row[1], row[2]) for row in rows}
    finally:
        await engine.dispose()


async def _columns(url: URL, table: str) -> set[str]:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            rows = await conn.execute(
                text("SELECT column_name FROM information_schema.columns WHERE table_name = :t"),
                {"t": table},
            )
            return {row[0] for row in rows}
    finally:
        await engine.dispose()


async def _long_note_refused(url: URL) -> bool:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            row = await conn.execute(
                text(
                    "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conname = 'ck_patch_change_note_length'"
                )
            )
            return "160" in (row.scalar() or "")
    finally:
        await engine.dispose()


def test_existing_live_patches_become_untitled() -> None:
    url = recreate_database(f"{server_url().database}_test_document")
    config = alembic_config(url)
    command.upgrade(config, BEFORE)
    lives = asyncio.run(_seed(url))

    command.upgrade(config, "head")
    documents = asyncio.run(_documents(url))
    assert documents[lives[0]] == (None, 0)  # untouched: clean
    assert documents[lives[5]] == (None, None)  # its content is saved nowhere: dirty
    assert asyncio.run(_long_note_refused(url))
    assert {"note", "document_switch"} <= asyncio.run(_columns(url, "patch_change"))

    command.downgrade(config, BEFORE)
    assert not {"document_id", "saved_version"} & asyncio.run(_columns(url, "live_patch"))
    assert not {"note", "document_switch"} & asyncio.run(_columns(url, "patch_change"))
    command.upgrade(config, "head")
