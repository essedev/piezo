"""A cap on the size of what the API and the OAuth endpoints read: 413 above the limit, 411
for chunked bodies.

FastAPI reads a JSON body whole before any endpoint runs, so the cap has to act before it, on
the declared length. A chunked body declares none: the page never sends one (fetch with a
string body sets Content-Length), so it is refused instead of counted. OAuth clients send
small forms and JSON with a length too.
"""

import json

from starlette.types import ASGIApp, Receive, Scope, Send

from app.auth.origin import API_PREFIX
from app.core.locale import say

# A large patch is a few tens of KiB: this leaves room without letting a client fill memory.
MAX_API_BODY = 1024 * 1024
# A token request or a client registration is a few hundred bytes.
MAX_OAUTH_BODY = 64 * 1024
OAUTH_PATHS = frozenset({"/token", "/register", "/revoke", "/authorize"})


class BodyLimit:
    """ASGI middleware: refuses /api and OAuth requests with a body too large or of unknown
    length."""

    def __init__(self, app: ASGIApp, limit: int = MAX_API_BODY) -> None:
        self.app = app
        self.limit = limit

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        limit = self._limit(scope["path"]) if scope["type"] == "http" else None
        if limit is not None:
            headers = {k.decode("latin-1"): v.decode("latin-1") for k, v in scope["headers"]}
            if "transfer-encoding" in headers:
                await _refuse(
                    send,
                    411,
                    say(
                        "the length of the body is needed (Content-Length)",
                        "serve la lunghezza del corpo (Content-Length)",
                    ),
                )
                return
            length = headers.get("content-length", "0")
            if not length.isdigit() or int(length) > limit:
                await _refuse(
                    send,
                    413,
                    say(
                        f"request too large (at most {limit} bytes)",
                        f"richiesta troppo grande (al massimo {limit} byte)",
                    ),
                )
                return
        await self.app(scope, receive, send)

    def _limit(self, path: str) -> int | None:
        if path == API_PREFIX or path.startswith(API_PREFIX + "/"):
            return self.limit
        return MAX_OAUTH_BODY if path in OAUTH_PATHS else None


async def _refuse(send: Send, status: int, detail: str) -> None:
    body = json.dumps({"detail": detail}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})
