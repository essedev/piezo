"""The OAuth endpoints at the origin root: discovery, /authorize, /token, /revoke, /register.

They speak OAuth, not the page's API: form bodies, `error` and `error_description` in JSON,
no session cookie. /authorize only records the request and sends the browser to the consent
page; errors it cannot send back to a trusted redirect URI are shown on that page instead.
"""

import base64
import binascii
import json
from datetime import UTC, datetime
from typing import Annotated
from urllib.parse import parse_qsl, unquote, urlencode

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.client_ip import client_ip
from app.core.config import get_settings
from app.core.db import get_session
from app.core.locale import say
from app.oauth import scopes
from app.oauth.authorization import AuthorizeParams, AuthorizeRefused, start_authorization
from app.oauth.client_metadata import InvalidClientMetadata, validate
from app.oauth.clients import register_client
from app.oauth.metadata import authorization_server_metadata, protected_resource_metadata
from app.oauth.throttle import RateLimited, check_and_record
from app.oauth.tokens import IssuedTokens, TokenRefused, exchange_code, refresh, revoke_token
from app.oauth.urls import MCP_PATH, RESOURCE_METADATA_PATH

router = APIRouter()

SessionDep = Annotated[AsyncSession, Depends(get_session)]

CONSENT_PAGE = "/consent"
NO_STORE = {"Cache-Control": "no-store", "Pragma": "no-cache"}
AUTHORIZE_PARAMS = (
    "response_type",
    "client_id",
    "redirect_uri",
    "scope",
    "state",
    "code_challenge",
    "code_challenge_method",
    "resource",
)


@router.get("/.well-known/oauth-authorization-server")
async def get_authorization_server_metadata() -> JSONResponse:
    """RFC 8414 metadata of the authorization server."""
    return JSONResponse(authorization_server_metadata())


# RFC 9728 path insertion for /mcp, and the root that clients try when that fails.
@router.get(RESOURCE_METADATA_PATH + MCP_PATH)
@router.get(RESOURCE_METADATA_PATH)
async def get_protected_resource_metadata() -> JSONResponse:
    """RFC 9728 metadata of the MCP resource."""
    return JSONResponse(protected_resource_metadata())


def _consent_page(**params: str) -> RedirectResponse:
    return RedirectResponse(f"{CONSENT_PAGE}?{urlencode(params)}", status_code=303)


