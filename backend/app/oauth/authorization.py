"""The authorization request, from /authorize to the user's decision on the consent page.

/authorize never issues a code: it validates the request, stores it (oauth_request, its id
hashed) and sends the browser to the consent page. The code is born only when the logged-in
user approves, with the scopes they chose. Every response that goes back to the client carries
`iss` (RFC 9207). Every function runs in the caller's transaction.
"""

import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.oauth import scopes
from app.oauth.client_metadata import allowed_scopes
from app.oauth.clients import UnknownClient, metadata_of, resolve_client
from app.oauth.credentials import hash_secret, new_secret
from app.oauth.models import OAuthClient, OAuthGrant, OAuthRequest, OAuthToken
from app.oauth.urls import canonical_resource, is_loopback, issuer, redirect_matches

REQUEST_LIFETIME = timedelta(minutes=10)
CODE_LIFETIME = timedelta(minutes=5)
REQUEST_RETENTION = timedelta(days=1)
MAX_STATE_LENGTH = 1024
# S256 output: 32 bytes in unpadded base64url.
CODE_CHALLENGE = re.compile(r"^[A-Za-z0-9_-]{43}$")


@dataclass(frozen=True)
class AuthorizeParams:
    """The query of an authorization request, as received."""

    response_type: str | None
    client_id: str | None
    redirect_uri: str | None
    scope: str | None
    state: str | None
    code_challenge: str | None
    code_challenge_method: str | None
    resource: str | None


class AuthorizeRefused(Exception):
    """A request that cannot go on. With a redirect URI the error goes back to the client;
    without one (unknown client, unregistered redirect) only the user may see it."""

    def __init__(
        self,
        error: str,
        description: str,
        redirect_uri: str | None = None,
        state: str | None = None,
    ) -> None:
        super().__init__(description)
        self.error = error
        self.description = description
        self.redirect_uri = redirect_uri
        self.state = state

    def redirect(self) -> str | None:
        """The error response URL for the client, None when it must not be redirected to."""
        if self.redirect_uri is None:
            return None
        return client_redirect(
            self.redirect_uri,
            error=self.error,
            error_description=self.description,
            state=self.state,
        )


def client_redirect(redirect_uri: str, **params: str | None) -> str:
    """The redirect URI with the response parameters and `iss` added to its query."""
    url = urlsplit(redirect_uri)
    query = parse_qsl(url.query, keep_blank_values=True)
    query += [(k, v) for k, v in params.items() if v is not None]
    query.append(("iss", issuer()))
    return urlunsplit(url._replace(query=urlencode(query)))


async def start_authorization(session: AsyncSession, params: AuthorizeParams, now: datetime) -> str:
    """The id of a new pending request for the consent page; raises AuthorizeRefused."""
    if not params.client_id:
        raise AuthorizeRefused("invalid_request", "client_id is required")
    try:
        client = await resolve_client(session, params.client_id, now)
    except UnknownClient as error:
        raise AuthorizeRefused("invalid_client", str(error)) from None
    metadata = metadata_of(client)
    redirect_uri = params.redirect_uri
    if not redirect_uri or not any(
        redirect_matches(redirect_uri, registered) for registered in metadata["redirect_uris"]
    ):
        raise AuthorizeRefused("invalid_redirect_uri", "redirect_uri is not registered")

    def refuse(error: str, description: str) -> AuthorizeRefused:
        return AuthorizeRefused(error, description, redirect_uri, params.state)

    if params.response_type != "code":
        raise refuse("unsupported_response_type", "only response_type=code is supported")
    if params.code_challenge_method != "S256" or not CODE_CHALLENGE.match(
        params.code_challenge or ""
    ):
        raise refuse("invalid_request", "PKCE with code_challenge_method=S256 is required")
    if params.state is not None and len(params.state) > MAX_STATE_LENGTH:
        raise refuse("invalid_request", "state is too long")
    allowed = allowed_scopes(metadata)
    try:
        requested = scopes.parse(params.scope)
    except scopes.UnknownScope as error:
        raise refuse("invalid_scope", str(error)) from None
    granted = scopes.expand(requested if requested is not None else allowed)
    if not granted or not granted <= allowed:
        raise refuse("invalid_scope", "the requested scope is not allowed for this client")
    if params.resource is None:
        raise refuse("invalid_target", "resource is required (RFC 8707)")
    resource = canonical_resource(params.resource)
    if resource is None:
        raise refuse("invalid_target", "resource is not this server's MCP endpoint")

    request_id = new_secret()
    session.add(
        OAuthRequest(
            request_hash=hash_secret(request_id),
            oauth_client_id=client.id,
            redirect_uri=redirect_uri,
            scopes=scopes.ordered(granted),
            state=params.state,
            code_challenge=params.code_challenge,
            resource=resource,
            expires_at=now + REQUEST_LIFETIME,
        )
    )
    await session.execute(
        delete(OAuthRequest).where(OAuthRequest.expires_at < now - REQUEST_RETENTION)
    )
    await session.flush()
    return request_id


