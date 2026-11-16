"""CORS for the OAuth endpoints a browser-based client calls (MCP Inspector runs in a page).

Open to any origin, because these endpoints never read the session cookie: a client proves
itself with a code, a PKCE verifier or a token. /authorize is left out on purpose: the browser
navigates to it, it is never fetched.
"""

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

PUBLIC_PATHS = frozenset({"/token", "/register", "/revoke"})
WELL_KNOWN = "/.well-known/"
ALLOW_HEADERS = "Authorization, Content-Type, MCP-Protocol-Version"


def is_public(path: str) -> bool:
    """Whether a path is an OAuth endpoint open to cross-origin calls."""
    return path in PUBLIC_PATHS or path.startswith(WELL_KNOWN)


class PublicCors:
    """ASGI middleware: answers preflights and adds Access-Control-Allow-Origin: *."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not is_public(scope["path"]):
            await self.app(scope, receive, send)
            return
        if scope["method"] == "OPTIONS":
            await send(
                {
                    "type": "http.response.start",
                    "status": 204,
                    "headers": [
                        (b"access-control-allow-origin", b"*"),
                        (b"access-control-allow-methods", b"GET, POST, OPTIONS"),
                        (b"access-control-allow-headers", ALLOW_HEADERS.encode()),
                        (b"access-control-max-age", b"86400"),
                    ],
                }
            )
            await send({"type": "http.response.body", "body": b""})
            return

        async def send_with_cors(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Access-Control-Allow-Origin"] = "*"
            await send(message)

        await self.app(scope, receive, send_with_cors)
