"""Render maintenance from the terminal.

    uv run python -m app.render.cli embed-missing

embed-missing computes the CLAP embedding of every render that has none, or one of an older
model: after the backend ran without the model files, or when the model changes. It loads its
own copy of the model (about 700 MB). Exit code 0 when every render has its embedding, 1 if CLAP
is unavailable or some embeddings failed.
"""

import argparse
import asyncio
import logging
import sys
from typing import TextIO

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.clap.encoder import ClapUnavailable
from app.core.db import get_engine, get_sessionmaker
from app.render.embedding import embed_missing


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="app.render.cli", description="Render di piezo.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("embed-missing", help="calcola gli embedding CLAP che mancano")
    return parser


async def run(
    argv: list[str], sessions: async_sessionmaker[AsyncSession], stdout: TextIO = sys.stdout
) -> int:
    """Runs one command against the database of the given session factory; the exit code."""
    _parser().parse_args(argv)
    try:
        done = await embed_missing(sessions)
    except ClapUnavailable as error:
        print(f"CLAP non disponibile: {error}", file=stdout)
        return 1
    print(f"embedding calcolati: {done.embedded}", file=stdout)
    if done.failed:
        print(f"falliti ({len(done.failed)}): {', '.join(map(str, done.failed))}", file=stdout)
        return 1
    return 0


async def _main(argv: list[str]) -> int:
    try:
        return await run(argv, get_sessionmaker())
    finally:
        await get_engine().dispose()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    sys.exit(asyncio.run(_main(sys.argv[1:])))
