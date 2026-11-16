"""The token endpoint and revocation: code exchange with PKCE, refresh rotation, grants.

The grant is the unit of revocation: revoking it, from /revoke or the page, invalidates every
token it produced. Replays revoke too: a code used twice, or a rotated refresh token presented
again, means someone else holds a copy, so the whole grant goes. That revocation must be
committed even though the request fails: the caller commits after a TokenRefused as well.
Expiry is always compared with the application's clock, passed in as `now`.
"""

import re
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.oauth import scopes
from app.oauth.credentials import hash_secret, new_secret, pkce_challenge
from app.oauth.models import OAuthClient, OAuthGrant, OAuthToken
from app.oauth.urls import canonical_resource

ACCESS_LIFETIME = timedelta(minutes=60)
REFRESH_LIFETIME = timedelta(days=30)
CODE_VERIFIER = re.compile(r"^[A-Za-z0-9\-._~]{43,128}$")


class TokenRefused(Exception):
    """An OAuth error of the token endpoint (RFC 6749 section 5.2)."""

    def __init__(self, error: str, description: str) -> None:
        super().__init__(description)
        self.error = error
        self.description = description


@dataclass(frozen=True)
class IssuedTokens:
    """A new access and refresh token pair, as the token endpoint returns it."""

    access_token: str
    refresh_token: str
    expires_in: int
    scopes: list[str]


async def _load(
    session: AsyncSession, secret: str, kind: str
) -> tuple[OAuthToken, OAuthGrant, OAuthClient] | None:
    row = (
        await session.execute(
            select(OAuthToken, OAuthGrant, OAuthClient)
            .join(OAuthGrant, OAuthGrant.id == OAuthToken.grant_id)
            .join(OAuthClient, OAuthClient.id == OAuthGrant.oauth_client_id)
            .where(OAuthToken.token_hash == hash_secret(secret), OAuthToken.kind == kind)
            .with_for_update(of=OAuthToken)
        )
    ).one_or_none()
    return None if row is None else (row[0], row[1], row[2])


async def revoke_grant(session: AsyncSession, grant_id: uuid.UUID, now: datetime) -> None:
    """Revokes a grant, and so every token it produced."""
    await session.execute(
        update(OAuthGrant)
        .where(OAuthGrant.id == grant_id, OAuthGrant.revoked_at.is_(None))
        .values(revoked_at=now)
    )


async def revoke_user_grants(session: AsyncSession, user_id: uuid.UUID, now: datetime) -> None:
    """Revokes every grant of a user (deactivation)."""
    await session.execute(
        update(OAuthGrant)
        .where(OAuthGrant.user_id == user_id, OAuthGrant.revoked_at.is_(None))
        .values(revoked_at=now)
    )


def _check_usable(
    token: OAuthToken, grant: OAuthGrant, client: OAuthClient, client_id: str, now: datetime
) -> None:
    if client.client_id != client_id:
        raise TokenRefused("invalid_grant", "the grant was issued to another client")
    if client.deleted_at is not None:
        raise TokenRefused("invalid_grant", "the client was retired")
    if grant.revoked_at is not None or token.revoked_at is not None:
        raise TokenRefused("invalid_grant", "the grant was revoked")
    if token.expires_at <= now:
        raise TokenRefused("invalid_grant", "expired")


def _check_resource(requested: str | None, bound: str) -> None:
    # Optional on the token request: the code or refresh token is already bound to a resource.
    if requested is not None and canonical_resource(requested) != bound:
        raise TokenRefused("invalid_target", "resource differs from the authorized one")


async def _issue(
    session: AsyncSession, grant: OAuthGrant, granted: list[str], resource: str, now: datetime
) -> IssuedTokens:
    access, refresh = new_secret(), new_secret()
    for kind, secret, lifetime in (
        ("access", access, ACCESS_LIFETIME),
        ("refresh", refresh, REFRESH_LIFETIME),
    ):
        session.add(
            OAuthToken(
                grant_id=grant.id,
                kind=kind,
                token_hash=hash_secret(secret),
                scopes=granted,
                resource=resource,
                expires_at=now + lifetime,
            )
        )
    await session.flush()
    return IssuedTokens(
        access_token=access,
        refresh_token=refresh,
        expires_in=int(ACCESS_LIFETIME.total_seconds()),
        scopes=granted,
    )


