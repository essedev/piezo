"""Render maintenance from the terminal.

    uv run python -m app.render.cli embed-missing
    uv run python -m app.render.cli refresh-features

embed-missing computes the CLAP embedding of every render that has none, or one of an older
model, the mixes of song renders included: after the backend ran without the model files, or
when the model changes. It loads its own copy of the model (about 700 MB). Exit code 0 when
every render has its embedding, 1 if CLAP is unavailable or some embeddings failed.

refresh-features measures again, from the stored audio, the renders whose features are of an
older FEATURES_VERSION (app/render/features.py).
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
from app.render.service import refresh_features
from app.songs.render import embed_missing_songs


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="app.render.cli", description="The renders of piezo.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("embed-missing", help="computes the missing CLAP embeddings")
    commands.add_parser(
        "refresh-features",
        help="measures again the features of an old version from the stored audio",
    )
    return parser


async def run(
    argv: list[str], sessions: async_sessionmaker[AsyncSession], stdout: TextIO = sys.stdout
) -> int:
    """Runs one command against the database of the given session factory; the exit code."""
    command = _parser().parse_args(argv).command
    if command == "refresh-features":
        print(f"features measured again: {await refresh_features(sessions)}", file=stdout)
        return 0
    try:
        done = await embed_missing(sessions)
        songs = await embed_missing_songs(sessions)
    except ClapUnavailable as error:
        print(f"CLAP not available: {error}", file=stdout)
        return 1
    print(f"embeddings computed: {done.embedded}", file=stdout)
    print(f"embeddings of songs computed: {songs}", file=stdout)
    if done.failed:
        print(f"failed ({len(done.failed)}): {', '.join(map(str, done.failed))}", file=stdout)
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
