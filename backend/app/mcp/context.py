"""Who an MCP tool call speaks for, and what it may use, for the duration of one HTTP request.

The /mcp endpoint (app/mcp/endpoint.py) verifies the bearer token and sets the call before the
SDK dispatches the request; the tools read it with `current_call()`. The application is part of
the call, not of the server, because tests swap the hub and the database after create_app.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import cast

from fastapi import FastAPI
from mcp.server.mcpserver.exceptions import ToolError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.applications import Starlette

from app.core.db import get_sessionmaker
from app.live.hub import LiveHub, hub_of
from app.oauth import scopes
from app.oauth.resource import AccessContext, missing_scopes
from app.patch.service import Author

UNNAMED_CLIENT = "Un client MCP"


@dataclass(frozen=True)
class McpCall:
    """The verified token of the request and the application serving it."""

    access: AccessContext
    app: Starlette

    @property
    def hub(self) -> LiveHub:
        """The live sockets of this process: where a change is broadcast."""
        return hub_of(self.app)

    @property
    def sessions(self) -> async_sessionmaker[AsyncSession]:
        """The session factory of the application."""
        return sessions_of(self.app)

    @property
    def client_name(self) -> str:
        """The name the page shows for this client: the one it declared, or a generic one."""
        return self.access.client_name or UNNAMED_CLIENT

    @property
    def author(self) -> Author:
        """The author of the client's changes: the LLM, through this OAuth client."""
        return Author(
            actor="llm",
            client=f"oauth:{self.access.client_id}",
            oauth_client_id=self.access.oauth_client_id,
        )


def sessions_of(app: Starlette) -> async_sessionmaker[AsyncSession]:
    """The session factory, honouring the overrides tests install on the application."""
    overrides = cast(FastAPI, app).dependency_overrides
    factory = overrides.get(get_sessionmaker, get_sessionmaker)
    return cast(async_sessionmaker[AsyncSession], factory())


_current: ContextVar[McpCall | None] = ContextVar("piezo_mcp_call", default=None)


@contextmanager
def serving(call: McpCall) -> Iterator[None]:
    """Makes `call` the current one while the SDK handles the request."""
    token = _current.set(call)
    try:
        yield
    finally:
        _current.reset(token)


def current_call(*required: str) -> McpCall:
    """The call being served; ToolError when the token lacks one of the required scopes.

    The endpoint already answers 403 to a write without patch:write: this is the same check
    where the tool runs, so no path around the endpoint can skip it.
    """
    call = _current.get()
    if call is None:
        raise RuntimeError("an MCP tool ran outside the /mcp endpoint")
    missing = missing_scopes(call.access, required)
    if missing:
        needed = " and ".join(scopes.ordered(scopes.expand(required)))
        raise ToolError(f"This needs the {needed} permission: authorize the client again with it.")
    return call
