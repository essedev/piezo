"""HTTP endpoints of the page login: POST /api/auth/login, POST /api/auth/logout, GET /api/me."""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import COOKIE_NAME, CurrentUser, clear_session_cookie, set_session_cookie
from app.auth.service import InvalidCredentials, login
from app.auth.sessions import revoke_web_session
from app.auth.throttle import LoginThrottled
from app.core.db import get_session
from app.live.hub import hub_of
from app.users.models import User

router = APIRouter(prefix="/api")

SessionDep = Annotated[AsyncSession, Depends(get_session)]


class Credentials(BaseModel):
    """What the login form sends."""

    # Bounded so a huge body cannot make argon2 hash megabytes.
    email: str = Field(max_length=320)
    password: str = Field(max_length=1024)


class Me(BaseModel):
    """The logged-in user, as the page sees it."""

    id: uuid.UUID
    email: str
    display_name: str

    @classmethod
    def of(cls, user: User) -> Me:
        """The public view of a user."""
        return cls(id=user.id, email=user.email, display_name=user.display_name)


def _client_ip(request: Request) -> str:
    # Behind a reverse proxy this is the proxy's address unless uvicorn trusts its headers
    # (--proxy-headers with --forwarded-allow-ips): the production setup has to set it.
    return request.client.host if request.client else "unknown"


@router.post("/auth/login")
async def post_login(
    credentials: Credentials, request: Request, response: Response, session: SessionDep
) -> Me:
    """Checks email and password and opens a session in the cookie; 401 or 429 otherwise."""
    try:
        user, token = await login(
            session,
            credentials.email,
            credentials.password,
            _client_ip(request),
            datetime.now(UTC),
        )
    except InvalidCredentials:
        await session.commit()  # the failure must count for the throttle
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "email o password non corretti") from None
    except LoginThrottled as throttled:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "troppi tentativi, riprova più tardi",
            headers={"Retry-After": str(throttled.retry_after)},
        ) from None
    await session.commit()
    set_session_cookie(response, token)
    return Me.of(user)


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
async def post_logout(request: Request, response: Response, session: SessionDep) -> None:
    """Revokes the session of the cookie, if any, and drops the cookie. Always succeeds.

    The live sockets of that session close at once.
    """
    token = request.cookies.get(COOKIE_NAME)
    if token is not None:
        revoked = await revoke_web_session(session, token, datetime.now(UTC))
        await session.commit()
        if revoked is not None:
            hub_of(request.app).close_web_session(revoked)
    clear_session_cookie(response)


@router.get("/me")
async def get_me(user: CurrentUser) -> Me:
    """The logged-in user; 401 when there is none."""
    return Me.of(user)
