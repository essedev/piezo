import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";
import { defaultPatch } from "../lib/default-patch";
import {
  canRedo,
  canUndo,
  disconnected,
  flush,
  initialLiveState,
  localApply,
  nextFlushAt,
  receive,
  request,
  type LiveContext,
  type ServerMessage,
  type Step,
  type TestNoteMessage,
} from "../lib/live-session";
import type { Operation } from "../lib/operations";
import type { RemoteNotice } from "../lib/remote-notice";
import { clearStoredPatch, storedPatch } from "../lib/storage";

// Where the live patch lives and how edits reach it. The canvas and the menus only read
// `patch` and send operations through this shape; the server owns the patch, and the page
// plays its own copy with the pending edits on top (lib/live-session.ts).
export interface PatchSession {
  patch: Patch;
  // Why the last edit was refused, until the next one goes through.
  error: string | null;
  // Problems the user should know about, such as a lost connection.
  notice: string | null;
  canUndo: boolean;
  canRedo: boolean;
  // The newest change of an MCP client; undoable only while it is the newest change of all.
  remote: RemoteNotice | null;
  // Consecutive edits with the same coalesceKey (a knob being turned) undo as one.
  apply: (ops: Operation[], coalesceKey?: string) => void;
  undo: () => void;
  redo: () => void;
  // Test notes asked by MCP clients; returns the way to stop listening.
  onTestNote: (listener: TestNoteListener) => () => void;
}

/** Plays a test note an MCP client asked for. */
export type TestNoteListener = (note: TestNoteMessage) => void;

/** The session once the first snapshot arrived; before that, what the page is waiting for. */
export type PatchSessionState =
  { status: "ready"; session: PatchSession } | { status: "loading"; notice: string | null };

const OFFLINE = "Scollegato dal server, riconnessione in corso. Le modifiche aspettano qui.";
const UNREACHABLE = "Il server non risponde, riprovo…";
// The server closes with this code when the session is no longer valid.
const SESSION_ENDED = 1008;
const RESYNC = 4000;

// Reconnection delay: doubles from half a second up to ten, with some jitter so that several
// tabs do not knock together.
function backoff(attempt: number): number {
  return Math.min(10_000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
}

function liveUrl(): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/ws/live`;
}

/** The live patch on /ws/live; onSessionEnded runs when the server says the login is over. */
export function usePatchSession(catalog: Catalog, onSessionEnded: () => void): PatchSessionState {
  // The ref is what event handlers and timers read and update; the state, what renders.
  const [state, setState] = useState(initialLiveState);
  const stateRef = useRef(state);
  const socketRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const endedRef = useRef(onSessionEnded);
  // A connection attempt failed before any snapshot: the loading screen says so.
  const [failed, setFailed] = useState(false);
  const noteListeners = useRef(new Set<TestNoteListener>());
  const context = useMemo<LiveContext>(
    () => ({
      catalog,
      storedPatch: () => storedPatch(catalog),
      defaultPatch: () => defaultPatch(catalog),
    }),
    [catalog],
  );

  useEffect(() => {
    endedRef.current = onSessionEnded;
  }, [onSessionEnded]);

  // Every state change goes through here: keep it, send what it says, wake up the throttle.
  const run = useCallback(function run(step: Step) {
    stateRef.current = step.state;
    setState(step.state);
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      for (const message of step.send) socket.send(JSON.stringify(message));
    }
    if (step.clearStored) clearStoredPatch();
    if (step.resync) socket?.close(RESYNC);
    clearTimeout(timerRef.current);
    const due = nextFlushAt(step.state);
    if (due !== null) {
      timerRef.current = setTimeout(
        () => run(flush(stateRef.current, Date.now())),
        Math.max(0, due - Date.now()),
      );
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const socket = new WebSocket(liveUrl());
      socketRef.current = socket;
      socket.onmessage = (event: MessageEvent<string>) => {
        const message = JSON.parse(event.data) as ServerMessage | TestNoteMessage;
        if (message.type === "test_note") {
          for (const listener of noteListeners.current) listener(message);
          return;
        }
        if (message.type === "snapshot") attempt = 0;
        run(receive(stateRef.current, message, context, Date.now()));
      };
      socket.onclose = (event) => {
        if (socketRef.current === socket) socketRef.current = null;
        if (stopped) return;
        setFailed(true);
        run({ state: disconnected(stateRef.current), send: [] });
        if (event.code === SESSION_ENDED) {
          endedRef.current();
          return;
        }
        retry = setTimeout(connect, backoff(attempt++));
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(timerRef.current);
      socketRef.current?.close(1000);
      socketRef.current = null;
    };
  }, [context, run]);

  const apply = useCallback(
    (ops: Operation[], coalesceKey?: string) =>
      run(
        localApply(
          stateRef.current,
          { id: crypto.randomUUID(), ops, coalesceKey },
          catalog,
          Date.now(),
        ),
      ),
    [catalog, run],
  );
  const undo = useCallback(() => run(request(stateRef.current, "undo", Date.now())), [run]);
  const redo = useCallback(() => run(request(stateRef.current, "redo", Date.now())), [run]);
  const onTestNote = useCallback((listener: TestNoteListener) => {
    noteListeners.current.add(listener);
    return () => void noteListeners.current.delete(listener);
  }, []);

  if (!state.view) {
    return { status: "loading", notice: failed ? UNREACHABLE : null };
  }
  return {
    status: "ready",
    session: {
      patch: state.view,
      error: state.error,
      notice: state.online ? null : OFFLINE,
      canUndo: canUndo(state),
      canRedo: canRedo(state),
      remote: state.remote && {
        ...state.remote,
        undoable:
          state.remote.undoable &&
          state.remote.version === state.version &&
          state.pending.length === 0,
      },
      apply,
      undo,
      redo,
      onTestNote,
    },
  };
}
