"""WS /ws/live: the live session of the page (docs/features/live-session.md).

Each socket gets a snapshot on opening, then every change of its user's live patch. Its own
messages are handled one at a time, in arrival order, each in its own transaction with the
live_patch row locked. The socket closes with 1008 when the handshake has no valid session and
when that session ends: at once on logout, within the hub's check interval otherwise (a
password reset or a deactivation from the CLI runs in another process).
"""

import asyncio
import contextlib
import logging
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, WebSocket
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.websockets import WebSocketDisconnect

from app.auth.deps import websocket_session
from app.auth.sessions import web_session_active
from app.core.db import get_sessionmaker
from app.core.locale import Text, read, set_locale
from app.engine.catalog import Catalog, get_catalog
from app.live.hub import POLICY_VIOLATION, Connection, LiveHub, hub_of
from app.live.protocol import (
    CLIENT_MESSAGE,
    Apply,
    Arrange,
    ClientMessage,
    Init,
    Language,
    Presence,
    Undo,
    change_message,
    reject_message,
    snapshot_message,
)
from app.patch.arrange import arrange_operations
from app.patch.document import UNTITLED_CLEAN, document_state
from app.patch.history import History, history_of
from app.patch.operation_models import Operation
from app.patch.operations import OperationError
from app.patch.schema import Patch
from app.patch.service import (
    AlreadyApplied,
    Author,
    Committed,
    LivePatchExists,
    LivePatchNotFound,
    apply_change,
    create_live_patch,
    find_live_patch,
    has_request,
    lock_live_patch,
    redo_change,
    undo_change,
)

router = APIRouter()
logger = logging.getLogger(__name__)

Sessions = async_sessionmaker[AsyncSession]
NO_LIVE_PATCH = Text("there is no live patch yet", "la patch dal vivo non c'è ancora")
UNREADABLE = Text("invalid message", "messaggio non valido")
ALREADY_ARRANGED = Text("the modules are already in order", "i moduli sono già in ordine")


@router.websocket("/ws/live")
async def live_socket(
    websocket: WebSocket, sessions: Annotated[Sessions, Depends(get_sessionmaker)]
) -> None:
    """The live session of one page."""
    # Accepted before the checks: a refusal closes with 1008, which the page tells apart from
    # a network failure (it goes back to login instead of reconnecting).
    await websocket.accept()
    async with sessions() as session:
        resolved = await websocket_session(websocket, session)
    if resolved is None:
        await websocket.close(code=POLICY_VIOLATION)
        return
    connection = Connection(
        websocket,
        user_id=resolved.user.id,
        web_session_id=resolved.web_session.id,
        client=f"page:{uuid.uuid4().hex[:12]}",
    )
    await _Channel(connection, hub_of(websocket.app), sessions, get_catalog()).run()


