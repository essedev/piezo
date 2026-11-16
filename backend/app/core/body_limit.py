"""A cap on the size of what the API reads: 413 above MAX_API_BODY, 411 for chunked bodies.

FastAPI reads a JSON body whole before any endpoint runs, so the cap has to act before it, on
the declared length. A chunked body declares none: the page never sends one (fetch with a
string body sets Content-Length), so it is refused instead of counted.
"""

import json

from starlette.types import ASGIApp, Receive, Scope, Send

from app.auth.origin import API_PREFIX

# A large patch is a few tens of KiB: this leaves room without letting a client fill memory.
MAX_API_BODY = 1024 * 1024


class BodyLimit:
    """ASGI middleware: refuses /api requests whose body is too large or of unknown length."""

    def __init__(self, app: ASGIApp, limit: int = MAX_API_BODY) -> None:
        self.app = app
        self.limit = limit

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and _under_api(scope["path"]):
            headers = {k.decode("latin-1"): v.decode("latin-1") for k, v in scope["headers"]}
            if "transfer-encoding" in headers:
                await _refuse(send, 411, "serve la lunghezza del corpo (Content-Length)")
                return
            length = headers.get("content-length", "0")
            if not length.isdigit() or int(length) > self.limit:
                await _refuse(send, 413, f"richiesta troppo grande (al massimo {self.limit} byte)")
                return
        await self.app(scope, receive, send)


def _under_api(path: str) -> bool:
    return path == API_PREFIX or path.startswith(API_PREFIX + "/")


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
