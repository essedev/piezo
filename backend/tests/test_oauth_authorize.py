"""The authorization server up to the code, on real Postgres: discovery, /authorize, consent,
dynamic registration, issuer exactness, loopback ports, scopes, resource, rate limit."""

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.oauth import throttle
from app.oauth.models import OAuthClient, OAuthRequest
from tests.oauth_flow import (
    ISSUER,
    REDIRECT,
    RESOURCE,
    approved_code,
    authorize,
    consent_request_id,
    exchange,
    new_pkce,
    new_user,
    query,
    register,
)
from tests.test_auth import log_in


async def test_authorization_server_metadata(client: AsyncClient) -> None:
    response = await client.get("/.well-known/oauth-authorization-server")
    assert response.status_code == 200
    metadata = response.json()
    assert metadata["issuer"] == ISSUER
    assert metadata["authorization_endpoint"] == ISSUER + "/authorize"
    assert metadata["token_endpoint"] == ISSUER + "/token"
    assert metadata["revocation_endpoint"] == ISSUER + "/revoke"
    assert metadata["registration_endpoint"] == ISSUER + "/register"
    assert metadata["code_challenge_methods_supported"] == ["S256"]
    assert metadata["scopes_supported"] == ["patch:read", "patch:write"]
    assert metadata["client_id_metadata_document_supported"] is True
    assert metadata["authorization_response_iss_parameter_supported"] is True


async def test_claude_code_needs_none_among_auth_methods(client: AsyncClient) -> None:
    # Without "none" Claude Code ignores metadata documents and falls back to registration.
    metadata = (await client.get("/.well-known/oauth-authorization-server")).json()
    assert metadata["token_endpoint_auth_methods_supported"] == ["none"]
    assert metadata["revocation_endpoint_auth_methods_supported"] == ["none"]


@pytest.mark.parametrize(
    "path", ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"]
)
async def test_protected_resource_metadata(client: AsyncClient, path: str) -> None:
    # The path-inserted URL first, the root as the fallback clients try next (RFC 9728).
    metadata = (await client.get(path)).json()
    assert metadata["resource"] == RESOURCE
    assert metadata["authorization_servers"] == [ISSUER]
    assert metadata["scopes_supported"] == ["patch:read", "patch:write"]


async def test_mcp_inspector_calls_the_oauth_endpoints_cross_origin(client: AsyncClient) -> None:
    # MCP Inspector runs in a page on another origin and fetches metadata and tokens.
    preflight = await client.options(
        "/token",
        headers={"Origin": "http://localhost:6274", "Access-Control-Request-Method": "POST"},
    )
    assert preflight.status_code == 204
    assert preflight.headers["access-control-allow-origin"] == "*"
    metadata = await client.get("/.well-known/oauth-authorization-server")
    assert metadata.headers["access-control-allow-origin"] == "*"
    # The authorization endpoint is navigated to, never fetched.
    assert "access-control-allow-origin" not in (await client.get("/authorize")).headers


@pytest.mark.parametrize(
    ("configured", "issuer"),
    [
        ("https://piezo.example", "https://piezo.example"),
        ("https://piezo.example/", "https://piezo.example"),
        ("https://Piezo.Example:8443", "https://piezo.example:8443"),
    ],
)
def test_issuer_is_one_exact_string(configured: str, issuer: str) -> None:
    assert Settings(public_url=configured).public_url == issuer


@pytest.mark.parametrize("configured", ["piezo.example", "https://piezo.example/app", "ftp://x.y"])
def test_issuer_with_a_path_is_refused(configured: str) -> None:
    with pytest.raises(ValueError, match="PUBLIC_URL"):
        Settings(public_url=configured)


