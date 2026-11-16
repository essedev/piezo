"""Tokens on real Postgres: code exchange, replays, refresh rotation, revocation cascade,
retired clients, deactivated users, resource binding, expiry by the application's clock, and
the verification /mcp uses."""

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient, Response
from mcp.server.auth.middleware.bearer_auth import BearerAuthBackend
from pydantic import AnyHttpUrl
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.oauth.authorization import AuthorizeParams, approve, start_authorization
from app.oauth.client_metadata import validate
from app.oauth.clients import register_client
from app.oauth.credentials import hash_secret
from app.oauth.models import OAuthClient, OAuthGrant, OAuthToken
from app.oauth.resource import (
    PiezoTokenVerifier,
    insufficient_scope_challenge,
    insufficient_scope_response,
    missing_scopes,
    unauthorized_challenge,
    unauthorized_response,
    verify_access_token,
)
from app.oauth.tokens import ACCESS_LIFETIME, REFRESH_LIFETIME, exchange_code
from app.users.service import deactivate_user
from tests.oauth_flow import (
    REDIRECT,
    RESOURCE,
    approved_code,
    connect,
    exchange,
    new_pkce,
    new_user,
    query,
    register,
    token,
)


async def verify(session: AsyncSession, access: str, now: datetime | None = None) -> bool:
    return await verify_access_token(session, access, RESOURCE, now) is not None


async def refresh(
    client: AsyncClient, client_id: str, refresh_token: str, **extra: str
) -> Response:
    form = {"grant_type": "refresh_token", "refresh_token": refresh_token, "client_id": client_id}
    return await token(client, **{**form, **extra})


