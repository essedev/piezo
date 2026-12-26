"""WS /ws/live end to end: real login cookies, real Origin, real Postgres, one app per "process".

The rows are committed for real (the socket handles each message in its own transaction), under
a new user per test.
"""

import asyncio
import json
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from httpx_ws import AsyncWebSocketSession, WebSocketDisconnect, aconnect_ws
from httpx_ws.transport import ASGIWebSocketTransport
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.auth.deps import COOKIE_NAME
from app.core.db import get_session, get_sessionmaker
from app.engine.catalog import Catalog
from app.live.hub import LiveHub
from app.main import create_app
from app.patch.operation_models import OPERATIONS
from app.patch.operations import apply_operations
from app.patch.schema import Patch
from app.users.models import User
from app.users.service import create_user, deactivate_user
from tests.test_live_patch import BASE

ORIGIN = "http://localhost:4690"
PASSWORD = "correct horse battery"
TIMEOUT = 5.0

type Message = dict[str, Any]


@pytest.fixture
def sessions(db_engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(db_engine, expire_on_commit=False)


@pytest.fixture
def make_app(
    sessions: async_sessionmaker[AsyncSession],
) -> Callable[[float], FastAPI]:
    """A new application (a backend "process") on the test database."""

    def make(check_interval: float = 30.0) -> FastAPI:
        app = create_app()
        app.state.live_hub = LiveHub(check_interval=check_interval)

        async def session() -> AsyncIterator[AsyncSession]:
            async with sessions() as s:
                yield s

        app.dependency_overrides[get_session] = session
        app.dependency_overrides[get_sessionmaker] = lambda: sessions
        return app

    return make


@pytest.fixture
async def user(sessions: async_sessionmaker[AsyncSession]) -> User:
    async with sessions() as session:
        created = await create_user(session, f"{uuid.uuid4().hex}@example.com", "Ada", PASSWORD)
        await session.commit()
    return created


@asynccontextmanager
async def browser(app: FastAPI, origin: str | None = ORIGIN) -> AsyncIterator[AsyncClient]:
    """A client on the app with its own cookie jar, like a browser profile, in Italian."""
    headers = {"X-Piezo-Language": "it"}
    if origin:
        headers["Origin"] = origin
    async with AsyncClient(
        transport=ASGIWebSocketTransport(app), base_url="http://test", headers=headers
    ) as client:
        yield client


async def log_in(client: AsyncClient, user: User) -> None:
    response = await client.post(
        "/api/auth/login", json={"email": user.email, "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    assert COOKIE_NAME in client.cookies


def socket(client: AsyncClient) -> AbstractAsyncContextManager[AsyncWebSocketSession]:
    return aconnect_ws("http://test/ws/live", client, max_message_size_bytes=1 << 22)


async def receive(ws: AsyncWebSocketSession) -> Message:
    message: Message = await ws.receive_json(timeout=TIMEOUT)
    return message


async def receive_all(ws: AsyncWebSocketSession, count: int) -> list[Message]:
    return [await receive(ws) for _ in range(count)]


async def closed_with(ws: AsyncWebSocketSession) -> int:
    with pytest.raises(WebSocketDisconnect) as closed:
        await receive(ws)
    return closed.value.code


def base_patch() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(BASE.read_text())
    return data


def cutoff(value: float, request_id: str | None = None, key: str | None = None) -> Message:
    op = {"op": "set_param", "module": "prisma-1", "param": "cutoff", "value": value}
    message: Message = {
        "type": "apply",
        "id": request_id or uuid.uuid4().hex,
        "base_version": 0,
        "ops": [op],
    }
    if key:
        message["coalesce_key"] = key
    return message


async def joined_empty(ws: AsyncWebSocketSession) -> None:
    """Waits for a socket's opening snapshot, before any patch exists.

    A socket joins its user's pages only after the handshake: until its snapshot arrives,
    another page's init may come first, and then this socket gets one snapshot instead of two.
    """
    assert (await receive(ws))["patch"] is None


async def initialized(ws: AsyncWebSocketSession) -> Message:
    """Reads the empty snapshot, sends init with the base patch, returns the new snapshot."""
    first = await receive(ws)
    assert first["patch"] is None
    await ws.send_json({"type": "init", "patch": base_patch()})
    return await receive(ws)


async def test_handshake_needs_a_session_and_an_allowed_origin(
    make_app: Callable[..., FastAPI], user: User
) -> None:
    app = make_app()
    async with browser(app) as anonymous, socket(anonymous) as ws:
        assert await closed_with(ws) == 1008
    async with browser(app) as page:
        await log_in(page, user)
        token = page.cookies[COOKIE_NAME]
        page.cookies.set(COOKIE_NAME, "forged")
        async with socket(page) as ws:
            assert await closed_with(ws) == 1008
    # A valid cookie from another site's page, or with no Origin at all.
    for origin in ("https://evil.example", None):
        async with browser(app, origin=origin) as other:
            other.cookies.set(COOKIE_NAME, token)
            async with socket(other) as ws:
                assert await closed_with(ws) == 1008
    async with browser(app) as page:
        page.cookies.set(COOKIE_NAME, token)
        async with socket(page) as ws:
            assert (await receive(ws))["type"] == "snapshot"


async def test_init_only_when_there_is_no_live_patch(
    make_app: Callable[..., FastAPI], user: User
) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as a, socket(client) as b:
            assert (await receive(b))["patch"] is None
            # Editing before init is refused.
            await a.send_json(cutoff(700, "early"))
            snapshot_a = await receive(a)
            reject = await receive(a)
            assert reject["type"] == "reject"
            assert (reject["id"], reject["version"]) == ("early", None)

            await a.send_json({"type": "init", "patch": base_patch()})
            created_a, created_b = await receive(a), await receive(b)
            for created in (created_a, created_b):
                assert created["type"] == "snapshot"
                assert (created["version"], created["patch"]) == (0, base_patch())
                assert (created["can_undo"], created["can_redo"]) == (False, False)
            assert created_a["client"] == snapshot_a["client"] != created_b["client"]

            # A second init (another tab that raced) changes nothing and gets no answer.
            other = {**base_patch(), "modules": [], "cables": []}
            other["layout"] = {"modules": {}}
            await b.send_json({"type": "init", "patch": other})
            await b.send_json(cutoff(800))
            change = await receive(b)
            assert (change["type"], change["version"]) == ("change", 1)


async def test_an_apply_reaches_every_socket_of_the_user(
    make_app: Callable[..., FastAPI], user: User
) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as a:
            snapshot = await initialized(a)
            async with socket(client) as b:
                assert (await receive(b))["version"] == 0
                await a.send_json(cutoff(700, "r1", key="param:prisma-1.cutoff"))
                for ws in (a, b):
                    assert await receive(ws) == {
                        "type": "change",
                        "version": 1,
                        "ops": cutoff(700)["ops"],
                        "kind": "do",
                        "actor": "user",
                        "client": snapshot["client"],
                        "client_name": None,
                        "id": "r1",
                        "note": None,
                        "can_undo": True,
                        "can_redo": False,
                        "document": {"id": None, "name": None, "dirty": True},
                    }


async def test_an_invalid_group_is_rejected_without_side_effects(
    make_app: Callable[..., FastAPI], user: User
) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as a, socket(client) as b:
            await joined_empty(b)
            await initialized(a)
            await receive(b)
            bad = {
                "type": "apply",
                "id": "bad",
                "base_version": 0,
                "ops": [cutoff(900)["ops"][0], {"op": "remove_module", "id": "nope"}],
            }
            await a.send_json(bad)
            assert await receive(a) == {
                "type": "reject",
                "id": "bad",
                "error": 'il modulo "nope" non esiste',
                "version": 0,
            }
            await a.send_text("not json")
            assert (await receive(a))["error"] == "messaggio non valido"
            await a.send_json({"type": "apply", "id": "x", "base_version": 0, "ops": [{"op": "?"}]})
            assert (await receive(a))["error"] == "messaggio non valido"
            # Nothing reached the other socket, and the next change is version 1.
            await b.send_json(cutoff(800))
            assert (await receive(b))["version"] == 1
            assert (await receive(a))["version"] == 1
        async with socket(client) as c:
            snapshot = await receive(c)
            assert snapshot["patch"]["modules"][2]["params"]["cutoff"] == 800


async def test_concurrent_edits_converge(
    make_app: Callable[..., FastAPI], user: User, catalog: Catalog
) -> None:
    app = make_app()
    count = 15
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as a, socket(client) as b:
            await joined_empty(b)
            await initialized(a)
            await receive(b)

            def knob(param: str, value: float) -> Message:
                op = {"op": "set_param", "module": "prisma-1", "param": param, "value": value}
                return {"type": "apply", "id": uuid.uuid4().hex, "base_version": 0, "ops": [op]}

            async def edits(ws: AsyncWebSocketSession, param: str, values: list[float]) -> None:
                for value in values:
                    await ws.send_json(knob(param, value))

            await asyncio.gather(
                edits(a, "cutoff", [200.0 + i for i in range(count)]),
                edits(b, "resonance", [i / 100 for i in range(count)]),
            )
            seen_a = await receive_all(a, 2 * count)
            seen_b = await receive_all(b, 2 * count)
            assert seen_a == seen_b
            assert [m["version"] for m in seen_a] == list(range(1, 2 * count + 1))

        replayed = Patch.model_validate(base_patch())
        for change in seen_a:
            replayed = apply_operations(
                replayed, OPERATIONS.validate_python(change["ops"]), catalog
            ).patch
        async with socket(client) as c:
            snapshot = await receive(c)
        assert snapshot["patch"] == replayed.to_json()
        params = snapshot["patch"]["modules"][2]["params"]
        assert (params["cutoff"], params["resonance"]) == (200.0 + count - 1, (count - 1) / 100)


async def test_a_page_that_switches_language_reads_the_next_refusals_in_it(
    make_app: Callable[..., FastAPI], user: User
) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as switched, socket(client) as other:
            for ws in (switched, other):
                await joined_empty(ws)
            await switched.send_text("not json")
            assert (await receive(switched))["error"] == "messaggio non valido"
            await switched.send_json({"type": "language", "language": "en"})
            await switched.send_text("not json")
            assert (await receive(switched))["error"] == "invalid message"
            # Another page of the same user keeps its own.
            await other.send_text("not json")
            assert (await receive(other))["error"] == "messaggio non valido"
            await other.send_json({"type": "language", "language": "fr"})
            assert (await receive(other))["error"] == "messaggio non valido"


async def test_undo_and_redo_across_clients(make_app: Callable[..., FastAPI], user: User) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as a, socket(client) as b:
            await joined_empty(b)
            await initialized(a)
            snapshot_b = await receive(b)
            # A drag from page a, three ticks with one key: one step.
            for value in (700, 800, 900):
                await a.send_json(cutoff(value, key="param:prisma-1.cutoff"))
            await receive_all(a, 3)
            await receive_all(b, 3)

            await b.send_json({"type": "undo"})
            for ws in (a, b):
                undo = await receive(ws)
                assert (undo["kind"], undo["client"], undo["id"]) == (
                    "undo",
                    snapshot_b["client"],
                    None,
                )
                assert undo["ops"] == cutoff(1000)["ops"]
                assert (undo["version"], undo["can_undo"], undo["can_redo"]) == (4, False, True)

            await b.send_json({"type": "undo"})
            nothing = await receive(b)
            assert nothing == {
                "type": "reject",
                "id": None,
                "error": "non c'è niente da annullare",
                "version": 4,
            }
            await a.send_json({"type": "redo"})
            for ws in (a, b):
                redo = await receive(ws)
                assert (redo["kind"], redo["ops"], redo["version"]) == (
                    "redo",
                    cutoff(900)["ops"],
                    5,
                )


async def test_a_resent_apply_is_answered_without_applying_it_again(
    make_app: Callable[..., FastAPI], user: User
) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as a:
            await initialized(a)
            await a.send_json(cutoff(700, "once"))
            assert (await receive(a))["version"] == 1
        # After a reconnection the page resends what it did not see confirmed.
        async with socket(client) as a:
            assert (await receive(a))["version"] == 1
            await a.send_json(cutoff(700, "once"))
            assert await receive(a) == {"type": "reject", "id": "once", "error": None, "version": 1}


async def test_patch_and_stacks_survive_a_restart(
    make_app: Callable[..., FastAPI], user: User
) -> None:
    first = make_app()
    async with browser(first) as client:
        await log_in(client, user)
        async with socket(client) as ws:
            await initialized(ws)
            for value in (700, 800):
                await ws.send_json(cutoff(value))
            await ws.send_json({"type": "undo"})
            before = (await receive_all(ws, 3))[-1]
            assert (before["can_undo"], before["can_redo"]) == (True, True)
        async with socket(client) as ws:
            snapshot = await receive(ws)

    restarted = make_app()
    async with browser(restarted) as client:
        await log_in(client, user)
        async with socket(client) as ws:
            again = await receive(ws)
            assert {k: v for k, v in again.items() if k != "client"} == {
                k: v for k, v in snapshot.items() if k != "client"
            }
            assert (again["version"], again["can_undo"], again["can_redo"]) == (3, True, True)
            await ws.send_json({"type": "redo"})
            assert (await receive(ws))["ops"] == cutoff(800)["ops"]
            await ws.send_json({"type": "undo"})
            await ws.send_json({"type": "undo"})
            last = (await receive_all(ws, 2))[-1]
            assert (last["ops"], last["can_undo"]) == (cutoff(1000)["ops"], False)


async def test_logout_closes_the_sockets_of_that_session(
    make_app: Callable[..., FastAPI], user: User
) -> None:
    app = make_app()
    async with browser(app) as leaving, browser(app) as staying:
        await log_in(leaving, user)
        await log_in(staying, user)
        async with socket(leaving) as gone, socket(staying) as kept:
            await joined_empty(kept)
            await initialized(gone)
            await receive(kept)
            response = await leaving.post("/api/auth/logout", json={})
            assert response.status_code == 204
            assert await closed_with(gone) == 1008
            await kept.send_json(cutoff(700))
            assert (await receive(kept))["version"] == 1


async def test_revocations_from_elsewhere_close_the_socket(
    make_app: Callable[..., FastAPI],
    user: User,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    # The account CLI runs in another process: the socket finds out at its next check.
    app = make_app(check_interval=0.05)
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as ws:
            assert (await receive(ws))["patch"] is None
            async with sessions() as session:
                await deactivate_user(session, user.email, datetime.now(UTC))
                await session.commit()
            assert await closed_with(ws) == 1008