@dataclass(frozen=True)
class PendingRequest:
    """What the consent page shows about a pending request."""

    client_name: str | None
    client_id: str
    registration: str
    logo_uri: str | None
    redirect_uri: str
    redirect_host: str
    loopback: bool
    scopes: list[str]
    expires_at: datetime


class RequestNotFound(Exception):
    """The request is unknown, expired, already decided, or its client was retired."""


class InvalidChoice(ValueError):
    """The user chose scopes the client did not ask for, or none."""


async def _pending(
    session: AsyncSession, request_id: str, now: datetime, lock: bool
) -> tuple[OAuthRequest, OAuthClient]:
    statement = (
        select(OAuthRequest, OAuthClient)
        .join(OAuthClient, OAuthClient.id == OAuthRequest.oauth_client_id)
        .where(
            OAuthRequest.request_hash == hash_secret(request_id),
            OAuthRequest.decided_at.is_(None),
            OAuthRequest.expires_at > now,
            OAuthClient.deleted_at.is_(None),
        )
    )
    if lock:
        statement = statement.with_for_update(of=OAuthRequest)
    row = (await session.execute(statement)).one_or_none()
    if row is None:
        raise RequestNotFound
    return row[0], row[1]


async def pending_request(session: AsyncSession, request_id: str, now: datetime) -> PendingRequest:
    """The pending request of an id, for the consent page; raises RequestNotFound."""
    request, client = await _pending(session, request_id, now, lock=False)
    metadata = metadata_of(client)
    return PendingRequest(
        client_name=metadata["client_name"],
        client_id=client.client_id,
        registration=client.registration,
        logo_uri=metadata["logo_uri"],
        redirect_uri=request.redirect_uri,
        redirect_host=urlsplit(request.redirect_uri).netloc,
        loopback=is_loopback(request.redirect_uri),
        scopes=list(request.scopes),
        expires_at=request.expires_at,
    )


async def approve(
    session: AsyncSession,
    request_id: str,
    user_id: uuid.UUID,
    chosen: list[str],
    now: datetime,
) -> str:
    """Creates the grant and its code; the URL that sends the browser back to the client."""
    request, client = await _pending(session, request_id, now, lock=True)
    picked = scopes.expand(chosen)
    if not picked or not picked <= set(request.scopes):
        raise InvalidChoice("choose at least one of the requested permissions")
    request.decided_at = now
    grant = OAuthGrant(user_id=user_id, oauth_client_id=client.id, scopes=scopes.ordered(picked))
    session.add(grant)
    await session.flush()
    code = new_secret()
    session.add(
        OAuthToken(
            grant_id=grant.id,
            kind="code",
            token_hash=hash_secret(code),
            scopes=scopes.ordered(picked),
            resource=request.resource,
            code_challenge=request.code_challenge,
            redirect_uri=request.redirect_uri,
            expires_at=now + CODE_LIFETIME,
        )
    )
    await session.flush()
    return client_redirect(request.redirect_uri, code=code, state=request.state)


async def deny(session: AsyncSession, request_id: str, now: datetime) -> str:
    """Closes the request; the URL that tells the client the user said no."""
    request, _ = await _pending(session, request_id, now, lock=True)
    request.decided_at = now
    await session.flush()
    return client_redirect(
        request.redirect_uri,
        error="access_denied",
        error_description="the user denied access",
        state=request.state,
    )