async def exchange_code(
    session: AsyncSession,
    *,
    code: str,
    client_id: str,
    redirect_uri: str | None,
    code_verifier: str | None,
    resource: str | None,
    now: datetime,
) -> IssuedTokens:
    """The tokens of an authorization code; raises TokenRefused (a replay revokes the grant)."""
    loaded = await _load(session, code, "code")
    if loaded is None:
        raise TokenRefused("invalid_grant", "unknown authorization code")
    token, grant, client = loaded
    if token.used_at is not None:
        await revoke_grant(session, grant.id, now)
        raise TokenRefused("invalid_grant", "authorization code already used: grant revoked")
    _check_usable(token, grant, client, client_id, now)
    if redirect_uri != token.redirect_uri:
        raise TokenRefused("invalid_grant", "redirect_uri differs from the authorization request")
    if code_verifier is None or not CODE_VERIFIER.match(code_verifier):
        raise TokenRefused("invalid_request", "a valid code_verifier is required (PKCE)")
    if not secrets.compare_digest(pkce_challenge(code_verifier), token.code_challenge or ""):
        raise TokenRefused("invalid_grant", "code_verifier does not match the code_challenge")
    _check_resource(resource, token.resource)
    token.used_at = now
    return await _issue(session, grant, list(token.scopes), token.resource, now)


async def refresh(
    session: AsyncSession,
    *,
    refresh_token: str,
    client_id: str,
    scope: str | None,
    resource: str | None,
    now: datetime,
) -> IssuedTokens:
    """A rotated token pair, scopes kept or narrowed; raises TokenRefused (replay revokes)."""
    loaded = await _load(session, refresh_token, "refresh")
    if loaded is None:
        raise TokenRefused("invalid_grant", "unknown refresh token")
    token, grant, client = loaded
    if token.used_at is not None:
        await revoke_grant(session, grant.id, now)
        raise TokenRefused("invalid_grant", "refresh token already used: grant revoked")
    _check_usable(token, grant, client, client_id, now)
    try:
        requested = scopes.parse(scope)
    except scopes.UnknownScope as error:
        raise TokenRefused("invalid_scope", str(error)) from None
    current = set(token.scopes)
    narrowed = current if requested is None else set(scopes.expand(requested))
    if not narrowed <= current:
        raise TokenRefused("invalid_scope", "a refresh can only keep or narrow the scopes")
    _check_resource(resource, token.resource)
    token.used_at = now
    # The previous access tokens of the grant end with the rotation: one live pair at a time.
    await session.execute(
        update(OAuthToken)
        .where(
            OAuthToken.grant_id == grant.id,
            OAuthToken.kind == "access",
            OAuthToken.revoked_at.is_(None),
            OAuthToken.expires_at > now,
        )
        .values(revoked_at=now)
    )
    return await _issue(session, grant, scopes.ordered(narrowed), token.resource, now)


async def revoke_token(
    session: AsyncSession, secret: str, client_id: str | None, now: datetime
) -> None:
    """RFC 7009: revokes the grant of an access or refresh token; unknown tokens are ignored."""
    row = (
        await session.execute(
            select(OAuthToken.grant_id, OAuthClient.client_id)
            .join(OAuthGrant, OAuthGrant.id == OAuthToken.grant_id)
            .join(OAuthClient, OAuthClient.id == OAuthGrant.oauth_client_id)
            .where(
                OAuthToken.token_hash == hash_secret(secret),
                OAuthToken.kind.in_(("access", "refresh")),
            )
        )
    ).one_or_none()
    # A token of another client is left alone, as the RFC asks, without telling the caller.
    if row is None or (client_id is not None and row.client_id != client_id):
        return
    await revoke_grant(session, row.grant_id, now)