async def test_issuer_has_no_trailing_slash_anywhere(
    client: AsyncClient, session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A slash added by URL normalization looks like a mix-up attack to the client (RFC 9207).
    monkeypatch.setattr(get_settings(), "public_url", "https://piezo.example")
    metadata = (await client.get("/.well-known/oauth-authorization-server")).json()
    assert metadata["issuer"] == "https://piezo.example"
    resource = (await client.get("/.well-known/oauth-protected-resource/mcp")).json()
    assert resource["authorization_servers"] == ["https://piezo.example"]
    client_id = await register(client)
    response = await authorize(client, client_id, new_pkce(), resource="https://piezo.example/mcp")
    request_id = consent_request_id(response)
    user = await new_user(session)
    await log_in(client, user.email)
    denied = await client.post(f"/api/oauth/requests/{request_id}/deny", json={})
    assert query(denied.json()["redirect_to"])["iss"] == "https://piezo.example"


async def test_consent_approves_with_iss_and_state(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id = await register(client)
    pkce = new_pkce()
    request_id = consent_request_id(await authorize(client, client_id, pkce, scope="patch:write"))
    # The consent page needs the login.
    assert (await client.get(f"/api/oauth/requests/{request_id}")).status_code == 401
    user = await new_user(session)
    await log_in(client, user.email)
    shown = (await client.get(f"/api/oauth/requests/{request_id}")).json()
    assert shown["client_name"] == "Test client"
    assert shown["registration"] == "dynamic"
    assert shown["redirect_host"] == "127.0.0.1:33418"
    assert shown["loopback"] is True
    # write implies read: both are shown, and read cannot be left out.
    assert shown["scopes"] == ["patch:read", "patch:write"]

    approved = await client.post(
        f"/api/oauth/requests/{request_id}/approve", json={"scopes": ["patch:read"]}
    )
    target = approved.json()["redirect_to"]
    assert target.startswith(REDIRECT + "?")
    params = query(target)
    assert params["state"] == "xyz"
    assert params["iss"] == ISSUER
    tokens = (await exchange(client, client_id, params["code"], pkce)).json()
    assert tokens["scope"] == "patch:read"  # restricted on the consent page

    # A request is decided once.
    again = await client.post(f"/api/oauth/requests/{request_id}/approve", json={"scopes": []})
    assert again.status_code == 422
    again = await client.post(
        f"/api/oauth/requests/{request_id}/approve", json={"scopes": ["patch:read"]}
    )
    assert again.status_code == 404


async def test_consent_cannot_add_scopes(client: AsyncClient, session: AsyncSession) -> None:
    client_id = await register(client)
    request_id = consent_request_id(
        await authorize(client, client_id, new_pkce(), scope="patch:read")
    )
    user = await new_user(session)
    await log_in(client, user.email)
    widened = await client.post(
        f"/api/oauth/requests/{request_id}/approve", json={"scopes": ["patch:write"]}
    )
    assert widened.status_code == 422


async def test_consent_needs_the_page_origin(client: AsyncClient, session: AsyncSession) -> None:
    client_id = await register(client)
    request_id = consent_request_id(await authorize(client, client_id, new_pkce()))
    user = await new_user(session)
    await log_in(client, user.email)
    forged = await client.post(
        f"/api/oauth/requests/{request_id}/approve",
        json={"scopes": ["patch:read"]},
        headers={"Origin": "https://evil.example"},
    )
    assert forged.status_code == 403


async def test_deny_sends_access_denied(client: AsyncClient, session: AsyncSession) -> None:
    client_id = await register(client)
    request_id = consent_request_id(await authorize(client, client_id, new_pkce()))
    user = await new_user(session)
    await log_in(client, user.email)
    denied = (await client.post(f"/api/oauth/requests/{request_id}/deny", json={})).json()
    params = query(denied["redirect_to"])
    assert (params["error"], params["state"], params["iss"]) == ("access_denied", "xyz", ISSUER)


async def test_expired_request_is_gone(client: AsyncClient, session: AsyncSession) -> None:
    client_id = await register(client)
    request_id = consent_request_id(await authorize(client, client_id, new_pkce()))
    user = await new_user(session)
    await log_in(client, user.email)
    await session.execute(update(OAuthRequest).values(expires_at=OAuthRequest.created_at))
    assert (await client.get(f"/api/oauth/requests/{request_id}")).status_code == 404


async def test_unknown_client_or_redirect_stays_on_the_page(client: AsyncClient) -> None:
    # Never redirect to a URI that is not registered: the error is shown on the consent page.
    unknown = await authorize(client, "nobody", new_pkce())
    assert unknown.headers["location"] == "/consent?error=invalid_client"
    client_id = await register(client)
    other = await authorize(client, client_id, new_pkce(), redirect_uri="https://evil.example/cb")
    assert other.headers["location"] == "/consent?error=invalid_redirect_uri"


@pytest.mark.parametrize(
    ("params", "error"),
    [
        ({"response_type": "token"}, "unsupported_response_type"),
        ({"code_challenge_method": "plain"}, "invalid_request"),
        ({"code_challenge": "short"}, "invalid_request"),
        ({"scope": "patch:read admin"}, "invalid_scope"),
        ({"resource": "https://other.example/mcp"}, "invalid_target"),
        ({"resource": RESOURCE + "/"}, "invalid_target"),
    ],
)
async def test_bad_requests_go_back_to_the_client(
    client: AsyncClient, params: dict[str, str], error: str
) -> None:
    client_id = await register(client)
    response = await authorize(client, client_id, new_pkce(), **params)
    assert response.status_code == 302
    back = query(response.headers["location"])
    assert (back["error"], back["state"], back["iss"]) == (error, "xyz", ISSUER)


async def test_resource_is_required(client: AsyncClient) -> None:
    client_id = await register(client)
    pkce = new_pkce()
    response = await client.get(
        "/authorize",
        params={
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": REDIRECT,
            "code_challenge": pkce.challenge,
            "code_challenge_method": "S256",
        },
    )
    assert query(response.headers["location"])["error"] == "invalid_target"


async def test_resource_scheme_and_host_case_are_ignored(client: AsyncClient) -> None:
    client_id = await register(client)
    response = await authorize(client, client_id, new_pkce(), resource="HTTP://LOCALHOST:4690/mcp")
    consent_request_id(response)


@pytest.mark.parametrize(
    "presented",
    ["http://127.0.0.1:51234/callback", "http://127.0.0.1/callback"],
)
async def test_claude_code_loopback_port_changes_at_every_run(
    client: AsyncClient, session: AsyncSession, presented: str
) -> None:
    # Terminal clients open a new port each time: on loopback http the port does not count.
    client_id = await register(client)
    pkce = new_pkce()
    code, _ = await approved_code(client, session, client_id, pkce, redirect_uri=presented)
    # The token request repeats the URI as presented, port included.
    assert (await exchange(client, client_id, code, pkce)).status_code == 400
    ok = await exchange(client, client_id, code, pkce, redirect_uri=presented)
    assert ok.status_code == 200, ok.text


@pytest.mark.parametrize(
    "presented",
    [
        "http://localhost:33418/callback",  # another host
        "http://127.0.0.1:33418/callback/",  # another path
        "http://127.0.0.1:33418/callback?x=1",  # another query
        "https://127.0.0.1:33418/callback",  # another scheme
    ],
)
async def test_loopback_only_ignores_the_port(client: AsyncClient, presented: str) -> None:
    client_id = await register(client)
    response = await authorize(client, client_id, new_pkce(), redirect_uri=presented)
    assert response.headers["location"] == "/consent?error=invalid_redirect_uri"


async def test_https_redirect_matches_exactly(client: AsyncClient) -> None:
    client_id = await register(client, ["https://app.example/cb"])
    other_port = await authorize(
        client, client_id, new_pkce(), redirect_uri="https://app.example:8443/cb"
    )
    assert other_port.headers["location"] == "/consent?error=invalid_redirect_uri"
    consent_request_id(
        await authorize(client, client_id, new_pkce(), redirect_uri="https://app.example/cb")
    )


async def test_client_declared_scope_limits_the_request(client: AsyncClient) -> None:
    client_id = await register(client, scope="patch:read")
    too_much = await authorize(client, client_id, new_pkce(), scope="patch:write")
    assert query(too_much.headers["location"])["error"] == "invalid_scope"
    consent_request_id(await authorize(client, client_id, new_pkce()))


async def test_no_declared_scope_means_every_scope(
    client: AsyncClient, session: AsyncSession
) -> None:
    client_id = await register(client)
    request_id = consent_request_id(await authorize(client, client_id, new_pkce()))
    user = await new_user(session)
    await log_in(client, user.email)
    shown = (await client.get(f"/api/oauth/requests/{request_id}")).json()
    assert shown["scopes"] == ["patch:read", "patch:write"]


@pytest.mark.parametrize(
    "redirect_uris",
    [["myapp://callback"], ["http://example.com/cb"], ["https://app.example/cb#x"], []],
)
async def test_registration_refuses_unsafe_redirects(
    client: AsyncClient, redirect_uris: list[str]
) -> None:
    response = await client.post("/register", json={"redirect_uris": redirect_uris})
    assert response.status_code == 400
    assert response.json()["error"] == "invalid_redirect_uri"


async def test_registration_is_public_and_without_secret(client: AsyncClient) -> None:
    response = await client.post(
        "/register",
        json={"redirect_uris": [REDIRECT], "token_endpoint_auth_method": "client_secret_post"},
    )
    assert response.status_code == 400
    response = await client.post("/register", json={"redirect_uris": [REDIRECT]})
    body = response.json()
    assert body["token_endpoint_auth_method"] == "none"
    assert "client_secret" not in body


async def test_dynamic_registration_can_be_turned_off(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "oauth_dynamic_registration", False)
    response = await client.post("/register", json={"redirect_uris": [REDIRECT]})
    assert response.status_code == 404
    metadata = (await client.get("/.well-known/oauth-authorization-server")).json()
    assert "registration_endpoint" not in metadata


async def test_authorize_is_rate_limited_per_ip(client: AsyncClient) -> None:
    limit, window = throttle.LIMITS["authorize"]
    for _ in range(limit):
        response = await authorize(client, "nobody", new_pkce())
        assert response.status_code == 303
    refused = await authorize(client, "nobody", new_pkce())
    assert refused.status_code == 429
    assert 0 < int(refused.headers["Retry-After"]) <= window.total_seconds()


async def test_register_is_rate_limited_per_ip(client: AsyncClient) -> None:
    limit, _ = throttle.LIMITS["register"]
    for _ in range(limit):
        await register(client)
    refused = await client.post("/register", json={"redirect_uris": [REDIRECT]})
    assert refused.status_code == 429


async def test_unused_dynamic_clients_are_retired(
    client: AsyncClient, session: AsyncSession
) -> None:
    stale = await register(client)
    used = await register(client)
    await approved_code(client, session, used, new_pkce())
    await session.execute(
        update(OAuthClient)
        .where(OAuthClient.client_id.in_((stale, used)))
        .values(created_at=OAuthClient.created_at - throttle.RETENTION * 2)
    )
    await register(client)  # every registration retires the unused old ones
    retired = await session.scalars(
        select(OAuthClient.client_id).where(OAuthClient.deleted_at.is_not(None))
    )
    assert stale in set(retired)
    response = await authorize(client, stale, new_pkce())
    assert response.headers["location"] == "/consent?error=invalid_client"
    consent_request_id(await authorize(client, used, new_pkce()))
