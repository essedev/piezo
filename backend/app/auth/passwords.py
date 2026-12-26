"""Password hashing with argon2 (argon2-cffi defaults, RFC 9106 low-memory profile).

Hashing costs tens of milliseconds of CPU on purpose: it runs in a worker thread, never on
the event loop.
"""

import asyncio
from functools import cache

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.locale import say

MIN_PASSWORD_LENGTH = 12

_hasher = PasswordHasher()


class WeakPassword(ValueError):
    """The password is too short to be accepted."""


def check_strength(password: str) -> None:
    """Raises WeakPassword when the password is under the minimum length."""
    if len(password) < MIN_PASSWORD_LENGTH:
        raise WeakPassword(
            say(
                f"the password needs at least {MIN_PASSWORD_LENGTH} characters",
                f"la password deve avere almeno {MIN_PASSWORD_LENGTH} caratteri",
            )
        )


async def hash_password(password: str) -> str:
    """The argon2 hash of a password, with its parameters and salt."""
    return await asyncio.to_thread(_hasher.hash, password)


@cache
def _dummy_hash() -> str:
    return _hasher.hash("piezo-dummy-password")


async def warm_up() -> None:
    """Computes the dummy hash at boot, so the first unknown email is not slower than the rest."""
    await asyncio.to_thread(_dummy_hash)


async def verify_password(password_hash: str | None, password: str) -> bool:
    """Whether the password matches; None (unknown email) burns the same time and fails."""

    def verify() -> bool:
        try:
            return _hasher.verify(password_hash or _dummy_hash(), password) and (
                password_hash is not None
            )
        except VerificationError, InvalidHashError:
            return False

    return await asyncio.to_thread(verify)


def needs_rehash(password_hash: str) -> bool:
    """Whether the hash was made with parameters older than the current ones."""
    return _hasher.check_needs_rehash(password_hash)
