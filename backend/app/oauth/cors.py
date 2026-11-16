"""CORS for the OAuth endpoints and /mcp, which a browser-based client calls (MCP Inspector
runs in a page).

Open to any origin, because these endpoints never read the session cookie: a client proves
itself with a code, a PKCE verifier or a token (/mcp still checks the Origin against its own
list, for DNS rebinding). /authorize is left out on purpose: the browser navigates to it, it is
never fetched. /mcp exposes the headers a client must read (the 401 challenge, the MCP
protocol headers) and accepts any request header, because the 2026-07-28 protocol sends
`Mcp-Param-*` headers named after tool arguments.
"""

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

PUBLIC_PATHS = frozenset({"/token", "/register", "/revoke"})
MCP_PATHS = frozenset({"/mcp", "/mcp/"})
WELL_KNOWN = "/.well-known/"
ALLOW_HEADERS = "Authorization, Content-Type, MCP-Protocol-Version"
MCP_ALLOW_HEADERS = (
    "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Mcp-Method, "
    "Mcp-Name, Last-Event-ID"
)
MCP_EXPOSE_HEADERS = "WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version"


def is_public(path: str) -> bool:
    """Whether a path is an OAuth or MCP endpoint open to cross-origin calls."""
    return path in PUBLIC_PATHS or path in MCP_PATHS or path.startswith(WELL_KNOWN)


def _preflight_headers(scope: Scope) -> list[tuple[bytes, bytes]]:
    if scope["path"] not in MCP_PATHS:
        return [
            (b"access-control-allow-methods", b"GET, POST, OPTIONS"),
            (b"access-control-allow-headers", ALLOW_HEADERS.encode()),
        ]
    requested = dict(scope["headers"]).get(b"access-control-request-headers")
    return [
        (b"access-control-allow-methods", b"GET, POST, DELETE, OPTIONS"),
        (b"access-control-allow-headers", requested or MCP_ALLOW_HEADERS.encode()),
    ]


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
                        *_preflight_headers(scope),
                        (b"access-control-max-age", b"86400"),
                    ],
                }
            )
            await send({"type": "http.response.body", "body": b""})
            return

        async def send_with_cors(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["Access-Control-Allow-Origin"] = "*"
                if scope["path"] in MCP_PATHS:
                    headers["Access-Control-Expose-Headers"] = MCP_EXPOSE_HEADERS
            await send(message)

        await self.app(scope, receive, send_with_cors)
