"""CSRF defense for the cookie-authenticated API: trusted Origin and JSON bodies only.

SameSite=Lax already keeps the cookie off most cross-site requests; this closes the rest. An
unsafe request under /api must come from an allowed origin and declare a JSON body, which a
cross-site form cannot send without a CORS preflight that the backend never grants. The
WebSocket handshake has no preflight at all, so websocket_user checks the Origin too.
"""

import json

from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import get_settings
from app.core.locale import say

API_PREFIX = "/api"
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def origin_allowed(origin: str | None) -> bool:
    """Whether a page at this Origin may use the session cookie; a missing Origin may not."""
    return origin is not None and origin in get_settings().allowed_origins


def _is_json(content_type: str | None) -> bool:
    media_type = (content_type or "").split(";", 1)[0].strip().lower()
    return media_type == "application/json"


class OriginGuard:
    """ASGI middleware: 403 on unsafe /api requests from another origin or without JSON."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and self._guarded(scope):
            headers = {k.decode("latin-1"): v.decode("latin-1") for k, v in scope["headers"]}
            if not origin_allowed(headers.get("origin")):
                await self._refuse(send, say("origin not allowed", "origine non consentita"))
                return
            if not _is_json(headers.get("content-type")):
                await self._refuse(
                    send,
                    say(
                        "a JSON body is needed (Content-Type: application/json)",
                        "serve un corpo JSON (Content-Type: application/json)",
                    ),
                )
                return
        await self.app(scope, receive, send)

    @staticmethod
    def _guarded(scope: Scope) -> bool:
        path: str = scope["path"]
        under_api = path == API_PREFIX or path.startswith(API_PREFIX + "/")
        return under_api and scope["method"] not in SAFE_METHODS

    @staticmethod
    async def _refuse(send: Send, detail: str) -> None:
        body = json.dumps({"detail": detail}).encode()
        await send(
            {
                "type": "http.response.start",
                "status": 403,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})
