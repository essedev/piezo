"""Fetching Client ID Metadata Documents, hardened: /authorize is public, so this is a way in.

- The host is resolved once, by `resolve_host` (the one function tests replace), and every
  address must be public: no loopback, private, link-local, shared or reserved ranges.
- The connection goes to the resolved address, with the host name only in SNI and the Host
  header: a DNS answer that changes between the check and the connection (rebinding) is
  never used. The certificate is still verified against the host name.
- No redirects, at most 64 KiB (counted on the raw body, compression refused), 5 seconds for
  the whole fetch, resolution included. The document must declare the exact URL it was
  fetched from as its client_id.
- The caller caches the copy for what Cache-Control allows, at most 60 minutes.
"""

import asyncio
import ipaddress
import json
import socket
from dataclasses import dataclass
from datetime import timedelta
from urllib.parse import urlsplit, urlunsplit

import httpx

from app.oauth.client_metadata import ClientMetadata, InvalidClientMetadata, validate

FETCH_TIMEOUT = 5.0
MAX_DOCUMENT_BYTES = 64 * 1024
MAX_CACHE = timedelta(minutes=60)
DEFAULT_CACHE = timedelta(minutes=10)


class MetadataDocumentError(Exception):
    """The document could not be fetched or is not acceptable; the message says why."""


@dataclass(frozen=True)
class FetchedDocument:
    """A validated metadata document and how long its copy may be kept."""

    metadata: ClientMetadata
    cache_for: timedelta


async def resolve_host(host: str, port: int) -> list[str]:
    """Every address the host name resolves to. Isolated so tests replace only this lookup."""
    infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(str(info[4][0]) for info in infos))


def open_transport() -> httpx.AsyncBaseTransport:
    """The HTTP transport of the fetch (tests replace it to serve documents without a network)."""
    return httpx.AsyncHTTPTransport(retries=0)


def is_public_address(address: str) -> bool:
    """Whether an IP address is globally routable, an IPv4-mapped IPv6 judged as its IPv4."""
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def cache_lifetime(cache_control: str | None) -> timedelta:
    """How long a copy may be kept, from Cache-Control: max-age, capped at MAX_CACHE."""
    directives = [part.strip().lower() for part in (cache_control or "").split(",")]
    if "no-store" in directives or "no-cache" in directives:
        return timedelta(0)
    for directive in directives:
        name, _, value = directive.partition("=")
        if name == "max-age" and value.strip('"').isdigit():
            return min(timedelta(seconds=int(value.strip('"'))), MAX_CACHE)
    return DEFAULT_CACHE


async def fetch_metadata_document(client_id: str) -> FetchedDocument:
    """The validated document at a client_id URL; raises MetadataDocumentError."""
    try:
        async with asyncio.timeout(FETCH_TIMEOUT):
            body, cache_control = await _fetch(client_id)
    except TimeoutError:
        raise MetadataDocumentError("the metadata document did not arrive in time") from None
    except (httpx.HTTPError, OSError) as error:
        message = f"the metadata document could not be fetched: {error}"
        raise MetadataDocumentError(message) from None
    try:
        data = json.loads(body)
    except ValueError:
        raise MetadataDocumentError("the metadata document is not JSON") from None
    if not isinstance(data, dict) or data.get("client_id") != client_id:
        raise MetadataDocumentError("the metadata document must declare its own URL as client_id")
    try:
        metadata = validate(data)
    except InvalidClientMetadata as error:
        raise MetadataDocumentError(str(error)) from None
    return FetchedDocument(metadata=metadata, cache_for=cache_lifetime(cache_control))


async def _fetch(client_id: str) -> tuple[bytes, str | None]:
    url = urlsplit(client_id)
    host = url.hostname
    if host is None:
        raise MetadataDocumentError("the client_id URL has no host")
    port = url.port or 443
    addresses = await resolve_host(host, port)
    if not addresses or not all(is_public_address(a) for a in addresses):
        raise MetadataDocumentError("the client_id host does not resolve to public addresses")
    pinned = addresses[0]
    netloc = f"[{pinned}]:{port}" if ":" in pinned else f"{pinned}:{port}"
    target = urlunsplit(("https", netloc, url.path, url.query, ""))
    headers = {"Host": url.netloc, "Accept": "application/json", "Accept-Encoding": "identity"}
    async with httpx.AsyncClient(
        transport=open_transport(), follow_redirects=False, trust_env=False, timeout=FETCH_TIMEOUT
    ) as http:
        request = http.build_request(
            "GET", target, headers=headers, extensions={"sni_hostname": host}
        )
        response = await http.send(request, stream=True)
        try:
            if response.status_code != 200:
                raise MetadataDocumentError(
                    f"the metadata document answered {response.status_code}, not 200"
                )
            if response.headers.get("content-encoding", "identity").lower() != "identity":
                raise MetadataDocumentError("the metadata document must not be compressed")
            declared = response.headers.get("content-length", "0")
            if declared.isdigit() and int(declared) > MAX_DOCUMENT_BYTES:
                raise MetadataDocumentError("the metadata document is larger than 64 KiB")
            body = bytearray()
            async for chunk in response.aiter_raw():
                body += chunk
                if len(body) > MAX_DOCUMENT_BYTES:
                    raise MetadataDocumentError("the metadata document is larger than 64 KiB")
        finally:
            await response.aclose()
    return bytes(body), response.headers.get("cache-control")
