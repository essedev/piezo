"""The permissions an MCP client can be granted, and how one implies another.

`patch:write` implies `patch:read`: implications are expanded when a grant or token is made,
so checking a token is a plain set inclusion.
"""

from collections.abc import Iterable

READ = "patch:read"
WRITE = "patch:write"

# Published order: metadata, challenges and the consent page list them like this.
SCOPES: tuple[str, ...] = (READ, WRITE)

_IMPLIES: dict[str, frozenset[str]] = {WRITE: frozenset({READ})}


class UnknownScope(ValueError):
    """A scope string names a permission the server does not have."""


def expand(scopes: Iterable[str]) -> frozenset[str]:
    """The scopes with everything they imply."""
    result = set(scopes)
    for scope in list(result):
        result |= _IMPLIES.get(scope, frozenset())
    return frozenset(result)


def ordered(scopes: Iterable[str]) -> list[str]:
    """The scopes in published order, without duplicates."""
    wanted = set(scopes)
    return [scope for scope in SCOPES if scope in wanted]


def parse(scope: str | None) -> frozenset[str] | None:
    """The scopes of a space-separated `scope` parameter; None when absent or blank."""
    if scope is None or not scope.strip():
        return None
    names = frozenset(scope.split())
    unknown = names - set(SCOPES)
    if unknown:
        raise UnknownScope(f"unknown scope: {' '.join(sorted(unknown))}")
    return names


def to_string(scopes: Iterable[str]) -> str:
    """The `scope` parameter of a set of scopes."""
    return " ".join(ordered(scopes))
