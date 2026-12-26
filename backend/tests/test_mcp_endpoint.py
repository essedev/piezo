"""/mcp as HTTP: the 401 and 403 challenges, the resource binding, the path, allowed hosts,
CORS, strict tool schemas, and the official SDK client in both protocol eras.

Tokens come from the real OAuth flow; the database is the real one, committed.
"""

import json
from typing import Any

import httpx2
import pytest
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.mcp.server import WRITE_TOOLS
from app.oauth.credentials import hash_secret
from app.oauth.models import OAuthToken
from tests.mcp_support import access_token, browser, call_tool, envelope, headers, mcp_app, rpc
from tests.oauth_flow import ISSUER, RESOURCE

METADATA = 'resource_metadata="http://localhost:4690/.well-known/oauth-protected-resource/mcp"'


@pytest.fixture
def sessions(db_engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(db_engine, expire_on_commit=False)


async def test_without_a_valid_token_the_answer_is_401_with_the_challenge(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        missing = await rpc(client, None, "tools/list")
        assert missing.status_code == 401
        challenge = missing.headers["www-authenticate"]
        assert challenge.startswith("Bearer ")
        assert METADATA in challenge
        assert 'scope="patch:read patch:write"' in challenge
        assert "error=" not in challenge

        forged = await rpc(client, "not-a-token", "tools/list")
        assert forged.status_code == 401
        assert 'error="invalid_token"' in forged.headers["www-authenticate"]
        assert METADATA in forged.headers["www-authenticate"]


async def test_a_token_for_another_resource_is_refused(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        assert (await rpc(client, token, "tools/list")).status_code == 200
        async with sessions() as session:
            await session.execute(
                update(OAuthToken)
                .where(OAuthToken.token_hash == hash_secret(token))
                .values(resource="https://other.example/mcp")
            )
            await session.commit()
        refused = await rpc(client, token, "tools/list")
        assert refused.status_code == 401
        assert 'error="invalid_token"' in refused.headers["www-authenticate"]


async def test_a_read_only_token_reads_and_gets_403_on_every_write_tool(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read"])
        failed, patch = await call_tool(client, token, "get_patch")
        assert not failed and patch["patch"] is None
        for name in sorted(WRITE_TOOLS):
            response = await rpc(client, token, "tools/call", {"name": name, "arguments": {}})
            assert response.status_code == 403, name
            challenge = response.headers["www-authenticate"]
            assert 'error="insufficient_scope"' in challenge
            # Every scope the call needs, at once.
            assert 'scope="patch:read patch:write"' in challenge
            assert METADATA in challenge
            assert response.json()["error"] == "insufficient_scope"
        # A batch that hides a write among reads gets the same answer.
        batch = [envelope("tools/list"), envelope("tools/call", {"name": "undo", "arguments": {}})]
        hidden = await client.post(
            "/mcp", content=json.dumps(batch), headers=headers(token, "tools/list")
        )
        assert hidden.status_code == 403


async def test_mcp_answers_on_the_exact_path_and_redirects_the_slash_with_307(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        assert (await rpc(client, token, "tools/list")).status_code == 200
        body = json.dumps(envelope("tools/list"))
        slash = await client.post("/mcp/", content=body, headers=headers(token, "tools/list"))
        # 307 keeps the POST a POST; 301 and 302 would turn it into a GET.
        assert slash.status_code == 307
        assert slash.headers["location"] == RESOURCE


@pytest.mark.parametrize(
    ("host", "allowed"),
    [
        ("localhost:4690", True),
        ("localhost", True),
        # A proxy that sends the port explicitly: host:* must be in the list.
        ("localhost:443", True),
        ("evil.example", False),
        ("evil.example:4690", False),
        ("localhost.evil.example", False),
    ],
)
async def test_dns_rebinding_protection_checks_the_host(
    sessions: async_sessionmaker[AsyncSession], host: str, allowed: bool
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        response = await client.post(
            "/mcp",
            content=json.dumps(envelope("tools/list")),
            headers={**headers(None, "tools/list"), "Host": host},
        )
        # Allowed hosts reach the token check; the others never get that far.
        assert response.status_code == (401 if allowed else 421)


async def test_origins_are_checked_and_inspector_gets_cors(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        evil = await client.post(
            "/mcp",
            content=json.dumps(envelope("tools/list")),
            headers={**headers(token, "tools/list"), "Origin": "https://evil.example"},
        )
        assert evil.status_code == 403

        inspector = "http://localhost:6274"
        preflight = await client.options(
            "/mcp",
            headers={
                "Origin": inspector,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization, mcp-param-module_type",
            },
        )
        assert preflight.status_code == 204
        assert preflight.headers["access-control-allow-origin"] == "*"
        assert "POST" in preflight.headers["access-control-allow-methods"]
        allowed = preflight.headers["access-control-allow-headers"]
        assert allowed == "authorization, mcp-param-module_type"

        unauthorized = await client.post(
            "/mcp",
            content=json.dumps(envelope("tools/list")),
            headers={**headers(None, "tools/list"), "Origin": inspector},
        )
        assert unauthorized.status_code == 401
        exposed = unauthorized.headers["access-control-expose-headers"]
        assert "WWW-Authenticate" in exposed and "MCP-Protocol-Version" in exposed
        ok = await client.post(
            "/mcp",
            content=json.dumps(envelope("tools/list")),
            headers={**headers(token, "tools/list"), "Origin": inspector},
        )
        assert ok.status_code == 200


def _objects(schema: Any) -> list[dict[str, Any]]:
    """Every object schema inside a JSON schema, $defs included."""
    found: list[dict[str, Any]] = []
    if isinstance(schema, dict):
        if schema.get("type") == "object" and "properties" in schema:
            found.append(schema)
        for value in schema.values():
            found += _objects(value)
    elif isinstance(schema, list):
        for value in schema:
            found += _objects(value)
    return found


async def test_tool_schemas_refuse_unknown_arguments(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        listed = (await rpc(client, token, "tools/list")).json()["result"]["tools"]
        names = {tool["name"] for tool in listed}
        assert names == {
            "get_catalog",
            "get_patch",
            "get_study_page",
            "get_history",
            "apply_operations",
            "add_module",
            "undo",
            "redo",
            "play_test_note",
            "get_session",
            "check_patch",
            "list_patches",
            "arrange",
            "open_patch",
            "save_patch",
            "move_patches",
            "render_patch",
            "render_audio",
            "list_moments",
            "get_moment",
            "search_moments",
            "list_songs",
            "get_song",
            "list_example_songs",
            "get_example_song",
            "copy_example_song",
            "search_songs",
            "list_rounds",
            "get_round",
            "fit_tempo",
            "start_round",
            "discard_draft",
            "render_song",
            "get_song_render",
            "create_song",
            "update_song",
            "set_tracks",
            "restore_song",
            "remove_track",
            "delete_song",
            "list_voices",
            "get_voice",
            "add_voice",
            "refresh_voice",
            "save_voice",
        }
        for tool in listed:
            schema = tool["inputSchema"]
            assert schema["additionalProperties"] is False, tool["name"]
            for nested in _objects(schema):
                assert nested.get("additionalProperties") is False, (tool["name"], nested)
            assert tool["description"], tool["name"]
        operations = next(t for t in listed if t["name"] == "apply_operations")
        connect = operations["inputSchema"]["$defs"]["Connect"]
        assert connect["required"][0] == "op"

        failed, text = await call_tool(client, token, "get_patch", {"verbose": True})
        assert failed
        assert "verbose" in text and "Extra inputs are not permitted" in text
        failed, text = await call_tool(
            client, token, "add_module", {"module_type": "osc", "positon": {"x": 0, "y": 0}}
        )
        assert failed and "positon" in text
        failed, text = await call_tool(
            client,
            token,
            "apply_operations",
            {"operations": [{"op": "set_param", "module": "a", "param": "b", "value": 1, "x": 2}]},
        )
        assert failed and "Extra inputs are not permitted" in text


async def test_bodies_above_the_limit_are_refused(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions)
        huge = envelope("tools/list", {"padding": "x" * (1024 * 1024)})
        response = await client.post(
            "/mcp", content=json.dumps(huge), headers=headers(token, "tools/list")
        )
        assert response.status_code == 413


@pytest.mark.parametrize("mode", ["auto", "legacy"])
async def test_the_official_sdk_client_connects_in_both_protocol_eras(
    sessions: async_sessionmaker[AsyncSession], mode: str
) -> None:
    """auto speaks 2026-07-28; legacy is the initialize handshake of older clients."""
    async with mcp_app(sessions) as app:
        token, _ = await access_token(app, sessions)
        http = httpx2.AsyncClient(
            transport=httpx2.ASGITransport(app=app),
            base_url=ISSUER,
            headers={"Authorization": f"Bearer {token}"},
        )
        transport = streamable_http_client(RESOURCE, http_client=http)
        async with http, Client(transport, mode=mode) as mcp:
            assert mcp.instructions is not None
            assert "live patch" in mcp.instructions
            tools = await mcp.list_tools()
            assert "add_module" in {tool.name for tool in tools.tools}
            result = await mcp.call_tool("add_module", {"module_type": "osc"})
            assert not result.is_error
            added = json.loads(result.content[0].text)  # type: ignore[union-attr]
            assert added["module_id"] == "cristallo-1"
