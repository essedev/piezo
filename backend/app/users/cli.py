"""Account management from the terminal, the way in while registration is closed (a self-hosted
piezo makes its first account in the page, app/auth/first_account.py).

    uv run python -m app.users.cli create --email ada@example.com --name Ada
    uv run python -m app.users.cli set-password --email ada@example.com
    uv run python -m app.users.cli deactivate --email ada@example.com

Its messages are in English. The password is asked without echo, twice; --password-stdin reads
it from the first line of standard input instead, for scripts (the E2E setup). Exit code 0 on
success, 1 on error.
"""

import argparse
import asyncio
import getpass
import sys
from datetime import UTC, datetime
from typing import TextIO

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.auth.passwords import WeakPassword
from app.core.db import get_engine, get_sessionmaker
from app.users.service import UserError, create_user, deactivate_user, set_password


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="app.users.cli", description="The accounts of piezo.")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create", help="creates a user")
    create.add_argument("--email", required=True)
    create.add_argument("--name", required=True, help="the name to show")
    create.add_argument("--password-stdin", action="store_true")
    reset = commands.add_parser("set-password", help="changes the password and closes the sessions")
    reset.add_argument("--email", required=True)
    reset.add_argument("--password-stdin", action="store_true")
    deactivate = commands.add_parser("deactivate", help="deactivates a user and their logins")
    deactivate.add_argument("--email", required=True)
    return parser


def _read_password(from_stdin: bool, stdin: TextIO) -> str:
    if from_stdin:
        return stdin.readline().rstrip("\r\n")
    password = getpass.getpass("Password: ")
    if getpass.getpass("Repeat the password: ") != password:
        raise UserError("the two passwords do not match")
    return password


async def run(
    argv: list[str],
    sessions: async_sessionmaker[AsyncSession],
    stdin: TextIO = sys.stdin,
    stdout: TextIO = sys.stdout,
) -> int:
    """Runs one command against the database of the given session factory; the exit code."""
    args = _parser().parse_args(argv)
    now = datetime.now(UTC)
    try:
        async with sessions() as session, session.begin():
            match args.command:
                case "create":
                    password = _read_password(args.password_stdin, stdin)
                    user = await create_user(session, args.email, args.name, password)
                    message = f"created {user.email} ({user.id})"
                case "set-password":
                    password = _read_password(args.password_stdin, stdin)
                    user = await set_password(session, args.email, password, now)
                    message = f"password changed for {user.email}, sessions closed"
                case _:
                    user = await deactivate_user(session, args.email, now)
                    message = f"deactivated {user.email}, logins revoked"
    except (UserError, WeakPassword) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    print(message, file=stdout)
    return 0


async def _main() -> int:
    try:
        return await run(sys.argv[1:], get_sessionmaker())
    finally:
        await get_engine().dispose()


if __name__ == "__main__":
    sys.exit(asyncio.run(_main()))
