import { useEffect, type RefObject } from "react";
import type { ServerMessage, TestNoteMessage } from "../lib/live-session";

/** What the live socket reports to the session that owns it. */
export interface LiveSocketHandlers {
  // Every message of the server; `socket` is the connection it came on, to answer on.
  onMessage: (message: ServerMessage | TestNoteMessage, socket: WebSocket) => void;
  // The connection dropped: a new attempt follows, unless the session ended.
  onClose: () => void;
  // The server closed because the login is no longer valid: no new attempt.
  onSessionEnded: () => void;
}

// The server closes with this code when the session is no longer valid.
const SESSION_ENDED = 1008;
/** The code the page closes with to get a fresh snapshot on a new connection. */
export const RESYNC = 4000;

// Reconnection delay: doubles from half a second up to ten, with some jitter so that several
// tabs do not knock together.
function backoff(attempt: number): number {
  return Math.min(10_000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
}

function liveUrl(): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/ws/live`;
}

/**
 * The connection to /ws/live: open while mounted, opened again with a growing delay whenever it
 * drops, and again from scratch when the handlers change. socketRef holds the current socket,
 * for the caller to send on.
 */
export function useLiveSocket(
  socketRef: RefObject<WebSocket | null>,
  handlers: LiveSocketHandlers,
): void {
  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const socket = new WebSocket(liveUrl());
      socketRef.current = socket;
      socket.onmessage = (event: MessageEvent<string>) => {
        const message = JSON.parse(event.data) as ServerMessage | TestNoteMessage;
        // A snapshot means the connection works: the next drop starts from a short delay.
        if (message.type === "snapshot") attempt = 0;
        handlers.onMessage(message, socket);
      };
      socket.onclose = (event) => {
        if (socketRef.current === socket) socketRef.current = null;
        if (stopped) return;
        handlers.onClose();
        if (event.code === SESSION_ENDED) {
          handlers.onSessionEnded();
          return;
        }
        retry = setTimeout(connect, backoff(attempt++));
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socketRef.current?.close(1000);
      socketRef.current = null;
    };
  }, [socketRef, handlers]);
}
