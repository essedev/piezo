"""The page login on real Postgres: sessions, throttle, revocation and the CSRF checks."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from argon2 import PasswordHasher
from fastapi import WebSocket
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import throttle
from app.auth.deps import COOKIE_NAME, websocket_user
from app.auth.models import WebSession
from app.auth.sessions import TOUCH_INTERVAL, hash_token
from app.users.models import User
from app.users.service import create_user, deactivate_user

PASSWORD = "correct horse battery"
ORIGIN = "http://localhost:4690"


async def new_user(session: AsyncSession) -> User:
    user = await create_user(session, f"{uuid.uuid4().hex}@example.com", "Ada", PASSWORD)
    await session.commit()
    return user


async def log_in(client: AsyncClient, email: str, password: str = PASSWORD) -> str:
    response = await client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.cookies[COOKIE_NAME]


async def web_session(session: AsyncSession, token: str) -> WebSession:
    row = await session.scalar(select(WebSession).where(WebSession.token_hash == hash_token(token)))
    assert row is not None
    await session.refresh(row)
    return row


async def test_login_opens_a_session(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    response = await client.post(
        "/api/auth/login", json={"email": f"  {user.email.upper()} ", "password": PASSWORD}
    )
    assert response.status_code == 200
    assert response.json() == {
        "id": str(user.id),
        "email": user.email,
        "display_name": "Ada",
    }
    cookie = response.headers["set-cookie"].lower()
    for attribute in ("httponly", "samesite=lax", "path=/", "max-age=2592000"):
        assert attribute in cookie
    assert "secure" not in cookie  # development default
    # Only the hash of the 256-bit token is stored.
    token = response.cookies[COOKIE_NAME]
    assert len(token) >= 43
    assert (await web_session(session, token)).user_id == user.id

    me = await client.get("/api/me")
    assert me.status_code == 200
    assert me.json()["id"] == str(user.id)


async def test_wrong_password_and_unknown_email_look_the_same(
    client: AsyncClient, session: AsyncSession
) -> None:
    user = await new_user(session)
    wrong = await client.post("/api/auth/login", json={"email": user.email, "password": "nope"})
    unknown = await client.post(
        "/api/auth/login", json={"email": "nobody@example.com", "password": PASSWORD}
    )
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    assert COOKIE_NAME not in wrong.cookies
    assert (await client.get("/api/me")).status_code == 401


async def test_failures_per_email_are_throttled(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    for _ in range(throttle.MAX_FAILURES_PER_EMAIL):
        failed = await client.post("/api/auth/login", json={"email": user.email, "password": "x"})
        assert failed.status_code == 401
    # Even the right password is refused while throttled, so the throttle reveals nothing.
    refused = await client.post("/api/auth/login", json={"email": user.email, "password": PASSWORD})
    assert refused.status_code == 429
    assert 0 < int(refused.headers["Retry-After"]) <= throttle.WINDOW.total_seconds()


async def test_a_success_clears_the_email_count(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    for _ in range(throttle.MAX_FAILURES_PER_EMAIL - 1):
        await client.post("/api/auth/login", json={"email": user.email, "password": "x"})
    await log_in(client, user.email)
    for _ in range(throttle.MAX_FAILURES_PER_EMAIL - 1):
        failed = await client.post("/api/auth/login", json={"email": user.email, "password": "x"})
        assert failed.status_code == 401


async def test_failures_per_ip_are_throttled(client: AsyncClient, session: AsyncSession) -> None:
    for i in range(throttle.MAX_FAILURES_PER_IP):
        email = f"guess-{i}@example.com"
        failed = await client.post("/api/auth/login", json={"email": email, "password": "x"})
        assert failed.status_code == 401
    user = await new_user(session)
    refused = await client.post("/api/auth/login", json={"email": user.email, "password": PASSWORD})
    assert refused.status_code == 429
    assert "Retry-After" in refused.headers


async def test_logout_revokes_the_session(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    token = await log_in(client, user.email)
    response = await client.post("/api/auth/logout", json={})
    assert response.status_code == 204
    assert f'{COOKIE_NAME}=""' in response.headers["set-cookie"]
    assert (await web_session(session, token)).revoked_at is not None
    # The old token is dead even if a client kept it.
    client.cookies.set(COOKIE_NAME, token)
    assert (await client.get("/api/me")).status_code == 401


async def test_expired_session_is_refused(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    token = await log_in(client, user.email)
    await session.execute(
        update(WebSession)
        .where(WebSession.token_hash == hash_token(token))
        .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    assert (await client.get("/api/me")).status_code == 401


async def test_expiry_slides_at_most_once_per_interval(
    client: AsyncClient, session: AsyncSession
) -> None:
    user = await new_user(session)
    token = await log_in(client, user.email)
    first = await web_session(session, token)
    fresh = await client.get("/api/me")
    assert "set-cookie" not in fresh.headers  # used right away: no write, no new cookie
    assert (await web_session(session, token)).expires_at == first.expires_at

    stale = datetime.now(UTC) - TOUCH_INTERVAL - timedelta(seconds=1)
    await session.execute(
        update(WebSession)
        .where(WebSession.id == first.id)
        .values(last_seen_at=stale, expires_at=stale + timedelta(days=1))
    )
    touched = await client.get("/api/me")
    assert touched.status_code == 200
    assert COOKIE_NAME in touched.headers["set-cookie"]
    after = await web_session(session, token)
    assert after.last_seen_at > stale
    assert after.expires_at > datetime.now(UTC) + timedelta(days=29)


async def test_deactivated_user_is_logged_out(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    token = await log_in(client, user.email)
    await deactivate_user(session, user.email, datetime.now(UTC))
    assert (await web_session(session, token)).revoked_at is not None
    assert (await client.get("/api/me")).status_code == 401
    refused = await client.post("/api/auth/login", json={"email": user.email, "password": PASSWORD})
    assert refused.status_code == 401


async def test_login_rehashes_old_parameters(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    user.password_hash = PasswordHasher(time_cost=1, memory_cost=8192).hash(PASSWORD)
    old_hash = user.password_hash
    await session.commit()
    await log_in(client, user.email)
    await session.refresh(user)
    assert user.password_hash != old_hash
    assert "m=8192" not in user.password_hash


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": "https://evil.example"},
        {"Origin": ""},
        {"Origin": ORIGIN, "Content-Type": "application/x-www-form-urlencoded"},
        {"Origin": ORIGIN, "Content-Type": "text/plain"},
    ],
)
async def test_unsafe_requests_need_origin_and_json(
    client: AsyncClient, session: AsyncSession, headers: dict[str, str]
) -> None:
    user = await new_user(session)
    body = f'{{"email": "{user.email}", "password": "{PASSWORD}"}}'
    response = await client.post(
        "/api/auth/login",
        content=body,
        headers={"Content-Type": "application/json", **headers},
    )
    assert response.status_code == 403
    assert COOKIE_NAME not in response.cookies


async def test_a_missing_origin_is_refused(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    del client.headers["Origin"]
    response = await client.post(
        "/api/auth/login", json={"email": user.email, "password": PASSWORD}
    )
    assert response.status_code == 403
    # Safe methods carry no Origin requirement.
    assert (await client.get("/api/me")).status_code == 401


def handshake(origin: str | None, token: str | None) -> WebSocket:
    headers = [(b"host", b"localhost:4690")]
    if origin is not None:
        headers.append((b"origin", origin.encode()))
    if token is not None:
        headers.append((b"cookie", f"{COOKIE_NAME}={token}".encode()))
    scope = {"type": "websocket", "path": "/ws", "headers": headers, "query_string": b""}

    async def never() -> dict[str, str]:
        raise AssertionError("the helper reads only the handshake")

    async def ignore(_: object) -> None:
        raise AssertionError("the helper reads only the handshake")

    return WebSocket(scope, never, ignore)


async def test_websocket_user(client: AsyncClient, session: AsyncSession) -> None:
    user = await new_user(session)
    token = await log_in(client, user.email)
    found = await websocket_user(handshake(ORIGIN, token), session)
    assert found is not None and found.id == user.id
    assert await websocket_user(handshake("https://evil.example", token), session) is None
    assert await websocket_user(handshake(None, token), session) is None
    assert await websocket_user(handshake(ORIGIN, None), session) is None
    assert await websocket_user(handshake(ORIGIN, "forged"), session) is None
