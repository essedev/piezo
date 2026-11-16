"""URL rules of the authorization server: issuer, resource, redirect URIs, client id URLs.

Pure functions. The issuer and the resource are built from PUBLIC_URL as exact strings, never
through a URL library that could add a trailing slash (RFC 9207 compares the issuer as a
string). Redirect URIs match exactly, except the port of a loopback http URI (OAuth 2.1:
terminal clients open a new port at every run).
"""

from urllib.parse import SplitResult, urlsplit

from app.core.config import get_settings

MCP_PATH = "/mcp"
RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource"
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "[::1]"})


def issuer() -> str:
    """The issuer identifier: the bare public origin, no trailing slash."""
    return get_settings().public_url


def resource() -> str:
    """The canonical URI of the MCP server, the only resource tokens are issued for."""
    return issuer() + MCP_PATH


def resource_metadata_url() -> str:
    """Where the protected resource metadata of /mcp is served (RFC 9728 path insertion)."""
    return issuer() + RESOURCE_METADATA_PATH + MCP_PATH


def public_host() -> str:
    """The host of the public origin, without its port (an IPv6 address keeps its brackets)."""
    url = _split(issuer())
    assert url is not None
    return _host(url)


def canonical_resource(value: str) -> str | None:
    """The resource a client asked for, if it is this server's; scheme and host case ignored."""
    try:
        url = urlsplit(value)
    except ValueError:
        return None
    if url.query or url.fragment or "#" in value:
        return None
    lowered = f"{url.scheme.lower()}://{url.netloc.lower()}{url.path}"
    return resource() if lowered == resource() else None


def _split(uri: str) -> SplitResult | None:
    try:
        url = urlsplit(uri)
        url.port  # noqa: B018 - raises ValueError on a malformed port
    except ValueError:
        return None
    return url


def is_loopback(uri: str) -> bool:
    """Whether a redirect URI points to this computer over plain http."""
    url = _split(uri)
    return url is not None and url.scheme == "http" and _host(url) in LOOPBACK_HOSTS


def _host(url: SplitResult) -> str:
    host = url.netloc.rpartition("@")[2]
    if host.startswith("["):
        return host[: host.find("]") + 1]
    return host.rsplit(":", 1)[0] if ":" in host else host


def valid_redirect_uri(uri: str) -> bool:
    """Whether a client may register this redirect URI: https, or http on loopback; no fragment.

    The MCP specification allows nothing else, so custom schemes are refused.
    """
    url = _split(uri)
    if url is None or url.fragment or "#" in uri or "@" in url.netloc or not url.netloc:
        return False
    return url.scheme == "https" or is_loopback(uri)


def redirect_matches(presented: str, registered: str) -> bool:
    """Whether a presented redirect URI is the registered one (any port on loopback http)."""
    if presented == registered:
        return True
    if not (is_loopback(presented) and is_loopback(registered)):
        return False
    a, b = _split(presented), _split(registered)
    assert a is not None and b is not None
    same = (a.scheme, _host(a), a.path, a.query, a.fragment)
    return same == (b.scheme, _host(b), b.path, b.query, b.fragment)


def is_metadata_document_id(client_id: str) -> bool:
    """Whether a client_id is a URL, so its metadata is a document to fetch."""
    return client_id.startswith("https://")


def valid_metadata_document_url(client_id: str) -> bool:
    """Whether a client_id URL is acceptable: https, a path, no user, fragment or dot segments."""
    url = _split(client_id)
    if url is None or url.scheme != "https" or not url.hostname:
        return False
    if url.fragment or "#" in client_id or "@" in url.netloc or "\\" in client_id:
        return False
    segments = url.path.split("/")
    return url.path not in ("", "/") and not ({".", ".."} & set(segments))
