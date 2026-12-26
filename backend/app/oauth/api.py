"""The page's API for OAuth, under /api/oauth: the consent screen and the connected clients.

Cookie session and CSRF guard like the rest of /api: only the logged-in user, from the page's
own origin, can approve a request or revoke a grant. A request that is unknown, expired or
already decided answers 404, like a grant of another user.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.core.db import get_session
from app.core.locale import Text, read, say
from app.oauth.authorization import (
    InvalidChoice,
    RequestNotFound,
    approve,
    deny,
    pending_request,
)
from app.oauth.grants import connected_clients, revoke_user_grant
from app.oauth.scopes import SCOPES

router = APIRouter(prefix="/api/oauth")

SessionDep = Annotated[AsyncSession, Depends(get_session)]

REQUEST_GONE = Text(
    "this access request has expired or was already decided: start again from the client",
    "richiesta di accesso scaduta o già decisa: riparti dal client",
)


class ConsentRequest(BaseModel):
    """What the consent screen shows: who asks, where the answer goes, which permissions."""

    client_name: str | None
    client_id: str
    # metadata_document (the name comes from the client_id's site) or dynamic (unverified).
    registration: str
    logo_uri: str | None
    redirect_host: str
    # The answer goes to a program on the user's own computer: anyone can claim that name.
    loopback: bool
    scopes: list[str]
    expires_at: datetime


class Decision(BaseModel):
    """Where the browser goes next: back to the client, with the code or the refusal."""

    redirect_to: str


class Approval(BaseModel):
    """The permissions the user grants, possibly fewer than requested."""

    scopes: list[str] = Field(min_length=1, max_length=len(SCOPES))


class ConnectedClientView(BaseModel):
    """A client that can use piezo on the user's behalf."""

    grant_id: uuid.UUID
    client_name: str | None
    client_id: str
    registration: str
    scopes: list[str]
    created_at: datetime
    last_issued_at: datetime


@router.get("/requests/{request_id}")
async def get_request(request_id: str, user: CurrentUser, session: SessionDep) -> ConsentRequest:
    """The pending authorization request behind the consent screen."""
    try:
        pending = await pending_request(session, request_id, datetime.now(UTC))
    except RequestNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(REQUEST_GONE)) from None
    return ConsentRequest(
        client_name=pending.client_name,
        client_id=pending.client_id,
        registration=pending.registration,
        logo_uri=pending.logo_uri,
        redirect_host=pending.redirect_host,
        loopback=pending.loopback,
        scopes=pending.scopes,
        expires_at=pending.expires_at,
    )


@router.post("/requests/{request_id}/approve")
async def post_approve(
    request_id: str, approval: Approval, user: CurrentUser, session: SessionDep
) -> Decision:
    """Grants the chosen permissions; the client's redirect URI with the code and `iss`."""
    try:
        target = await approve(session, request_id, user.id, approval.scopes, datetime.now(UTC))
    except RequestNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(REQUEST_GONE)) from None
    except InvalidChoice:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            say(
                "choose at least one of the permissions asked for",
                "scegli almeno uno dei permessi richiesti",
            ),
        ) from None
    await session.commit()
    return Decision(redirect_to=target)


@router.post("/requests/{request_id}/deny")
async def post_deny(request_id: str, user: CurrentUser, session: SessionDep) -> Decision:
    """Refuses the request; the client's redirect URI with access_denied and `iss`."""
    try:
        target = await deny(session, request_id, datetime.now(UTC))
    except RequestNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, read(REQUEST_GONE)) from None
    await session.commit()
    return Decision(redirect_to=target)


@router.get("/grants")
async def get_grants(user: CurrentUser, session: SessionDep) -> list[ConnectedClientView]:
    """The clients connected to the user's account."""
    clients = await connected_clients(session, user.id, datetime.now(UTC))
    return [
        ConnectedClientView(
            grant_id=c.grant_id,
            client_name=c.client_name,
            client_id=c.client_id,
            registration=c.registration,
            scopes=c.scopes,
            created_at=c.created_at,
            last_issued_at=c.last_issued_at,
        )
        for c in clients
    ]


@router.post("/grants/{grant_id}/revoke", status_code=status.HTTP_204_NO_CONTENT)
async def post_revoke_grant(grant_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> None:
    """Disconnects a client: its access and refresh tokens stop working at once."""
    if not await revoke_user_grant(session, user.id, grant_id, datetime.now(UTC)):
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            say("connected client not found", "client collegato non trovato"),
        )
    await session.commit()
