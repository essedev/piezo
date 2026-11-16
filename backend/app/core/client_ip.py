"""The address of the client of a request, the key of the login and OAuth rate limits."""

from starlette.requests import HTTPConnection


def client_ip(connection: HTTPConnection) -> str:
    """The client's IP, or "unknown" when the server does not know it.

    Behind a reverse proxy this is the proxy's address unless uvicorn trusts its headers
    (--proxy-headers with --forwarded-allow-ips): the production setup has to set it.
    """
    return connection.client.host if connection.client else "unknown"
