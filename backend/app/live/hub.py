"""The open live sockets of this process, by user: who receives a change, and in what order.

One process holds every socket (docs/features/live-session.md#Processo). Each user has an
asyncio lock: a message is handled and its result queued to every socket of the user while
holding it, so all sockets see the changes in version order. Each socket has its own outbox and
writer task, so a slow socket never holds up the others.
"""

import asyncio
import contextlib
import json
import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, cast

from starlette.applications import Starlette
from starlette.websockets import WebSocket, WebSocketDisconnect

# Close codes: 1008 means the session is no longer valid (the page goes back to login); the
# others make the page reconnect.
POLICY_VIOLATION = 1008
TRY_AGAIN_LATER = 1013

# A socket that falls this far behind is closed: it reconnects and starts from a snapshot.
MAX_OUTBOX = 1000


@dataclass(frozen=True)
class _Close:
    code: int


@dataclass(eq=False)
class Connection:
    """One open socket: its user, the web session that opened it, its client id and what the
    page reports about itself."""

    websocket: WebSocket
    user_id: uuid.UUID
    web_session_id: uuid.UUID
    client: str
    # What the page last reported (presence message): its audio runs, these notes are held.
    audio: bool = False
    notes: tuple[int, ...] = ()
    _outbox: asyncio.Queue[dict[str, Any] | _Close] = field(default_factory=asyncio.Queue)
    _closing: bool = False

    def send(self, message: dict[str, Any]) -> None:
        """Queues a message; never waits on the network."""
        if self._closing:
            return
        if self._outbox.qsize() >= MAX_OUTBOX:
            self.close(TRY_AGAIN_LATER)
            return
        self._outbox.put_nowait(message)

    def close(self, code: int) -> None:
        """Closes the socket after the messages already queued."""
        if not self._closing:
            self._closing = True
            self._outbox.put_nowait(_Close(code))

    async def write(self) -> None:
        """Sends the outbox in order until the socket is closed, by either side."""
        # A page that leaves mid-send is the normal end of a socket, not a failure.
        with contextlib.suppress(WebSocketDisconnect):
            while True:
                item = await self._outbox.get()
                if isinstance(item, _Close):
                    await self.websocket.close(code=item.code)
                    return
                await self.websocket.send_text(json.dumps(item))


class LiveHub:
    """The sockets of every user, with the lock that orders their changes."""

    def __init__(self, check_interval: float) -> None:
        # How often an open socket checks that its web session is still valid.
        self.check_interval = check_interval
        self._connections: dict[uuid.UUID, set[Connection]] = defaultdict(set)
        self._locks: dict[uuid.UUID, asyncio.Lock] = defaultdict(asyncio.Lock)

    def lock(self, user_id: uuid.UUID) -> asyncio.Lock:
        """The lock to hold while handling a message of this user and queueing its result."""
        return self._locks[user_id]

    def join(self, connection: Connection) -> None:
        """Adds a socket: from now on it receives the changes of its user."""
        self._connections[connection.user_id].add(connection)

    def leave(self, connection: Connection) -> None:
        """Removes a socket."""
        sockets = self._connections.get(connection.user_id)
        if sockets is None:
            return
        sockets.discard(connection)
        if not sockets:
            del self._connections[connection.user_id]

    def connections(self, user_id: uuid.UUID) -> list[Connection]:
        """The open sockets of a user."""
        return list(self._connections.get(user_id, ()))

    def broadcast(self, user_id: uuid.UUID, message: dict[str, Any]) -> None:
        """Queues a message to every socket of a user."""
        for connection in self.connections(user_id):
            connection.send(message)

    def close_web_session(self, web_session_id: uuid.UUID) -> None:
        """Closes with 1008 every socket opened by a web session that was just revoked."""
        for sockets in self._connections.values():
            for connection in sockets:
                if connection.web_session_id == web_session_id:
                    connection.close(POLICY_VIOLATION)


def hub_of(app: Starlette) -> LiveHub:
    """The hub of an application, created with it in app.main."""
    return cast(LiveHub, app.state.live_hub)
