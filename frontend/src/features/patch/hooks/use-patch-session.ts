import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { say } from "@engine/locale";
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
  shownDocument,
  type Glide,
  type LiveContext,
  type LiveDocument,
  type Step,
} from "../lib/live-session";
import type { Operation } from "../lib/operations";
import type { RemoteNotice } from "../lib/remote-notice";
import { clearStoredPatch, storedPatch } from "../lib/storage";
import { offline, useLiveRequests, type TestNoteListener } from "./use-live-requests";
import { RESYNC, useLiveSocket, type LiveSocketHandlers } from "./use-live-socket";

// Where the live patch lives and how edits reach it. The canvas and the menus only read
// `patch` and send operations through this shape; the server owns the patch, and the page
// plays its own copy with the pending edits on top (lib/live-session.ts).
export interface PatchSession {
  patch: Patch;
  // The confirmed version: grows with every change, whoever made it.
  version: number;
  // The document the live patch edits, from the server.
  document: LiveDocument;
  // Grows when the server says the document changed outside the patch (saved, renamed...).
  documentEvents: number;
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
  // "Arrange modules": resolves null once the modules moved, or the server's reason when they did not.
  arrange: () => Promise<string | null>;
  // Tells the server whether the audio runs and which notes are held (for MCP clients).
  presence: (audio: boolean, notes: number[]) => void;
  // The newest scene recalled with a glide: the engine glides to it.
  glide: Glide | null;
}

/** The session once the first snapshot arrived; before that, what the page is waiting for. */
export type PatchSessionState =
  { status: "ready"; session: PatchSession } | { status: "loading"; notice: string | null };

const unreachable = () =>
  say("The server does not answer, trying again…", "Il server non risponde, riprovo…");

/** The live patch on /ws/live; onSessionEnded runs when the server says the login is over. */
export function usePatchSession(catalog: Catalog, onSessionEnded: () => void): PatchSessionState {
  // The ref is what event handlers and timers read and update; the state, what renders.
  const [state, setState] = useState(initialLiveState);
  const stateRef = useRef(state);
  // The open connection, kept by useLiveSocket.
  const socketRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const endedRef = useRef(onSessionEnded);
  // A connection attempt failed before any snapshot: the loading screen says so.
  const [failed, setFailed] = useState(false);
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

  const requests = useLiveRequests({ socketRef, stateRef, run });
  const { route, abandon } = requests;
  const handlers = useMemo<LiveSocketHandlers>(
    () => ({
      onMessage: (message, socket) => {
        // route() takes every test note; the second check only narrows the type.
        if (route(message, socket) || message.type === "test_note") return;
        run(receive(stateRef.current, message, context, Date.now()));
      },
      onClose: () => {
        setFailed(true);
        run({ state: disconnected(stateRef.current), send: [] });
        abandon();
      },
      onSessionEnded: () => endedRef.current(),
    }),
    [context, run, route, abandon],
  );
  useLiveSocket(socketRef, handlers);
  // A new connection drops the throttle of the old one, as unmounting does.
  useEffect(() => () => clearTimeout(timerRef.current), [handlers]);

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

  if (!state.view) {
    return { status: "loading", notice: failed ? unreachable() : null };
  }
  return {
    status: "ready",
    session: {
      patch: state.view,
      version: state.version,
      document: shownDocument(state),
      documentEvents: state.documentEvents,
      error: state.error,
      notice: state.online ? null : offline(),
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
      onTestNote: requests.onTestNote,
      arrange: requests.arrange,
      presence: requests.presence,
      glide: state.glide,
    },
  };
}