class _Channel:
    """One socket's loop: read and handle messages, write the outbox, watch the session."""

    def __init__(
        self, connection: Connection, hub: LiveHub, sessions: Sessions, catalog: Catalog
    ) -> None:
        self.connection = connection
        self.hub = hub
        self.sessions = sessions
        self.catalog = catalog
        self.user_id = connection.user_id
        self.author = Author(actor="user", client=connection.client)

    async def run(self) -> None:
        # Snapshot and join under the lock: no change can fall between the two.
        async with self.hub.lock(self.user_id):
            async with self.sessions() as session:
                self.connection.send(await self._snapshot(session))
            self.hub.join(self.connection)
        writer = asyncio.create_task(self.connection.write())
        reader = asyncio.create_task(self._read())
        watcher = asyncio.create_task(self._watch())
        failed = False
        try:
            done, _ = await asyncio.wait({writer, reader}, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                error = None if task.cancelled() else task.exception()
                if error is not None:
                    failed = True
                    logger.error("live socket failed", exc_info=error)
        finally:
            self.hub.leave(self.connection)
            for task in (writer, reader, watcher):
                task.cancel()
            await asyncio.gather(writer, reader, watcher, return_exceptions=True)
        if failed:
            # The page reconnects on any code but 1008 and starts again from a snapshot.
            with contextlib.suppress(WebSocketDisconnect, RuntimeError):
                await self.connection.websocket.close(code=1011)

    async def _read(self) -> None:
        websocket = self.connection.websocket
        with contextlib.suppress(WebSocketDisconnect):
            while True:
                message = await websocket.receive()
                if message["type"] == "websocket.disconnect":
                    return
                text = message.get("text")
                if text is None:
                    await self._reject(None, read(UNREADABLE))
                    continue
                try:
                    parsed = CLIENT_MESSAGE.validate_json(text)
                except ValidationError:
                    await self._reject(None, read(UNREADABLE))
                    continue
                await self._handle(parsed)

    async def _watch(self) -> None:
        while True:
            await asyncio.sleep(self.hub.check_interval)
            async with self.sessions() as session:
                active = await web_session_active(
                    session, self.connection.web_session_id, datetime.now(UTC)
                )
            if not active:
                self.connection.close(POLICY_VIOLATION)
                return

    async def _handle(self, message: ClientMessage) -> None:
        if isinstance(message, Presence):
            # Memory only, read by get_session: no lock, no database, no answer.
            self.connection.audio = message.audio
            self.connection.notes = tuple(sorted(set(message.notes)))
            return
        if isinstance(message, Language):
            # The messages are handled in one task: the language lasts until the next one.
            set_locale(message.language)
            return
        async with self.hub.lock(self.user_id):
            if isinstance(message, Init):
                await self._init(message)
                return
            request_id = message.id if isinstance(message, Apply | Arrange) else None
            try:
                async with self.sessions() as session, session.begin():
                    committed = await self._change(session, message)
                    outgoing = change_message(committed)
            except AlreadyApplied:
                await self._reject(request_id, None)
            except LivePatchNotFound:
                await self._reject(request_id, read(NO_LIVE_PATCH))
            except OperationError as error:
                await self._reject(request_id, str(error))
            else:
                self.hub.broadcast(self.user_id, outgoing)

    async def _change(self, session: AsyncSession, message: ClientMessage) -> Committed:
        if isinstance(message, Apply):
            logger.debug(
                "apply %s from %s, seen at version %d",
                message.id,
                self.connection.client,
                message.base_version,
            )
            return await apply_change(
                session,
                self.user_id,
                message.ops,
                self.author,
                self.catalog,
                request_id=message.id,
                coalesce_key=message.coalesce_key,
            )
        if isinstance(message, Arrange):
            live = await lock_live_patch(session, self.user_id)
            if await has_request(session, live, message.id):
                raise AlreadyApplied(message.id)
            moves: list[Operation] = [
                *arrange_operations(Patch.model_validate(live.patch), self.catalog)
            ]
            if not moves:
                raise OperationError(read(ALREADY_ARRANGED))
            return await apply_change(
                session, self.user_id, moves, self.author, self.catalog, request_id=message.id
            )
        if isinstance(message, Undo):
            return await undo_change(session, self.user_id, self.author, self.catalog)
        return await redo_change(session, self.user_id, self.author, self.catalog)

    async def _init(self, message: Init) -> None:
        try:
            async with self.sessions() as session, session.begin():
                await create_live_patch(session, self.user_id, message.patch, self.catalog)
        except LivePatchExists, IntegrityError:
            # Another page got there first: its snapshot already reached this one.
            return
        except OperationError as error:
            await self._reject(None, str(error))
            return
        async with self.sessions() as session:
            live = await find_live_patch(session, self.user_id)
            assert live is not None
            history = await history_of(session, live)
            document = await document_state(session, live)
        for connection in self.hub.connections(self.user_id):
            connection.send(
                snapshot_message(live.patch, live.version, history, connection.client, document)
            )

    async def _snapshot(self, session: AsyncSession) -> dict[str, object]:
        live = await find_live_patch(session, self.user_id)
        client = self.connection.client
        if live is None:
            return snapshot_message(None, 0, History(False, False), client, UNTITLED_CLEAN)
        history = await history_of(session, live)
        document = await document_state(session, live)
        return snapshot_message(live.patch, live.version, history, client, document)

    async def _reject(self, request_id: str | None, error: str | None) -> None:
        async with self.sessions() as session:
            live = await find_live_patch(session, self.user_id)
        self.connection.send(reject_message(request_id, error, live.version if live else None))
