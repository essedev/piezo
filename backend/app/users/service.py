"""Accounts: create, reset the password, deactivate. Registration is closed: these are called by
the CLI (app/users/cli.py) and, for the first account of a self-hosted piezo only, by
app/auth/first_account.py. Every function runs in the caller's transaction.
"""

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.passwords import check_strength, hash_password
from app.auth.sessions import revoke_user_sessions
from app.core.locale import say
from app.oauth.tokens import revoke_user_grants
from app.users.models import User


class UserError(Exception):
    """An account operation that cannot be done, with a message for the operator."""


def _no_active_user(email: str) -> str:
    known = normalize_email(email)
    return say(f"no active user with email {known}", f"nessun utente attivo con email {known}")


def normalize_email(email: str) -> str:
    """The email as stored: trimmed and lowercased."""
    return email.strip().lower()


def _check_email(email: str) -> None:
    local, at, domain = email.partition("@")
    if not (local and at and domain) or "@" in domain or any(c.isspace() for c in email):
        raise UserError(say(f"invalid email: {email!r}", f"email non valida: {email!r}"))


async def active_user(session: AsyncSession, email: str) -> User | None:
    """The non-deleted user with this email, if any."""
    return await session.scalar(
        select(User).where(User.email == normalize_email(email), User.deleted_at.is_(None))
    )


async def create_user(session: AsyncSession, email: str, display_name: str, password: str) -> User:
    """A new account; refuses an email already taken by an active user."""
    email = normalize_email(email)
    _check_email(email)
    if not display_name.strip():
        raise UserError(say("the name cannot be empty", "il nome non può essere vuoto"))
    check_strength(password)
    if await active_user(session, email) is not None:
        raise UserError(
            say(
                f"there is already a user with email {email}",
                f"esiste già un utente con email {email}",
            )
        )
    user = User(
        email=email, display_name=display_name.strip(), password_hash=await hash_password(password)
    )
    session.add(user)
    await session.flush()
    return user


async def set_password(session: AsyncSession, email: str, password: str, now: datetime) -> User:
    """Replaces the password and logs the user out everywhere."""
    check_strength(password)
    user = await active_user(session, email)
    if user is None:
        raise UserError(_no_active_user(email))
    user.password_hash = await hash_password(password)
    await revoke_user_sessions(session, user.id, now)
    await session.flush()
    return user


async def deactivate_user(session: AsyncSession, email: str, now: datetime) -> User:
    """Soft-deletes the user and revokes every access they granted, in one transaction."""
    user = await active_user(session, email)
    if user is None:
        raise UserError(_no_active_user(email))
    user.deleted_at = now
    await revoke_user_sessions(session, user.id, now)
    # MCP clients lose their grants in the same transaction: every token they hold dies.
    await revoke_user_grants(session, user.id, now)
    await session.flush()
    return user
