"""The user's preferences on real Postgres: read, replaced, validated, and kept per user."""

import uuid

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import COOKIE_NAME
from app.users.service import create_user

PASSWORD = "correct horse battery"


async def logged_in(client: AsyncClient, session: AsyncSession) -> None:
    email = f"{uuid.uuid4().hex}@example.com"
    await create_user(session, email, "Ada", PASSWORD)
    await session.commit()
    response = await client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    client.cookies.set(COOKIE_NAME, response.cookies[COOKIE_NAME])


async def test_preferences_start_empty_and_are_replaced(
    client: AsyncClient, session: AsyncSession
) -> None:
    await logged_in(client, session)
    assert (await client.get("/api/me/preferences")).json() == {"features": {}}

    body = {"features": {"layers": False, "screensaver": True}}
    put = await client.put("/api/me/preferences", json=body)
    assert put.status_code == 200, put.text
    assert (await client.get("/api/me/preferences")).json() == body

    # A PUT replaces the whole map: a feature left out goes back to the page's default.
    await client.put(
        "/api/me/preferences",
        json={"features": {"layers": True}},
    )
    assert (await client.get("/api/me/preferences")).json() == {"features": {"layers": True}}


async def test_the_language_is_kept(client: AsyncClient, session: AsyncSession) -> None:
    await logged_in(client, session)
    body = {"features": {}, "language": "en"}
    assert (await client.put("/api/me/preferences", json=body)).status_code == 200
    assert (await client.get("/api/me/preferences")).json() == body


async def test_preferences_are_per_user(client: AsyncClient, session: AsyncSession) -> None:
    await logged_in(client, session)
    await client.put(
        "/api/me/preferences",
        json={"features": {"layers": False}},
    )
    await logged_in(client, session)
    assert (await client.get("/api/me/preferences")).json() == {"features": {}}


async def test_preferences_refuse_odd_ids_and_values(
    client: AsyncClient, session: AsyncSession
) -> None:
    await logged_in(client, session)
    for body in (
        {"features": {"Layers!": True}},
        {"features": {"layers": "yes"}},
        {"features": {}, "theme": "light"},
        {"features": {}, "language": "fr"},
        {"features": {f"f{i}": True for i in range(65)}},
    ):
        response = await client.put("/api/me/preferences", json=body)
        assert response.status_code == 422, body


async def test_preferences_need_a_login_and_the_page_origin(client: AsyncClient) -> None:
    assert (await client.get("/api/me/preferences")).status_code == 401
    body: dict[str, dict[str, bool]] = {"features": {}}
    assert (await client.put("/api/me/preferences", json=body)).status_code == 401
    del client.headers["Origin"]
    assert (await client.put("/api/me/preferences", json=body)).status_code == 403
