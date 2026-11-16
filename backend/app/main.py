"""The FastAPI application."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Response, status
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.origin import OriginGuard
from app.auth.passwords import warm_up
from app.auth.router import router as auth_router
from app.core.db import get_engine, get_session
from app.engine.catalog import get_catalog


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Fail at boot, not on the first edit, if engine.wasm is missing or unreadable.
    get_catalog()
    await warm_up()
    yield
    await get_engine().dispose()


app = FastAPI(title="piezo", lifespan=lifespan)
# Every unsafe request under /api passes the CSRF check, whatever router serves it.
app.add_middleware(OriginGuard)
app.include_router(auth_router)


class Health(BaseModel):
    """Whether the backend and its database answer."""

    status: Literal["ok", "unavailable"]
    database: bool


@app.get("/health")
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
