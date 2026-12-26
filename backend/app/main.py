"""The FastAPI application."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Response, status
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.routing import Route

from app.audio.router import router as audio_router
from app.auth.origin import OriginGuard
from app.auth.passwords import warm_up
from app.auth.router import router as auth_router
from app.core.body_limit import BodyLimit
from app.core.config import get_settings
from app.core.db import get_engine, get_session, get_sessionmaker
from app.core.locale import PageLocale
from app.engine.catalog import get_catalog
from app.library.folders_router import router as folders_router
from app.library.live_api import router as live_api_router
from app.library.router import router as library_router
from app.library.voices_router import router as voices_router
from app.live.hub import LiveHub
from app.live.router import router as live_router
from app.mcp.endpoint import McpEndpoint, McpSlashRedirect
from app.mcp.server import build_server, running
from app.moments.router import router as moments_router
from app.moments.search_router import router as moments_search_router
from app.oauth.api import router as oauth_api_router
from app.oauth.cors import PublicCors
from app.oauth.router import router as oauth_router
from app.oauth.urls import MCP_PATH
from app.songs.render import fail_interrupted
from app.songs.render_router import router as song_renders_router
from app.songs.rounds_router import router as rounds_router
from app.songs.router import router as songs_router
from app.users.preferences import router as preferences_router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Fail at boot, not on the first edit, if engine.wasm is missing or unreadable.
    get_catalog()
    await warm_up()
    await fail_interrupted(get_sessionmaker())
    async with running(app):
        yield
    await get_engine().dispose()


class Health(BaseModel):
    """Whether the backend and its database answer."""

    status: Literal["ok", "unavailable"]
    database: bool


async def health(
    response: Response, session: Annotated[AsyncSession, Depends(get_session)]
) -> Health:
    """Liveness plus a round trip to Postgres; 503 when the database does not answer."""
    try:
        await session.execute(text("SELECT 1"))
    except SQLAlchemyError, OSError:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return Health(status="unavailable", database=False)
    return Health(status="ok", database=True)


def create_app() -> FastAPI:
    """A new application with its own hub of live sockets (tests make one per restart)."""
    app = FastAPI(title="piezo", lifespan=lifespan)
    app.state.live_hub = LiveHub(check_interval=get_settings().live_session_check_seconds)
    app.state.mcp = build_server()
    # Every unsafe request under /api passes the CSRF check, whatever router serves it.
    app.add_middleware(OriginGuard)
    app.add_middleware(BodyLimit)
    # Outermost: a 413 of the body limit still carries the CORS header a browser client needs.
    app.add_middleware(PublicCors)
    # Around them all: their refusals are read by people too.
    app.add_middleware(PageLocale)
    app.include_router(audio_router)
    app.include_router(auth_router)
    app.include_router(folders_router)
    app.include_router(library_router)
    app.include_router(voices_router)
    app.include_router(live_api_router)
    app.include_router(live_router)
    # Before the moments' own routes: /api/moments/search is not a moment id.
    app.include_router(moments_search_router)
    app.include_router(moments_router)
    app.include_router(oauth_router)
    app.include_router(oauth_api_router)
    app.include_router(preferences_router)
    app.include_router(songs_router)
    app.include_router(song_renders_router)
    app.include_router(rounds_router)
    app.get("/health")(health)
    # Exact path, any method: the SDK's transport decides what each method means.
    app.router.routes.append(Route(MCP_PATH, McpEndpoint(), include_in_schema=False))
    app.router.routes.append(Route(MCP_PATH + "/", McpSlashRedirect(), include_in_schema=False))
    return app


app = create_app()
