"""The language of what a person or an agent reads in the backend's answers.

Every message is written in English and in Italian where it is used, through `say`. The page
sends its language with each request (X-Piezo-Language) and with a message on the live socket. A
link opened in the browser carries no such header: the browser's own preference decides. MCP
clients, and whoever asks for nothing, read English.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Literal, NamedTuple

from starlette.types import ASGIApp, Receive, Scope, Send

type Locale = Literal["en", "it"]

HEADER = b"x-piezo-language"
MCP_PREFIX = "/mcp"

_locale: ContextVar[Locale] = ContextVar("locale", default="en")


class Text(NamedTuple):
    """A text in both languages, for a constant read later than the moment it is written."""

    en: str
    it: str

    def by_locale(self) -> dict[Locale, str]:
        """The two versions by language, for the page, which changes language without asking."""
        return {"en": self.en, "it": self.it}


def get_locale() -> Locale:
    """The language of the messages of this request."""
    return _locale.get()


def set_locale(locale: Locale) -> None:
    """Changes the language for the rest of this task: a live socket whose page switched."""
    _locale.set(locale)


@contextmanager
def speaking(locale: Locale) -> Iterator[None]:
    """The language of the messages inside the block."""
    token = _locale.set(locale)
    try:
        yield
    finally:
        _locale.reset(token)


def say(en: str, it: str) -> str:
    """The text in the language of this request."""
    return it if _locale.get() == "it" else en


def read(text: Text) -> str:
    """A text kept in both languages, read in the one of this request."""
    return say(text.en, text.it)


class PageLocale:
    """ASGI middleware: requests and sockets are answered in the language they ask for, but for
    /mcp: an MCP client reads English whatever it sends."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        with speaking(_asked(scope)):
            await self.app(scope, receive, send)


def _asked(scope: Scope) -> Locale:
    if scope["type"] not in ("http", "websocket") or scope["path"].startswith(MCP_PREFIX):
        return "en"
    headers = dict(scope["headers"])
    if HEADER in headers:
        return "it" if headers[HEADER] == b"it" else "en"
    return preferred(headers.get(b"accept-language", b"").decode("latin-1"))


def preferred(accept_language: str) -> Locale:
    """The language for a browser's Accept-Language: Italian when it comes before English.

    Browsers list the languages from the most to the least preferred, so the weights add nothing.
    """
    for entry in accept_language.split(","):
        match entry.split(";")[0].strip().lower().split("-")[0]:
            case "it":
                return "it"
            case "en":
                return "en"
    return "en"
