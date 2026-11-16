"""Helpers of the OAuth tests: a client that registers, authorizes with PKCE and gets tokens.

Everything goes through the HTTP endpoints, as a real MCP client and the consent page would.
"""

import base64
import hashlib
import secrets
import uuid
from dataclasses import dataclass
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit

from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.users.models import User
from app.users.service import create_user
from tests.test_auth import PASSWORD, log_in

RESOURCE = "http://localhost:4690/mcp"
ISSUER = "http://localhost:4690"
REDIRECT = "http://127.0.0.1:33418/callback"


@dataclass
class Pkce:
    """A PKCE pair (RFC 7636, S256)."""

    verifier: str
    challenge: str


def new_pkce() -> Pkce:
    """A fresh PKCE verifier and its S256 challenge."""
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode()).digest()
    return Pkce(verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode())


async def new_user(session: AsyncSession) -> User:
    """A committed user with the test password."""
    user = await create_user(session, f"{uuid.uuid4().hex}@example.com", "Ada", PASSWORD)
    await session.commit()
    return user


async def register(
    client: AsyncClient, redirect_uris: list[str] | None = None, **extra: Any
) -> str:
    """The client_id of a new dynamic registration."""
    body = {"client_name": "Test client", "redirect_uris": redirect_uris or [REDIRECT], **extra}
    response = await client.post("/register", json=body)
    assert response.status_code == 201, response.text
    client_id: str = response.json()["client_id"]
    return client_id


def query(url: str) -> dict[str, str]:
    """The query parameters of a URL, one value each."""
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


async def authorize(client: AsyncClient, client_id: str, pkce: Pkce, **params: str) -> Response:
    """GET /authorize with sensible defaults, without following the redirect."""
    defaults = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": REDIRECT,
        "code_challenge": pkce.challenge,
        "code_challenge_method": "S256",
        "state": "xyz",
        "resource": RESOURCE,
    }
    return await client.get("/authorize?" + urlencode({**defaults, **params}))


def consent_request_id(response: Response) -> str:
    """The request id of a redirect to the consent page."""
    assert response.status_code == 303, response.text
    location = response.headers["location"]
    assert location.startswith("/consent?"), location
    return query(location)["request"]


async def approved_code(
    client: AsyncClient,
    session: AsyncSession,
    client_id: str,
    pkce: Pkce,
    scopes: list[str] | None = None,
    user: User | None = None,
    **params: str,
) -> tuple[str, User]:
    """An authorization code, after logging in (a new user unless given) and approving."""
    request_id = consent_request_id(await authorize(client, client_id, pkce, **params))
    user = user or await new_user(session)
    await log_in(client, user.email)
    approved = await client.post(
        f"/api/oauth/requests/{request_id}/approve",
        json={"scopes": scopes or ["patch:read", "patch:write"]},
    )
    assert approved.status_code == 200, approved.text
    callback = query(approved.json()["redirect_to"])
    assert callback["iss"] == ISSUER
    return callback["code"], user


async def token(client: AsyncClient, **form: str) -> Response:
    """POST /token with a form body."""
    return await client.post("/token", data=form)


async def exchange(
    client: AsyncClient, client_id: str, code: str, pkce: Pkce, **extra: str
) -> Response:
    """The token response for a code."""
    form = {
        "grant_type": "authorization_code",
        "code": code,
        "client_id": client_id,
        "redirect_uri": REDIRECT,
        "code_verifier": pkce.verifier,
        "resource": RESOURCE,
        **extra,
    }
    return await token(client, **form)


async def connect(
    client: AsyncClient, session: AsyncSession, scopes: list[str] | None = None
) -> tuple[str, dict[str, Any], User]:
    """A registered client with approved tokens: client_id, token response, user."""
    client_id = await register(client)
    pkce = new_pkce()
    code, user = await approved_code(client, session, client_id, pkce, scopes)
    response = await exchange(client, client_id, code, pkce)
    assert response.status_code == 200, response.text
    return client_id, response.json(), user
