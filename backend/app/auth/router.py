"""HTTP endpoints of the page login: POST /api/auth/login, POST /api/auth/logout, GET /api/me, and
/api/auth/first-account for an installation without accounts."""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import COOKIE_NAME, CurrentUser, clear_session_cookie, set_session_cookie
from app.auth.first_account import (
    FirstAccountClosed,
    create_first_account,
    first_account_open,
)
from app.auth.passwords import WeakPassword
from app.auth.service import InvalidCredentials, login
from app.auth.sessions import revoke_web_session
from app.auth.throttle import LoginThrottled
from app.core.client_ip import client_ip
from app.core.db import get_session
from app.core.locale import say
from app.live.hub import hub_of
from app.users.models import User
from app.users.service import UserError

router = APIRouter(prefix="/api")

SessionDep = Annotated[AsyncSession, Depends(get_session)]


class Credentials(BaseModel):
    """What the login form sends."""

    # Bounded so a huge body cannot make argon2 hash megabytes.
    email: str = Field(max_length=320)
    password: str = Field(max_length=1024)


class FirstAccount(Credentials):
    """What the first account form sends."""

    display_name: str = Field(max_length=200)


class FirstAccountStatus(BaseModel):
    """Whether the page should offer to create the first account instead of the login."""

    open: bool


class Me(BaseModel):
    """The logged-in user, as the page sees it."""

    id: uuid.UUID
    email: str
    display_name: str

    @classmethod
    def of(cls, user: User) -> Me:
        """The public view of a user."""
        return cls(id=user.id, email=user.email, display_name=user.display_name)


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
            client_ip(request),
            datetime.now(UTC),
        )
    except InvalidCredentials:
        await session.commit()  # the failure must count for the throttle
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            say("wrong email or password", "email o password non corretti"),
        ) from None
    except LoginThrottled as throttled:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            say("too many tries, try again later", "troppi tentativi, riprova più tardi"),
            headers={"Retry-After": str(throttled.retry_after)},
        ) from None
    await session.commit()
    set_session_cookie(response, token)
    return Me.of(user)


@router.get("/auth/first-account")
async def get_first_account(session: SessionDep) -> FirstAccountStatus:
    """Whether this installation still waits for its first account."""
    return FirstAccountStatus(open=await first_account_open(session))


@router.post("/auth/first-account", status_code=status.HTTP_201_CREATED)
async def post_first_account(account: FirstAccount, response: Response, session: SessionDep) -> Me:
    """Creates the first account and logs it in; 409 once any account exists or when this
    installation does not allow it, 422 when the email, the name or the password is refused."""
    try:
        user, token = await create_first_account(
            session, account.email, account.display_name, account.password, datetime.now(UTC)
        )
    except FirstAccountClosed:
        raise HTTPException(
            status.HTTP_409_CONFLICT, say("registration is closed", "la registrazione è chiusa")
        ) from None
    except (UserError, WeakPassword) as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from None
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
