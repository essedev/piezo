import { useCallback, useEffect, useRef, type RefObject } from "react";
import { getLocale, say, type Locale } from "@engine/locale";
import { useLocale } from "../../../lib/locale";
import {
  requestArrange,
  type ClientMessage,
  type LiveState,
  type ServerMessage,
  type Step,
  type TestNoteMessage,
} from "../lib/live-session";

/** Plays a test note an MCP client asked for. */
export type TestNoteListener = (note: TestNoteMessage) => void;

/** What the page says when the server cannot be reached. */
export const offline = () =>
  say(
    "Disconnected from the server, reconnecting. Your changes wait here.",
    "Scollegato dal server, riconnessione in corso. Le modifiche aspettano qui.",
  );

const speaks = (language: Locale): ClientMessage => ({ type: "language", language });

interface Deps {
  socketRef: RefObject<WebSocket | null>;
  stateRef: RefObject<LiveState>;
  run: (step: Step) => void;
}

/**
 * What travels on the live socket beside the edits of the patch: the test notes MCP clients
 * ask for, the arrangement the page asks for and waits on, and what the page reports, its
 * presence and its language.
 */
export function useLiveRequests({ socketRef, stateRef, run }: Deps) {
  const noteListeners = useRef(new Set<TestNoteListener>());
  // Arrangements asked and not answered yet, by id.
  const arranging = useRef(new Map<string, (error: string | null) => void>());
  // The last presence, sent again on every new connection.
  const presenceRef = useRef<Extract<ClientMessage, { type: "presence" }> | null>(null);

  // Takes what is for these requests; true when the message is not for the patch at all.
  const route = useCallback(
    (message: ServerMessage | TestNoteMessage, socket: WebSocket): boolean => {
      if (message.type === "test_note") {
        for (const listener of noteListeners.current) listener(message);
        return true;
      }
      if (message.type === "snapshot") {
        // The language goes first: whatever the page sends next is answered in it.
        socket.send(JSON.stringify(speaks(getLocale())));
        if (presenceRef.current) socket.send(JSON.stringify(presenceRef.current));
      }
      const answer = "id" in message && message.id ? arranging.current.get(message.id) : undefined;
      if (answer && (message.type === "change" || message.type === "reject")) {
        arranging.current.delete(message.id!);
        answer(message.type === "reject" ? (message.error ?? null) : null);
        // A refused arrangement is not an edit error: the caller says why.
        return message.type === "reject";
      }
      return false;
    },
    [],
  );

  const locale = useLocale();
  useEffect(() => {
    const socket = socketRef.current;
    // Before the snapshot there is nothing to say: `route` says it then.
    if (socket?.readyState === WebSocket.OPEN && stateRef.current.online) {
      socket.send(JSON.stringify(speaks(locale)));
    }
  }, [locale, socketRef, stateRef]);

  // The connection dropped: an arrangement in flight may or may not have landed, the snapshot
  // of the next connection will tell.
  const abandon = useCallback(() => {
    for (const answer of arranging.current.values()) answer(offline());
    arranging.current.clear();
  }, []);

  const onTestNote = useCallback((listener: TestNoteListener) => {
    noteListeners.current.add(listener);
    return () => void noteListeners.current.delete(listener);
  }, []);

  const arrange = useCallback(() => {
    if (!stateRef.current.online) return Promise.resolve(offline());
    const id = crypto.randomUUID();
    const answered = new Promise<string | null>((resolve) => arranging.current.set(id, resolve));
    run(requestArrange(stateRef.current, id, Date.now()));
    return answered;
  }, [stateRef, run]);

  const presence = useCallback(
    (audio: boolean, notes: number[]) => {
      const message = { type: "presence" as const, audio, notes };
      presenceRef.current = message;
      const socket = socketRef.current;
      if (socket?.readyState === WebSocket.OPEN && stateRef.current.online) {
        socket.send(JSON.stringify(message));
      }
    },
    [socketRef, stateRef],
  );

  return { route, abandon, onTestNote, arrange, presence };
}
