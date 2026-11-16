"""The /mcp endpoint: DNS rebinding check, bearer token, scopes, then the SDK's transport.

In this order, before the SDK sees the request:

1. Host and Origin (DNS rebinding protection): 421 or 403 before any token is looked at.
2. The bearer token, verified by app/oauth/resource.py for exactly this resource: 401 with
   `WWW-Authenticate` (resource_metadata and scope) when it is missing or not valid.
3. Scopes: patch:read for anything, patch:write for a tools/call of a write tool, read from
   the JSON-RPC body. A missing one gets 403 insufficient_scope naming every scope needed, so
   the client can ask the user for more (step-up authorization) instead of failing a tool.

The SDK's own auth middleware is not used: its 401 carries no `scope` and its 403 does not
know which tool a request calls. /mcp/ answers 307 towards /mcp, which keeps a POST a POST.
"""

import json
from collections.abc import Iterable
from typing import Any

from mcp.server.auth.middleware.bearer_auth import AuthenticatedUser
from mcp.server.transport_security import TransportSecurityMiddleware
from starlette.requests import Request
from starlette.responses import PlainTextResponse, RedirectResponse, Response
from starlette.types import Message, Receive, Scope, Send

from app.mcp.context import McpCall, serving, sessions_of
from app.mcp.server import MAX_BODY, WRITE_TOOLS, mcp_of, transport_security
from app.oauth import scopes
from app.oauth.resource import (
    insufficient_scope_response,
    missing_scopes,
    sdk_access_token,
    unauthorized_response,
    verify_access_token,
)
from app.oauth.urls import resource


class McpEndpoint:
    """ASGI endpoint of /mcp, mounted on the exact path.

    A class and not a function: Starlette wraps a plain function as a request handler.
    """

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        await _serve(scope, receive, send)


class McpSlashRedirect:
    """ASGI endpoint of /mcp/: 307 to the canonical URL; 301 or 302 would turn a POST into a GET."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        response: Response = RedirectResponse(resource(), status_code=307)
        await response(scope, receive, send)


async def _serve(scope: Scope, receive: Receive, send: Send) -> None:
    request = Request(scope, receive)
    refused = await TransportSecurityMiddleware(transport_security()).validate_request(request)
    if refused is not None:
        await refused(scope, receive, send)
        return
    token = _bearer(request.headers.get("authorization"))
    if token is None:
        await unauthorized_response(token_presented=False)(scope, receive, send)
        return
    async with sessions_of(scope["app"])() as session:
        access = await verify_access_token(session, token, resource())
    if access is None:
        await unauthorized_response(token_presented=True)(scope, receive, send)
        return
    body = await _read_body(receive) if scope["method"] == "POST" else b""
    if body is None:
        too_large = PlainTextResponse("request body too large", status_code=413)
        await too_large(scope, receive, send)
        return
    required = [scopes.READ, *([scopes.WRITE] if _calls_a_write_tool(body) else [])]
    call = McpCall(access=access, app=scope["app"])
    if missing_scopes(access, required):
        await insufficient_scope_response(required)(scope, receive, send)
        return
    scope["user"] = AuthenticatedUser(sdk_access_token(token, access))
    with serving(call):
        await mcp_of(scope["app"]).session_manager.handle_request(
            scope, _replay(body, receive), send
        )


def _bearer(authorization: str | None) -> str | None:
    if authorization is None:
        return None
    kind, _, token = authorization.partition(" ")
    token = token.strip()
    return token if kind.lower() == "bearer" and token else None


async def _read_body(receive: Receive) -> bytes | None:
    """The whole request body, None when it is larger than MAX_BODY."""
    chunks: list[bytes] = []
    size = 0
    while True:
        message = await receive()
        if message["type"] != "http.request":
            break
        chunk = message.get("body", b"")
        size += len(chunk)
        if size > MAX_BODY:
            return None
        chunks.append(chunk)
        if not message.get("more_body", False):
            break
    return b"".join(chunks)


def _replay(body: bytes, receive: Receive) -> Receive:
    sent = False

    async def replayed() -> Message:
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        return await receive()

    return replayed


def _calls_a_write_tool(body: bytes) -> bool:
    """Whether a JSON-RPC body (one message or a batch) calls a tool that needs patch:write.

    An unreadable body is left to the SDK, which answers it with a JSON-RPC error.
    """
    try:
        decoded = json.loads(body) if body else None
    except ValueError, RecursionError:
        return False
    messages: Iterable[Any] = decoded if isinstance(decoded, list) else [decoded]
    for message in messages:
        if not isinstance(message, dict) or message.get("method") != "tools/call":
            continue
        params = message.get("params")
        if isinstance(params, dict) and params.get("name") in WRITE_TOOLS:
            return True
    return False