@router.get("/authorize")
async def get_authorize(request: Request, session: SessionDep) -> Response:
    """Records an authorization request and sends the browser to the consent page."""
    now = datetime.now(UTC)
    try:
        await check_and_record(session, "authorize", client_ip(request), now)
    except RateLimited as limited:
        minutes = max(1, -(-limited.retry_after // 60))
        return PlainTextResponse(
            say(
                f"Too many authorization requests: try again in {minutes} min.",
                f"Troppe richieste di autorizzazione: riprova fra {minutes} minuti.",
            ),
            status_code=429,
            headers={"Retry-After": str(limited.retry_after)},
        )
    # The attempt counts even if what follows fails.
    await session.commit()
    query = request.query_params
    if any(len(query.getlist(name)) > 1 for name in AUTHORIZE_PARAMS):
        return _consent_page(error="invalid_request")
    params = AuthorizeParams(**{name: query.get(name) for name in AUTHORIZE_PARAMS})
    try:
        request_id = await start_authorization(session, params, now)
    except AuthorizeRefused as refused:
        await session.commit()  # a fetched metadata document stays cached
        target = refused.redirect()
        if target is None:
            return _consent_page(error=refused.error)
        return RedirectResponse(target, status_code=302)
    await session.commit()
    return _consent_page(request=request_id)


def _oauth_error(error: str, description: str, status: int = 400) -> JSONResponse:
    return JSONResponse(
        {"error": error, "error_description": description}, status_code=status, headers=NO_STORE
    )


async def _form(request: Request) -> dict[str, str]:
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type != "application/x-www-form-urlencoded":
        raise TokenRefused("invalid_request", "the body must be application/x-www-form-urlencoded")
    try:
        pairs = parse_qsl((await request.body()).decode(), keep_blank_values=True)
    except UnicodeDecodeError:
        raise TokenRefused("invalid_request", "the body is not UTF-8") from None
    form = dict(pairs)
    if len(form) != len(pairs):
        raise TokenRefused("invalid_request", "a parameter is repeated")
    return form


def _client_id(request: Request, form: dict[str, str]) -> str | None:
    # Public clients send client_id in the body; some send it as an HTTP Basic user instead.
    basic = request.headers.get("authorization", "")
    from_header = None
    if basic.lower().startswith("basic "):
        try:
            decoded = base64.b64decode(basic[6:], validate=True).decode()
        except binascii.Error, UnicodeDecodeError:
            raise TokenRefused("invalid_request", "malformed Basic authorization") from None
        from_header = unquote(decoded.partition(":")[0])
    in_body = form.get("client_id")
    if from_header and in_body and from_header != in_body:
        raise TokenRefused("invalid_request", "client_id differs between header and body")
    return in_body or from_header


def _tokens(issued: IssuedTokens) -> JSONResponse:
    return JSONResponse(
        {
            "access_token": issued.access_token,
            "token_type": "Bearer",
            "expires_in": issued.expires_in,
            "refresh_token": issued.refresh_token,
            "scope": scopes.to_string(issued.scopes),
        },
        headers=NO_STORE,
    )


@router.post("/token")
async def post_token(request: Request, session: SessionDep) -> JSONResponse:
    """Authorization code (PKCE S256) and refresh token grants, public clients only."""
    now = datetime.now(UTC)
    try:
        form = await _form(request)
        client_id = _client_id(request, form)
        if not client_id:
            raise TokenRefused("invalid_request", "client_id is required")
        match form.get("grant_type"):
            case "authorization_code":
                code = form.get("code")
                if not code:
                    raise TokenRefused("invalid_request", "code is required")
                issued = await exchange_code(
                    session,
                    code=code,
                    client_id=client_id,
                    redirect_uri=form.get("redirect_uri"),
                    code_verifier=form.get("code_verifier"),
                    resource=form.get("resource"),
                    now=now,
                )
            case "refresh_token":
                token = form.get("refresh_token")
                if not token:
                    raise TokenRefused("invalid_request", "refresh_token is required")
                issued = await refresh(
                    session,
                    refresh_token=token,
                    client_id=client_id,
                    scope=form.get("scope"),
                    resource=form.get("resource"),
                    now=now,
                )
            case _:
                raise TokenRefused("unsupported_grant_type", "authorization_code or refresh_token")
    except TokenRefused as refused:
        # A replay revoked the grant on its way to this error: that must stick.
        await session.commit()
        return _oauth_error(refused.error, refused.description)
    await session.commit()
    return _tokens(issued)


@router.post("/revoke")
async def post_revoke(request: Request, session: SessionDep) -> Response:
    """RFC 7009: revokes the grant of a token; 200 even for unknown tokens."""
    try:
        form = await _form(request)
        client_id = _client_id(request, form)
    except TokenRefused as refused:
        return _oauth_error(refused.error, refused.description)
    token = form.get("token")
    if not token:
        return _oauth_error("invalid_request", "token is required")
    await revoke_token(session, token, client_id, datetime.now(UTC))
    await session.commit()
    return Response(status_code=200, headers=NO_STORE)


@router.post("/register")
async def post_register(request: Request, session: SessionDep) -> JSONResponse:
    """RFC 7591 dynamic registration of a public client, when enabled (deprecated by MCP)."""
    if not get_settings().oauth_dynamic_registration:
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    now = datetime.now(UTC)
    try:
        await check_and_record(session, "register", client_ip(request), now)
    except RateLimited as limited:
        return JSONResponse(
            {"error": "rate_limited", "error_description": str(limited)},
            status_code=429,
            headers={"Retry-After": str(limited.retry_after)},
        )
    await session.commit()
    try:
        metadata = validate(json.loads(await request.body()))
    except InvalidClientMetadata as error:
        return _oauth_error(error.error, str(error))
    except ValueError:
        return _oauth_error("invalid_client_metadata", "the body must be a JSON object")
    if metadata["scope"] is not None:
        try:
            scopes.parse(metadata["scope"])
        except scopes.UnknownScope as error:
            return _oauth_error("invalid_client_metadata", str(error))
    client = await register_client(session, metadata, now)
    await session.commit()
    body = {
        "client_id": client.client_id,
        "client_id_issued_at": int(now.timestamp()),
        "redirect_uris": metadata["redirect_uris"],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    }
    optional = {
        "client_name": metadata["client_name"],
        "logo_uri": metadata["logo_uri"],
        "scope": metadata["scope"],
    }
    body |= {k: v for k, v in optional.items() if v is not None}
    return JSONResponse(body, status_code=201, headers=NO_STORE)
