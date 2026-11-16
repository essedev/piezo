"""Validation of client metadata, from a Client ID Metadata Document or a dynamic registration.

Only public clients exist here: no secret, `none` as the token endpoint auth method. What is
kept is what the consent page and the redirect check need, normalized.
"""

from typing import Any, TypedDict

from app.oauth import scopes
from app.oauth.urls import valid_redirect_uri

MAX_NAME_LENGTH = 120
MAX_REDIRECT_URIS = 20
MAX_URI_LENGTH = 2048
REDIRECT_ERROR = "invalid_redirect_uri"


class ClientMetadata(TypedDict):
    """The stored metadata of a client (oauth_client.metadata)."""

    client_name: str | None
    redirect_uris: list[str]
    logo_uri: str | None
    # As declared by the client, None when it declares none (then every scope is allowed).
    scope: str | None


class InvalidClientMetadata(ValueError):
    """The metadata cannot be accepted; the message says why, for the client's developer."""

    def __init__(self, message: str, error: str = "invalid_client_metadata") -> None:
        super().__init__(message)
        # The RFC 7591 error code of a refused registration.
        self.error = error


def validate(data: Any) -> ClientMetadata:
    """The normalized metadata of a JSON object; raises InvalidClientMetadata."""
    if not isinstance(data, dict):
        raise InvalidClientMetadata("client metadata must be a JSON object")
    if data.get("client_secret") is not None:
        raise InvalidClientMetadata("only public clients are supported: no client_secret")
    method = data.get("token_endpoint_auth_method")
    if method not in (None, "none"):
        raise InvalidClientMetadata("token_endpoint_auth_method must be none (public client)")
    grant_types = data.get("grant_types")
    if grant_types is not None and (
        not isinstance(grant_types, list) or "authorization_code" not in grant_types
    ):
        raise InvalidClientMetadata("grant_types must include authorization_code")
    response_types = data.get("response_types")
    if response_types is not None and (
        not isinstance(response_types, list) or "code" not in response_types
    ):
        raise InvalidClientMetadata("response_types must include code")
    return ClientMetadata(
        client_name=_name(data.get("client_name")),
        redirect_uris=_redirect_uris(data.get("redirect_uris")),
        logo_uri=_logo(data.get("logo_uri")),
        scope=_scope(data.get("scope")),
    )


def allowed_scopes(metadata: ClientMetadata) -> frozenset[str]:
    """What the client may ask for: its declared scopes expanded, or all when it declares none."""
    declared = metadata["scope"]
    if declared is None:
        return frozenset(scopes.SCOPES)
    return scopes.expand(set(declared.split()) & set(scopes.SCOPES))


def _name(value: Any) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    # Control characters could fake lines on the consent screen.
    clean = "".join(c for c in value.strip() if c.isprintable())
    return clean[:MAX_NAME_LENGTH] or None


def _redirect_uris(value: Any) -> list[str]:
    if not isinstance(value, list) or not value:
        raise InvalidClientMetadata("redirect_uris must be a non-empty list", REDIRECT_ERROR)
    if len(value) > MAX_REDIRECT_URIS:
        raise InvalidClientMetadata(f"at most {MAX_REDIRECT_URIS} redirect_uris", REDIRECT_ERROR)
    for uri in value:
        if not isinstance(uri, str) or len(uri) > MAX_URI_LENGTH or not valid_redirect_uri(uri):
            raise InvalidClientMetadata(
                f"invalid redirect URI {uri!r}: https, or http on 127.0.0.1, localhost or [::1]",
                REDIRECT_ERROR,
            )
    return list(dict.fromkeys(value))


def _logo(value: Any) -> str | None:
    # Shown on the consent page only over https, and never a data: or javascript: URL.
    if isinstance(value, str) and value.startswith("https://") and len(value) <= MAX_URI_LENGTH:
        return value
    return None


def _scope(value: Any) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise InvalidClientMetadata("scope must be a space-separated string")
    return " ".join(value.split())[:MAX_URI_LENGTH] or None
