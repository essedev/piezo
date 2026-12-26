"""Who is calling: the current user of an HTTP request or of a WebSocket handshake.

The entry points for every feature that needs a logged-in user:

- `current_user` (or the `CurrentUser` annotation): FastAPI dependency, 401 when the cookie is
  missing, unknown, expired, revoked or its user deleted.
- `websocket_user(websocket, session)`: for the WebSocket handshake, None when the Origin is
  not allowed or there is no valid session; the caller closes with 1008 (policy violation).
  `websocket_session` is the same with the web session, for sockets that must close when it is
  revoked.
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response, WebSocket, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.origin import origin_allowed
from app.auth.sessions import SESSION_LIFETIME, ResolvedSession, resolve_web_session
from app.core.config import get_settings
from app.core.db import get_session
from app.core.locale import say
from app.users.models import User

COOKIE_NAME = "piezo_session"


def set_session_cookie(response: Response, token: str) -> None:
    """Puts the session token in an HttpOnly, SameSite=Lax cookie that lives as long as it."""
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        path="/",
        httponly=True,
        samesite="lax",
        secure=get_settings().cookie_secure,
    )


def clear_session_cookie(response: Response) -> None:
    """Tells the browser to drop the session cookie."""
    response.delete_cookie(
        COOKIE_NAME,
        path="/",
        httponly=True,
        samesite="lax",
        secure=get_settings().cookie_secure,
    )


async def current_user(
    request: Request,
    response: Response,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> User:
    """The logged-in user of the request; 401 otherwise. Slides the session's expiry."""
    token = request.cookies.get(COOKIE_NAME)
    resolved = await resolve_web_session(session, token, datetime.now(UTC)) if token else None
    if token is None or resolved is None:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED, say("login required", "accesso richiesto")
        )
    if resolved.touched:
        await session.commit()
        # The cookie follows the server-side expiry, or the browser would drop it first.
        set_session_cookie(response, token)
    return resolved.user


CurrentUser = Annotated[User, Depends(current_user)]


async def websocket_user(websocket: WebSocket, session: AsyncSession) -> User | None:
    """The logged-in user of a WebSocket handshake, None if refused; commits a touched expiry."""
    resolved = await websocket_session(websocket, session)
    return resolved.user if resolved else None


async def websocket_session(websocket: WebSocket, session: AsyncSession) -> ResolvedSession | None:
    """The web session and user of a WebSocket handshake, None if refused.

    The handshake has no CORS preflight: without the Origin check any site could open a socket
    with the user's cookie.
    """
    if not origin_allowed(websocket.headers.get("origin")):
        return None
    token = websocket.cookies.get(COOKIE_NAME)
    if token is None:
        return None
    resolved = await resolve_web_session(session, token, datetime.now(UTC))
    if resolved is None:
        return None
    if resolved.touched:
        await session.commit()
    return resolved