async def test_code_exchange_issues_bound_tokens(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id, tokens, user = await connect(client, session)
    assert tokens["token_type"] == "Bearer"
    assert tokens["expires_in"] == ACCESS_LIFETIME.total_seconds()
    assert tokens["scope"] == "patch:read patch:write"
    context = await verify_access_token(session, tokens["access_token"], RESOURCE)
    assert context is not None
    assert (context.user_id, context.client_id) == (user.id, client_id)
    assert context.client_name == "Test client"
    assert context.scopes == {"patch:read", "patch:write"}
    # Only hashes are stored.
    stored = await session.scalar(
        select(OAuthToken).where(OAuthToken.token_hash == hash_secret(tokens["refresh_token"]))
    )
    assert stored is not None
    assert stored.expires_at - stored.created_at > REFRESH_LIFETIME - timedelta(minutes=1)
    assert stored.resource == RESOURCE


async def test_pkce_verifier_must_match(client: AsyncClient, session: AsyncSession) -> None:
    client_id = await register(client)
    pkce = new_pkce()
    code, _ = await approved_code(client, session, client_id, pkce)
    wrong = await exchange(client, client_id, code, new_pkce())
    assert wrong.json()["error"] == "invalid_grant"
    missing = await exchange(client, client_id, code, pkce, code_verifier="")
    assert missing.json()["error"] == "invalid_request"
    # A failed verifier does not burn the code for its rightful owner.
    assert (await exchange(client, client_id, code, pkce)).status_code == 200


async def test_code_reuse_revokes_what_it_produced(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id = await register(client)
    pkce = new_pkce()
    code, _ = await approved_code(client, session, client_id, pkce)
    first = (await exchange(client, client_id, code, pkce)).json()
    assert await verify(session, first["access_token"])
    replay = await exchange(client, client_id, code, pkce)
    assert replay.status_code == 400
    assert replay.json()["error"] == "invalid_grant"
    assert not await verify(session, first["access_token"])
    assert (await refresh(client, client_id, first["refresh_token"])).status_code == 400


async def test_code_belongs_to_its_client(client: AsyncClient, session: AsyncSession) -> None:
    client_id = await register(client)
    other = await register(client)
    pkce = new_pkce()
    code, _ = await approved_code(client, session, client_id, pkce)
    stolen = await exchange(client, other, code, pkce)
    assert stolen.json()["error"] == "invalid_grant"


async def test_code_expires_by_the_application_clock(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id = await register(client)
    pkce = new_pkce()
    code, _ = await approved_code(client, session, client_id, pkce)
    await session.execute(
        update(OAuthToken)
        .where(OAuthToken.token_hash == hash_secret(code))
        .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    assert (await exchange(client, client_id, code, pkce)).json()["error"] == "invalid_grant"


async def test_resource_differs_at_the_token_endpoint(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id = await register(client)
    pkce = new_pkce()
    code, _ = await approved_code(client, session, client_id, pkce)
    other = await exchange(client, client_id, code, pkce, resource="https://other.example/mcp")
    assert other.json()["error"] == "invalid_target"


async def test_refresh_rotates_both_tokens(client: AsyncClient, session: AsyncSession) -> None:
    client_id, first, _ = await connect(client, session)
    second = (await refresh(client, client_id, first["refresh_token"])).json()
    assert second["refresh_token"] != first["refresh_token"]
    assert second["access_token"] != first["access_token"]
    assert await verify(session, second["access_token"])
    # The previous access token ends with the rotation.
    assert not await verify(session, first["access_token"])


async def test_refresh_reuse_revokes_the_grant(client: AsyncClient, session: AsyncSession) -> None:
    client_id, first, _ = await connect(client, session)
    second = (await refresh(client, client_id, first["refresh_token"])).json()
    replay = await refresh(client, client_id, first["refresh_token"])
    assert replay.json()["error"] == "invalid_grant"
    # Whoever held the rotated token, the live pair is gone too.
    assert not await verify(session, second["access_token"])
    assert (await refresh(client, client_id, second["refresh_token"])).status_code == 400


async def test_refresh_can_only_narrow(client: AsyncClient, session: AsyncSession) -> None:
    client_id, first, _ = await connect(client, session, scopes=["patch:read"])
    widened = await refresh(client, client_id, first["refresh_token"], scope="patch:write")
    assert widened.json()["error"] == "invalid_scope"

    client_id, first, _ = await connect(client, session)
    narrowed = (await refresh(client, client_id, first["refresh_token"], scope="patch:read")).json()
    assert narrowed["scope"] == "patch:read"
    context = await verify_access_token(session, narrowed["access_token"], RESOURCE)
    assert context is not None and context.scopes == {"patch:read"}
    # The narrowing sticks: the next refresh cannot get write back.
    back = await refresh(client, client_id, narrowed["refresh_token"], scope="patch:write")
    assert back.json()["error"] == "invalid_scope"


async def test_refresh_keeps_the_resource(client: AsyncClient, session: AsyncSession) -> None:
    client_id, first, _ = await connect(client, session)
    other = await refresh(
        client, client_id, first["refresh_token"], resource="https://other.example/mcp"
    )
    assert other.json()["error"] == "invalid_target"


async def test_revoke_endpoint_revokes_the_whole_grant(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id, tokens, _ = await connect(client, session)
    response = await client.post(
        "/revoke", data={"token": tokens["access_token"], "client_id": client_id}
    )
    assert response.status_code == 200
    assert not await verify(session, tokens["access_token"])
    assert (await refresh(client, client_id, tokens["refresh_token"])).status_code == 400
    # Unknown tokens are fine (RFC 7009).
    unknown = await client.post("/revoke", data={"token": "nope", "client_id": client_id})
    assert unknown.status_code == 200


async def test_revoke_ignores_another_clients_token(
    client: AsyncClient, session: AsyncSession
) -> None:
    _, tokens, _ = await connect(client, session)
    other = await register(client)
    await client.post("/revoke", data={"token": tokens["refresh_token"], "client_id": other})
    assert await verify(session, tokens["access_token"])


async def test_page_lists_and_revokes_connected_clients(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id, tokens, _ = await connect(client, session)
    listed = (await client.get("/api/oauth/grants")).json()
    assert [(g["client_id"], g["scopes"]) for g in listed] == [
        (client_id, ["patch:read", "patch:write"])
    ]
    revoked = await client.post(f"/api/oauth/grants/{listed[0]['grant_id']}/revoke", json={})
    assert revoked.status_code == 204
    assert (await client.get("/api/oauth/grants")).json() == []
    assert not await verify(session, tokens["access_token"])
    assert (await refresh(client, client_id, tokens["refresh_token"])).status_code == 400
    again = await client.post(f"/api/oauth/grants/{listed[0]['grant_id']}/revoke", json={})
    assert again.status_code == 404


async def test_retired_client_loses_access(client: AsyncClient, session: AsyncSession) -> None:
    client_id, tokens, _ = await connect(client, session)
    await session.execute(
        update(OAuthClient)
        .where(OAuthClient.client_id == client_id)
        .values(deleted_at=datetime.now(UTC))
    )
    assert not await verify(session, tokens["access_token"])
    assert (await refresh(client, client_id, tokens["refresh_token"])).status_code == 400
    assert (await client.get("/api/oauth/grants")).json() == []


async def test_deactivated_user_gets_401_and_loses_grants(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id, tokens, user = await connect(client, session)
    # A token still valid but its user deactivated by hand: the resource checks the user.
    await session.execute(
        update(type(user)).where(type(user).id == user.id).values(deleted_at=datetime.now(UTC))
    )
    assert not await verify(session, tokens["access_token"])
    await session.execute(
        update(type(user)).where(type(user).id == user.id).values(deleted_at=None)
    )
    assert await verify(session, tokens["access_token"])

    await deactivate_user(session, user.email, datetime.now(UTC))
    grant = await session.scalar(select(OAuthGrant).where(OAuthGrant.user_id == user.id))
    assert grant is not None and grant.revoked_at is not None
    assert (await refresh(client, client_id, tokens["refresh_token"])).status_code == 400


async def test_access_token_expires_by_the_application_clock(
    client: AsyncClient, session: AsyncSession
) -> None:
    _, tokens, _ = await connect(client, session)
    now = datetime.now(UTC)
    # The database's now() is the start of this transaction: only the clock passed in counts.
    assert await verify(
        session, tokens["access_token"], now + ACCESS_LIFETIME - timedelta(minutes=1)
    )
    assert not await verify(session, tokens["access_token"], now + ACCESS_LIFETIME)


async def test_token_for_another_resource_is_refused(
    client: AsyncClient, session: AsyncSession
) -> None:
    _, tokens, _ = await connect(client, session)
    for resource in ("https://other.example/mcp", RESOURCE + "/", "http://localhost:4690"):
        assert await verify_access_token(session, tokens["access_token"], resource) is None
    # A refresh token is never an access token.
    assert await verify_access_token(session, tokens["refresh_token"], RESOURCE) is None


async def test_missing_scopes_and_challenges(client: AsyncClient, session: AsyncSession) -> None:
    _, tokens, _ = await connect(client, session, scopes=["patch:read"])
    context = await verify_access_token(session, tokens["access_token"], RESOURCE)
    assert context is not None
    assert missing_scopes(context, ["patch:read"]) == []
    assert missing_scopes(context, ["patch:write"]) == ["patch:write"]
    metadata = 'resource_metadata="http://localhost:4690/.well-known/oauth-protected-resource/mcp"'
    assert unauthorized_challenge() == f'Bearer {metadata}, scope="patch:read patch:write"'
    assert 'error="invalid_token"' in unauthorized_challenge("invalid_token")
    # Every scope the operation needs, in one challenge.
    challenge = insufficient_scope_challenge(["patch:write"])
    assert 'error="insufficient_scope"' in challenge
    assert 'scope="patch:read patch:write"' in challenge
    assert metadata in challenge
    assert unauthorized_response(token_presented=False).status_code == 401
    forbidden = insufficient_scope_response(["patch:write"])
    assert forbidden.status_code == 403
    assert forbidden.headers["www-authenticate"] == challenge


@pytest.fixture
def sessions(db_engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    # The verifier opens its own sessions: these rows are committed for real.
    return async_sessionmaker(db_engine, expire_on_commit=False)


async def test_sdk_token_verifier(sessions: async_sessionmaker[AsyncSession]) -> None:
    now = datetime.now(UTC)
    pkce = new_pkce()
    async with sessions() as session:
        user = await new_user(session)
        metadata = validate({"client_name": "SDK", "redirect_uris": [REDIRECT]})
        oauth_client = await register_client(session, metadata, now)
        params = AuthorizeParams(
            "code", oauth_client.client_id, REDIRECT, None, None, pkce.challenge, "S256", RESOURCE
        )
        request_id = await start_authorization(session, params, now)
        code = query(await approve(session, request_id, user.id, ["patch:read"], now))["code"]
        issued = await exchange_code(
            session,
            code=code,
            client_id=oauth_client.client_id,
            redirect_uri=REDIRECT,
            code_verifier=pkce.verifier,
            resource=None,
            now=now,
        )
        await session.commit()
    verifier = PiezoTokenVerifier(sessions)
    try:
        access = await verifier.verify_token(issued.access_token)
        assert access is not None
        assert (access.client_id, access.subject, access.resource, access.scopes) == (
            oauth_client.client_id,
            str(user.id),
            RESOURCE,
            ["patch:read"],
        )
        assert access.context.oauth_client_id == oauth_client.id
        # The SDK's own audience check agrees with ours.
        backend = BearerAuthBackend(verifier, resource_server_url=AnyHttpUrl(RESOURCE))
        assert backend._issued_for_this_resource(access.resource)
        assert await verifier.verify_token("nope") is None
    finally:
        async with sessions() as session:
            await deactivate_user(session, user.email, datetime.now(UTC))
            await session.commit()


async def test_token_endpoint_bodies_are_capped(client: AsyncClient) -> None:
    huge = await client.post("/token", data={"grant_type": "x" * (64 * 1024)})
    assert huge.status_code == 413
    # The cap answers before any handler, and still with the CORS header browser clients need.
    assert huge.headers["access-control-allow-origin"] == "*"


async def test_token_endpoint_wants_a_form(client: AsyncClient) -> None:
    response = await client.post("/token", json={"grant_type": "authorization_code"})
    assert response.json()["error"] == "invalid_request"
    assert response.headers["cache-control"] == "no-store"
    unsupported = await token(client, grant_type="password", client_id="x")
    assert unsupported.json()["error"] == "unsupported_grant_type"
