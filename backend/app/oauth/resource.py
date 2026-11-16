"""The resource side of OAuth, for the MCP server on /mcp: who a bearer token speaks for.

- `verify_access_token(session, token, resource, now)`: the AccessContext of a valid token,
  None otherwise (the caller answers 401 with `unauthorized_response`). Valid means: an access
  token, not expired by the application's clock, not revoked, its grant not revoked, its
  client not retired, issued for exactly this resource, its user still active. The
  authorization server never checks the user: this does, at every request.
- `missing_scopes(context, required)`: what the token lacks for an operation; when not empty
  answer `insufficient_scope_response(required)` (403, every needed scope at once).
- `PiezoTokenVerifier`: the same check behind the MCP SDK's TokenVerifier protocol, returning
  a `PiezoAccessToken` that carries the AccessContext.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime

from mcp.server.auth.provider import AccessToken
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.responses import JSONResponse

from app.oauth import scopes as scope_names
from app.oauth.clients import metadata_of
from app.oauth.credentials import hash_secret
from app.oauth.models import OAuthClient, OAuthGrant, OAuthToken
from app.oauth.urls import issuer, resource_metadata_url
from app.oauth.urls import resource as mcp_resource
from app.users.models import User


@dataclass(frozen=True)
class AccessContext:
    """Who an access token speaks for: the user, the client, and what it may do."""

    user_id: uuid.UUID
    user_display_name: str
    scopes: frozenset[str]
    # oauth_client.id, the value of patch_change.oauth_client_id for the client's changes.
    oauth_client_id: uuid.UUID
    # The public client_id (metadata document URL or dynamic id) and its declared name.
    client_id: str
    client_name: str | None
    grant_id: uuid.UUID
    resource: str
    expires_at: datetime


async def verify_access_token(
    session: AsyncSession, token: str, resource: str, now: datetime | None = None
) -> AccessContext | None:
    """The context of a valid access token for `resource`, None when it must get a 401."""
    now = now or datetime.now(UTC)
    row = (
        await session.execute(
            select(OAuthToken, OAuthGrant, OAuthClient, User)
            .join(OAuthGrant, OAuthGrant.id == OAuthToken.grant_id)
            .join(OAuthClient, OAuthClient.id == OAuthGrant.oauth_client_id)
            .join(User, User.id == OAuthGrant.user_id)
            .where(
                OAuthToken.token_hash == hash_secret(token),
                OAuthToken.kind == "access",
                OAuthToken.revoked_at.is_(None),
                OAuthToken.expires_at > now,
                OAuthGrant.revoked_at.is_(None),
                OAuthClient.deleted_at.is_(None),
                User.deleted_at.is_(None),
            )
        )
    ).one_or_none()
    if row is None:
        return None
    access, grant, client, user = row
    # Exact string: a token for another resource, or for none, is never accepted (RFC 8707).
    if access.resource != resource:
        return None
    return AccessContext(
        user_id=user.id,
        user_display_name=user.display_name,
        scopes=frozenset(access.scopes),
        oauth_client_id=client.id,
        client_id=client.client_id,
        client_name=metadata_of(client)["client_name"],
        grant_id=grant.id,
        resource=access.resource,
        expires_at=access.expires_at,
    )


def missing_scopes(context: AccessContext, required: Iterable[str]) -> list[str]:
    """The required scopes the token does not carry, in published order."""
    return scope_names.ordered(set(required) - context.scopes)


def _challenge(params: dict[str, str]) -> str:
    quoted = ", ".join(f'{key}="{value}"' for key, value in params.items())
    return f"Bearer {quoted}"


def unauthorized_challenge(error: str | None = None) -> str:
    """The WWW-Authenticate value of a 401: where the metadata is and which scopes to ask.

    Without `scope` some clients never start the login. `error="invalid_token"` when a token
    was presented and refused, nothing when there was none (RFC 6750 section 3.1).
    """
    params = {
        "resource_metadata": resource_metadata_url(),
        "scope": scope_names.to_string(scope_names.SCOPES),
    }
    if error is not None:
        params["error"] = error
    return _challenge(params)


def insufficient_scope_challenge(required: Iterable[str]) -> str:
    """The WWW-Authenticate value of a 403: every scope the operation needs, in one go."""
    needed = scope_names.ordered(scope_names.expand(required))
    return _challenge(
        {
            "error": "insufficient_scope",
            "scope": " ".join(needed),
            "resource_metadata": resource_metadata_url(),
            "error_description": _needs(needed),
        }
    )


def _needs(needed: list[str]) -> str:
    return f"this operation needs {' and '.join(needed)}"


def unauthorized_response(token_presented: bool) -> JSONResponse:
    """The 401 of /mcp: no token, or one that is not valid for it."""
    error = "invalid_token" if token_presented else None
    body = {"error": error or "unauthorized", "error_description": "a valid access token is needed"}
    return JSONResponse(
        body, status_code=401, headers={"WWW-Authenticate": unauthorized_challenge(error)}
    )


def insufficient_scope_response(required: Iterable[str]) -> JSONResponse:
    """The 403 of /mcp when the token lacks a scope the operation needs."""
    needed = scope_names.ordered(scope_names.expand(required))
    body = {"error": "insufficient_scope", "error_description": _needs(needed)}
    headers = {"WWW-Authenticate": insufficient_scope_challenge(needed)}
    return JSONResponse(body, status_code=403, headers=headers)


class PiezoAccessToken(AccessToken):
    """The MCP SDK's AccessToken with piezo's context (`get_access_token()` returns it)."""

    context: AccessContext


class PiezoTokenVerifier:
    """The MCP SDK TokenVerifier of /mcp: one database session per verification."""

    def __init__(
        self, sessions: async_sessionmaker[AsyncSession], resource: str | None = None
    ) -> None:
        self.sessions = sessions
        self.resource = resource or mcp_resource()

    async def verify_token(self, token: str) -> PiezoAccessToken | None:
        """The SDK view of a valid token, None when it must get a 401."""
        async with self.sessions() as session:
            context = await verify_access_token(session, token, self.resource)
        return None if context is None else sdk_access_token(token, context)


def sdk_access_token(token: str, context: AccessContext) -> PiezoAccessToken:
    """The MCP SDK's view of a token already verified."""
    return PiezoAccessToken(
        token=token,
        client_id=context.client_id,
        scopes=scope_names.ordered(context.scopes),
        expires_at=int(context.expires_at.timestamp()),
        resource=context.resource,
        subject=str(context.user_id),
        claims={"iss": issuer()},
        context=context,
    )
