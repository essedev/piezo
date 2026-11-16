"""Client ID Metadata Documents: the fetch hardening and the flow of a client identified by URL.

The network is never touched: `resolve_host` (the isolated DNS lookup) and `open_transport`
are replaced. The transport is a mock of the client's web server, labeled as such.
"""

import asyncio
import json
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.oauth import cimd
from app.oauth.models import OAuthClient
from tests.oauth_flow import (
    REDIRECT,
    approved_code,
    authorize,
    consent_request_id,
    exchange,
    new_pkce,
    query,
)

CLIENT_ID = "https://client.example/oauth/metadata.json"
PUBLIC_IP = "93.184.215.14"

Handler = Callable[[httpx.Request], httpx.Response]


def serve(
    body: Any = None, status: int = 200, headers: dict[str, str] | None = None
) -> httpx.Response:
    """A streamed response like a real server's, without Content-Length (chunked)."""
    content = body if isinstance(body, bytes) else json.dumps(body).encode()
    return httpx.Response(status, headers=headers, stream=httpx.ByteStream(content))


def document(**overrides: Any) -> dict[str, Any]:
    return {
        "client_id": CLIENT_ID,
        "client_name": "Example Client",
        "redirect_uris": [REDIRECT],
        "logo_uri": "https://client.example/logo.png",
        "token_endpoint_auth_method": "none",
        **overrides,
    }


