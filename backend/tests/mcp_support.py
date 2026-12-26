"""Helpers of the MCP tests: an application on the test database with its MCP server running,
tokens from a real OAuth flow, and raw JSON-RPC calls on the 2026-07-28 protocol.

Everything is committed for real (the endpoint opens its own sessions), under a new user per
token. Requests go to the public origin, because /mcp checks the Host header.
"""

import json
import secrets
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from httpx import AsyncClient, Response
from httpx_ws.transport import ASGIWebSocketTransport
from mcp_types import CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, PROTOCOL_VERSION_META_KEY
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.db import get_session, get_sessionmaker
from app.main import create_app
from app.mcp.server import running
from app.users.models import User
from tests.oauth_flow import ISSUER, approved_code, connect, exchange, new_pkce, register

MODERN = "2026-07-28"


@asynccontextmanager
async def mcp_app(sessions: async_sessionmaker[AsyncSession]) -> AsyncIterator[FastAPI]:
    """A new application on the test database, its MCP session manager running."""
    app = create_app()

    async def session() -> AsyncIterator[AsyncSession]:
        async with sessions() as s:
            yield s

    app.dependency_overrides[get_session] = session
    app.dependency_overrides[get_sessionmaker] = lambda: sessions
    async with running(app):
        yield app


@asynccontextmanager
async def browser(app: FastAPI) -> AsyncIterator[AsyncClient]:
    """A client on the app's public origin, with its own cookie jar and its own address.

    Its page is in Italian: /mcp answers in English all the same.

    The address is random because the OAuth flows of these tests are committed: on one shared
    address they would eat into the per-IP limits that the OAuth tests measure.
    """
    address = f"10.{secrets.randbelow(256)}.{secrets.randbelow(256)}.{secrets.randbelow(256)}"
    transport = ASGIWebSocketTransport(app, client=(address, 50000))
    headers = {"Origin": ISSUER, "X-Piezo-Language": "it"}
    async with AsyncClient(transport=transport, base_url=ISSUER, headers=headers) as client:
        yield client


async def access_token(
    app: FastAPI,
    sessions: async_sessionmaker[AsyncSession],
    scopes: list[str] | None = None,
    user: User | None = None,
) -> tuple[str, User]:
    """An access token of a dynamically registered client ("Test client") for a user."""
    async with browser(app) as client, sessions() as session:
        if user is None:
            _, tokens, user = await connect(client, session, scopes)
        else:
            client_id = await register(client)
            pkce = new_pkce()
            code, _ = await approved_code(client, session, client_id, pkce, scopes, user=user)
            tokens = (await exchange(client, client_id, code, pkce)).json()
    return tokens["access_token"], user


def envelope(method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    """A JSON-RPC request with the per-request fields of the 2026-07-28 protocol."""
    meta = {
        PROTOCOL_VERSION_META_KEY: MODERN,
        CLIENT_CAPABILITIES_META_KEY: {},
        CLIENT_INFO_META_KEY: {"name": "piezo-tests", "version": "1"},
    }
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "method": method,
        "params": {**(params or {}), "_meta": meta},
    }


def headers(token: str | None, method: str, name: str | None = None) -> dict[str, str]:
    """The HTTP headers of a 2026-07-28 request."""
    result = {
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": MODERN,
        "Mcp-Method": method,
    }
    if name is not None:
        result["Mcp-Name"] = name
    if token is not None:
        result["Authorization"] = f"Bearer {token}"
    return result


async def rpc(
    client: AsyncClient, token: str | None, method: str, params: dict[str, Any] | None = None
) -> Response:
    """A raw JSON-RPC POST to /mcp."""
    name = params.get("name") if params and method == "tools/call" else None
    return await client.post(
        "/mcp", content=json.dumps(envelope(method, params)), headers=headers(token, method, name)
    )


async def call_tool(
    client: AsyncClient, token: str, name: str, arguments: dict[str, Any] | None = None
) -> tuple[bool, Any]:
    """Whether a tool call failed, and its result: parsed JSON, or the text when not JSON."""
    response = await rpc(client, token, "tools/call", {"name": name, "arguments": arguments or {}})
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    text = result["content"][0]["text"]
    try:
        data = json.loads(text)
    except ValueError:
        data = text
    return bool(result.get("isError")), data


def key() -> str:
    """A fresh idempotency key."""
    return uuid.uuid4().hex
