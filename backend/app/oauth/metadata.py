"""The two discovery documents: authorization server (RFC 8414) and protected resource (RFC 9728).

Built as plain dicts from the issuer string, so no URL type can add a trailing slash to it.
Besides the standard fields they declare what real clients look for: metadata documents
supported, `iss` in authorization responses, and `none` among the auth methods (without it
public clients such as Claude Code ignore metadata documents and fall back to registration).
"""

from typing import Any

from app.core.config import get_settings
from app.oauth.scopes import SCOPES
from app.oauth.urls import issuer, resource

AUTHORIZE_PATH = "/authorize"
TOKEN_PATH = "/token"
REGISTER_PATH = "/register"
REVOKE_PATH = "/revoke"


def authorization_server_metadata() -> dict[str, Any]:
    """The RFC 8414 document at /.well-known/oauth-authorization-server."""
    base = issuer()
    document: dict[str, Any] = {
        "issuer": base,
        "authorization_endpoint": base + AUTHORIZE_PATH,
        "token_endpoint": base + TOKEN_PATH,
        "revocation_endpoint": base + REVOKE_PATH,
        "scopes_supported": list(SCOPES),
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "code_challenge_methods_supported": ["S256"],
        "client_id_metadata_document_supported": True,
        "authorization_response_iss_parameter_supported": True,
    }
    if get_settings().oauth_dynamic_registration:
        document["registration_endpoint"] = base + REGISTER_PATH
    return document


def protected_resource_metadata() -> dict[str, Any]:
    """The RFC 9728 document of /mcp."""
    return {
        "resource": resource(),
        "authorization_servers": [issuer()],
        "scopes_supported": list(SCOPES),
        "bearer_methods_supported": ["header"],
        "resource_name": "piezo",
    }