class FakeNetwork:
    """The isolated resolver and a mock web server for the client's document."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.addresses = [PUBLIC_IP]
        self.requests: list[httpx.Request] = []
        self.lookups: list[str] = []
        self.handler: Handler = lambda _: serve(document())

        async def resolve(host: str, port: int) -> list[str]:
            self.lookups.append(host)
            return self.addresses

        def record(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            return self.handler(request)

        monkeypatch.setattr(cimd, "resolve_host", resolve)
        monkeypatch.setattr(cimd, "open_transport", lambda: httpx.MockTransport(record))


@pytest.fixture
def network(monkeypatch: pytest.MonkeyPatch) -> FakeNetwork:
    return FakeNetwork(monkeypatch)


async def test_document_is_fetched_from_the_resolved_address(network: FakeNetwork) -> None:
    fetched = await cimd.fetch_metadata_document(CLIENT_ID)
    assert fetched.metadata["client_name"] == "Example Client"
    request = network.requests[0]
    # Connected to the address that was checked, never resolved again (DNS rebinding).
    assert request.url.host == PUBLIC_IP
    assert request.headers["host"] == "client.example"
    assert request.extensions["sni_hostname"] == "client.example"
    assert request.url.path == "/oauth/metadata.json"


@pytest.mark.parametrize(
    "addresses",
    [
        ["127.0.0.1"],
        ["10.0.0.5"],
        ["192.168.1.1"],
        ["169.254.169.254"],  # cloud metadata endpoint
        ["100.64.0.1"],  # carrier-grade NAT
        ["::1"],
        ["fd00::1"],
        ["::ffff:127.0.0.1"],
        [PUBLIC_IP, "10.0.0.5"],  # one private answer is enough to refuse
        [],
    ],
)
async def test_private_addresses_are_refused(network: FakeNetwork, addresses: list[str]) -> None:
    network.addresses = addresses
    with pytest.raises(cimd.MetadataDocumentError, match="public"):
        await cimd.fetch_metadata_document(CLIENT_ID)
    assert network.requests == []


async def test_redirects_are_not_followed(network: FakeNetwork) -> None:
    network.handler = lambda _: serve(b"", 302, {"Location": "http://10.0.0.1/"})
    with pytest.raises(cimd.MetadataDocumentError, match="302"):
        await cimd.fetch_metadata_document(CLIENT_ID)
    assert len(network.requests) == 1


async def test_large_documents_are_refused(network: FakeNetwork) -> None:
    padding = "x" * cimd.MAX_DOCUMENT_BYTES
    # Counted while streaming, and refused at once when the length is declared.
    network.handler = lambda _: serve(document(client_uri=padding))
    with pytest.raises(cimd.MetadataDocumentError, match="64 KiB"):
        await cimd.fetch_metadata_document(CLIENT_ID)
    declared = {"Content-Length": str(cimd.MAX_DOCUMENT_BYTES + 1)}
    network.handler = lambda _: serve(b"{}", headers=declared)
    with pytest.raises(cimd.MetadataDocumentError, match="64 KiB"):
        await cimd.fetch_metadata_document(CLIENT_ID)


async def test_compressed_documents_are_refused(network: FakeNetwork) -> None:
    body = json.dumps(document()).encode()
    network.handler = lambda _: serve(body, headers={"Content-Encoding": "gzip"})
    with pytest.raises(cimd.MetadataDocumentError, match="compressed"):
        await cimd.fetch_metadata_document(CLIENT_ID)


async def test_slow_documents_time_out(
    network: FakeNetwork, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(cimd, "FETCH_TIMEOUT", 0.05)

    async def slow(host: str, port: int) -> list[str]:
        await asyncio.sleep(1)
        return [PUBLIC_IP]

    # The deadline covers the DNS lookup too.
    monkeypatch.setattr(cimd, "resolve_host", slow)
    with pytest.raises(cimd.MetadataDocumentError, match="in time"):
        await cimd.fetch_metadata_document(CLIENT_ID)


@pytest.mark.parametrize(
    "body",
    [
        document(client_id="https://client.example/other.json"),
        document(client_secret="s3cret"),
        document(token_endpoint_auth_method="client_secret_basic"),
        document(redirect_uris=["myapp://callback"]),
        ["not", "an", "object"],
    ],
)
async def test_invalid_documents_are_refused(network: FakeNetwork, body: Any) -> None:
    network.handler = lambda _: serve(body)
    with pytest.raises(cimd.MetadataDocumentError):
        await cimd.fetch_metadata_document(CLIENT_ID)


@pytest.mark.parametrize(
    ("cache_control", "lifetime"),
    [
        (None, cimd.DEFAULT_CACHE),
        ("max-age=300", timedelta(minutes=5)),
        ("public, max-age=86400", cimd.MAX_CACHE),
        ("no-store", timedelta(0)),
    ],
)
def test_cache_lifetime(cache_control: str | None, lifetime: timedelta) -> None:
    assert cimd.cache_lifetime(cache_control) == lifetime


@pytest.mark.parametrize(
    "client_id",
    [
        "https://client.example",
        "https://client.example/",
        "https://user@client.example/doc.json",
        "https://client.example/a/../doc.json",
        "https://client.example/doc.json#frag",
    ],
)
async def test_bad_client_id_urls_are_never_fetched(
    client: AsyncClient, network: FakeNetwork, client_id: str
) -> None:
    response = await authorize(client, client_id, new_pkce())
    assert response.headers["location"] == "/consent?error=invalid_client"
    assert network.lookups == []


async def test_metadata_document_client_flow(
    client: AsyncClient, session: AsyncSession, network: FakeNetwork
) -> None:
    pkce = new_pkce()
    request_id = consent_request_id(await authorize(client, CLIENT_ID, pkce))
    code, _ = await approved_code(client, session, CLIENT_ID, pkce)
    shown_after = await client.get(f"/api/oauth/requests/{request_id}")
    assert shown_after.status_code == 200
    body = shown_after.json()
    assert (body["client_name"], body["registration"]) == ("Example Client", "metadata_document")
    assert body["logo_uri"] == "https://client.example/logo.png"
    tokens = await exchange(client, CLIENT_ID, code, pkce)
    assert tokens.status_code == 200, tokens.text
    # Two authorizations within the cache lifetime: one fetch.
    assert len(network.requests) == 1


async def test_stale_copy_is_fetched_again(
    client: AsyncClient, session: AsyncSession, network: FakeNetwork
) -> None:
    consent_request_id(await authorize(client, CLIENT_ID, new_pkce()))
    network.handler = lambda _: serve(document(redirect_uris=["https://client.example/cb"]))
    await session.execute(
        update(OAuthClient)
        .where(OAuthClient.client_id == CLIENT_ID)
        .values(metadata_expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    # The new copy no longer lists the loopback redirect.
    response = await authorize(client, CLIENT_ID, new_pkce())
    assert response.headers["location"] == "/consent?error=invalid_redirect_uri"
    rows = list(
        await session.scalars(select(OAuthClient).where(OAuthClient.client_id == CLIENT_ID))
    )
    assert len(rows) == 1
    assert rows[0].metadata_["redirect_uris"] == ["https://client.example/cb"]


async def test_unreachable_document_shows_an_error(
    client: AsyncClient, network: FakeNetwork
) -> None:
    network.handler = lambda _: serve(b"not found", 404)
    response = await authorize(client, CLIENT_ID, new_pkce())
    assert response.headers["location"] == "/consent?error=invalid_client"


async def test_document_without_scope_allows_every_scope(
    client: AsyncClient, session: AsyncSession, network: FakeNetwork
) -> None:
    code, _ = await approved_code(client, session, CLIENT_ID, pkce := new_pkce())
    tokens = (await exchange(client, CLIENT_ID, code, pkce)).json()
    assert tokens["scope"] == "patch:read patch:write"


async def test_document_with_other_scopes_fails_with_invalid_scope(
    client: AsyncClient, network: FakeNetwork
) -> None:
    network.handler = lambda _: serve(document(scope="openid profile"))
    response = await authorize(client, CLIENT_ID, new_pkce())
    assert query(response.headers["location"])["error"] == "invalid_scope"
