// The page's side of the live session (docs/features/live-session.md), as pure functions: the
// confirmed patch from the server, the groups sent and not yet confirmed, and the patch the page
// shows and plays, which is the confirmed one with the pending groups applied on top. Every
// function returns the next state and the messages to send; the hook does the I/O.
import { getLocale, type Locale } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";
import { localizedCatalog } from "../../catalog/lib/localized";
import { OperationError, applyOperations, type Actor, type Operation } from "./operations";
import { changeText, unnamedClient, type RemoteNotice } from "./remote-notice";

/** At most one message per coalesce key in this window while a knob turns or a module moves. */
export const THROTTLE_MS = 50;

/** The document the live patch edits: a saved patch (id and name) or none, and unsaved changes. */
export interface LiveDocument {
  id: string | null;
  name: string | null;
  dirty: boolean;
}

/** What the page sends on /ws/live. */
export type ClientMessage =
  | { type: "apply"; id: string; base_version: number; ops: Operation[]; coalesce_key?: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "init"; patch: Patch }
  | { type: "arrange"; id: string }
  | { type: "presence"; audio: boolean; notes: number[] }
  // The language of the refusals that follow.
  | { type: "language"; language: Locale };

/** What the server sends on /ws/live. */
export type ServerMessage =
  | {
      type: "snapshot";
      version: number;
      patch: Patch | null;
      can_undo: boolean;
      can_redo: boolean;
      client: string;
      document: LiveDocument;
    }
  | {
      type: "change";
      version: number;
      ops: Operation[];
      kind: "do" | "undo" | "redo";
      actor: Actor;
      client: string | null;
      // The name of the MCP client that made it; null for the page.
      client_name: string | null;
      // Why an MCP client made it, in its own words.
      note: string | null;
      id: string | null;
      can_undo: boolean;
      can_redo: boolean;
      document: LiveDocument;
    }
  // The document changed without a change of the patch: saved, saved as, renamed, deleted.
  | { type: "document"; version: number; document: LiveDocument }
  | { type: "reject"; id: string | null; error: string | null; version: number | null };

/** A note an MCP client asks the page to play on its keyboard modules; not a patch change. */
export interface TestNoteMessage {
  type: "test_note";
  note: number;
  velocity: number;
  duration_ms: number;
  client_name: string | null;
}

/** A group of operations applied locally and not yet confirmed; unsent while throttled. */
export interface Pending {
  id: string;
  ops: Operation[];
  coalesceKey?: string;
  sent: boolean;
}

/** Everything the page knows about the live patch. */
export interface LiveState {
  confirmed: Patch | null;
  version: number;
  pending: Pending[];
  // confirmed + pending: what the canvas shows and the engine plays.
  view: Patch | null;
  // The id the server gave this connection, to recognize its own changes.
  client: string | null;
  // A snapshot arrived on the current socket.
  online: boolean;
  // A snapshot ever arrived: tells "connecting" from "lost the connection".
  everOnline: boolean;
  serverCanUndo: boolean;
  serverCanRedo: boolean;
  // Why the last edit was refused, until the next one goes through.
  error: string | null;
  // Which patch an init carried, while the server has not answered it.
  initFrom: "stored" | "default" | null;
  // When each coalesce key was last sent.
  lastSent: Record<string, number>;
  // The newest change an MCP client made, for the notice that names it.
  remote: RemoteNotice | null;
  // The document as of the confirmed patch.
  document: LiveDocument;
  // Grows with every "document" message: the library changed on the server.
  documentEvents: number;
  // The newest scene recalled with a glide, here or by another client: the engine glides to it.
  glide: Glide | null;
}

/** A recall to glide to: seq tells one recall from the next, morphS how long it takes. */
export interface Glide {
  seq: number;
  morphS: number;
}

// The glide a group of operations asks for, if it recalls a scene over some time.
function glideOf(previous: Glide | null, ops: Operation[]): Glide | null {
  const recall = ops.findLast((op) => op.op === "recall_scene");
  if (!recall || recall.op !== "recall_scene" || !recall.morph_s) return previous;
  return { seq: (previous?.seq ?? 0) + 1, morphS: recall.morph_s };
}

/** The next state and what to send; resync asks for a new socket, clearStored for the I/O. */
export interface Step {
  state: LiveState;
  send: ClientMessage[];
  // The page lost track of the versions: reconnect to get a snapshot.
  resync?: boolean;
  // The patch kept in local storage is now the live patch: drop the local copy.
  clearStored?: boolean;
}

/** What the pure functions need from the page. */
export interface LiveContext {
  catalog: Catalog;
  // The patch an older piezo kept in this browser, if any: the first live patch.
  storedPatch: () => Patch | null;
  defaultPatch: () => Patch;
}

/** The state before the first snapshot. */
export function initialLiveState(): LiveState {
  return {
    confirmed: null,
    version: 0,
    pending: [],
    view: null,
    client: null,
    online: false,
    everOnline: false,
    serverCanUndo: false,
    serverCanRedo: false,
    error: null,
    initFrom: null,
    lastSent: {},
    remote: null,
    document: { id: null, name: null, dirty: false },
    documentEvents: 0,
    glide: null,
  };
}

/** The document as the page shows it: edits not confirmed yet are unsaved changes already. */
export function shownDocument(state: LiveState): LiveDocument {
  return state.pending.length > 0 && !state.document.dirty
    ? { ...state.document, dirty: true }
    : state.document;
}

/** Whether the shared stack has something to undo now: the server's, or a pending edit. */
export function canUndo(state: LiveState): boolean {
  return state.online && (state.serverCanUndo || state.pending.length > 0);
}

/** Whether redo can apply: a pending edit will clear the server's redo stack. */
export function canRedo(state: LiveState): boolean {
  return state.online && state.serverCanRedo && state.pending.length === 0;
}

/** The socket closed: pending groups wait, and go again after the next snapshot. */
export function disconnected(state: LiveState): LiveState {
  return {
    ...state,
    online: false,
    client: null,
    pending: state.pending.map((group) => ({ ...group, sent: false })),
  };
}

/** A local edit: applied at once to the view, sent now or when its key's throttle allows. */
export function localApply(
  state: LiveState,
  edit: { id: string; ops: Operation[]; coalesceKey?: string },
  catalog: Catalog,
  now: number,
): Step {
  if (!state.view || edit.ops.length === 0) return { state, send: [] };
  let view: Patch;
  try {
    view = applyOperations(state.view, edit.ops, catalog).patch;
  } catch (error) {
    if (!(error instanceof OperationError)) throw error;
    return { state: { ...state, error: error.message }, send: [] };
  }
  state = { ...state, glide: glideOf(state.glide, edit.ops) };
  const tail = state.pending.at(-1);
  const key = edit.coalesceKey;
  // A held group with the same key only sets values: the newest ones replace it.
  if (key !== undefined && tail && !tail.sent && tail.coalesceKey === key) {
    const pending = [...state.pending.slice(0, -1), { ...tail, ops: edit.ops }];
    return { state: { ...state, view, pending, error: null }, send: [] };
  }
  // Order is kept: a held group goes before the new one.
  const flushed = sendHeld({ ...state, view, error: null }, now);
  const group: Pending = { id: edit.id, ops: edit.ops, coalesceKey: key, sent: false };
  const held = key !== undefined && now - (flushed.state.lastSent[key] ?? -Infinity) < THROTTLE_MS;
  const next = { ...flushed.state, pending: [...flushed.state.pending, group] };
  if (held) return { state: next, send: flushed.send };
  const sent = sendTail(next, now);
  return { state: sent.state, send: [...flushed.send, ...sent.send] };
}

/** When the held group is due, if there is one. */
export function nextFlushAt(state: LiveState): number | null {
  const tail = state.pending.at(-1);
  if (!state.online || !tail || tail.sent || tail.coalesceKey === undefined) return null;
  return (state.lastSent[tail.coalesceKey] ?? 0) + THROTTLE_MS;
}

/** Sends the held group if its throttle window is over: the last value of a gesture. */
export function flush(state: LiveState, now: number): Step {
  const due = nextFlushAt(state);
  return due !== null && now >= due ? sendHeld(state, now) : { state, send: [] };
}

/** Undo or redo, asked of the server after every edit already made; nothing while offline. */
export function request(state: LiveState, type: "undo" | "redo", now: number): Step {
  if (!(type === "undo" ? canUndo(state) : canRedo(state))) return { state, send: [] };
  const flushed = sendHeld(state, now);
  return { state: flushed.state, send: [...flushed.send, { type }] };
}

/** "Disponi": asked of the server after every edit already made; nothing while offline. */
export function requestArrange(state: LiveState, id: string, now: number): Step {
  if (!state.online) return { state, send: [] };
  const flushed = sendHeld(state, now);
  return { state: flushed.state, send: [...flushed.send, { type: "arrange", id }] };
}

/** A message from the server. */
export function receive(
  state: LiveState,
  message: ServerMessage,
  context: LiveContext,
  now: number,
): Step {
  switch (message.type) {
    case "snapshot":
      return receiveSnapshot(state, message, context, now);
    case "change":
      return receiveChange(state, message, context.catalog);
    case "reject":
      return receiveReject(state, message, context);
    case "document":
      return {
        state: {
          ...state,
          document: message.document,
          documentEvents: state.documentEvents + 1,
        },
        send: [],
      };
  }
}

function receiveSnapshot(
  state: LiveState,
  message: Extract<ServerMessage, { type: "snapshot" }>,
  context: LiveContext,
  now: number,
): Step {
  const base = {
    ...state,
    client: message.client,
    online: true,
    everOnline: true,
    version: message.version,
    serverCanUndo: message.can_undo,
    serverCanRedo: message.can_redo,
    document: message.document,
  };
  if (message.patch === null) {
    // No live patch yet: the one from local storage if an older piezo left it, else the
    // first template. The server answers with a snapshot to every page of the user.
    const stored = state.initFrom === "default" ? null : context.storedPatch();
    const patch = stored ?? context.defaultPatch();
    return {
      state: { ...base, initFrom: stored ? "stored" : "default" },
      send: [{ type: "init", patch }],
    };
  }
  const rebased = rebase({ ...base, confirmed: message.patch, initFrom: null }, context.catalog);
  // Everything still pending goes again; the server answers a group it already has with a
  // reject without error, and the rebase has already dropped those that no longer apply.
  const send: ClientMessage[] = rebased.pending.map((group) => applyMessage(group, rebased));
  const lastSent = { ...rebased.lastSent };
  for (const group of rebased.pending) if (group.coalesceKey) lastSent[group.coalesceKey] = now;
  return {
    state: {
      ...rebased,
      pending: rebased.pending.map((group) => ({ ...group, sent: true })),
      lastSent,
    },
    send,
    clearStored: state.initFrom === "stored",
  };
}

function receiveChange(
  state: LiveState,
  message: Extract<ServerMessage, { type: "change" }>,
  catalog: Catalog,
): Step {
  if (!state.confirmed || message.version !== state.version + 1) {
    return { state, send: [], resync: true };
  }
  let confirmed: Patch;
  try {
    confirmed = applyOperations(state.confirmed, message.ops, catalog).patch;
  } catch (error) {
    // The server applied it: the two implementations disagree, so trust a fresh snapshot.
    if (!(error instanceof OperationError)) throw error;
    return { state, send: [], resync: true };
  }
  const own = message.client !== null && message.client === state.client;
  const pending = own ? state.pending.filter((group) => group.id !== message.id) : state.pending;
  return {
    state: rebase(
      {
        ...state,
        confirmed,
        version: message.version,
        pending,
        serverCanUndo: message.can_undo,
        serverCanRedo: message.can_redo,
        document: message.document,
        remote:
          message.actor === "llm"
            ? remoteNotice(state.remote, state.confirmed, message, catalog)
            : state.remote,
        // Our own recall glides already, from when it was applied here.
        glide: own ? state.glide : glideOf(state.glide, message.ops),
      },
      catalog,
    ),
    send: [],
  };
}

// The notice for a change of an MCP client, read against the patch it applied to.
function remoteNotice(
  previous: RemoteNotice | null,
  before: Patch,
  message: Extract<ServerMessage, { type: "change" }>,
  catalog: Catalog,
): RemoteNotice {
  const name = message.client_name ?? unnamedClient();
  return {
    id: (previous?.id ?? 0) + 1,
    text: changeText(
      name,
      message.kind,
      message.ops,
      before,
      localizedCatalog(catalog, getLocale()),
    ),
    note: message.note?.trim() || null,
    version: message.version,
    undoable: message.kind !== "undo",
  };
}

function receiveReject(
  state: LiveState,
  message: Extract<ServerMessage, { type: "reject" }>,
  context: LiveContext,
): Step {
  if (message.id === null && state.initFrom === "stored") {
    // The server refused the patch kept in this browser: start from the first template.
    const patch = context.defaultPatch();
    return { state: { ...state, initFrom: "default" }, send: [{ type: "init", patch }] };
  }
  const pending = state.pending.filter((group) => group.id !== message.id);
  const error = message.error ?? state.error;
  return { state: rebase({ ...state, pending, error }, context.catalog), send: [] };
}

// The view is the confirmed patch with the pending groups on top; a group that no longer
// applies is dropped in silence, the server would refuse it anyway. An unchanged view keeps
// its identity, so nothing downstream redraws or resyncs for nothing.
function rebase(state: LiveState, catalog: Catalog): LiveState {
  if (!state.confirmed) return state;
  let view = state.confirmed;
  const pending: Pending[] = [];
  for (const group of state.pending) {
    try {
      view = applyOperations(view, group.ops, catalog).patch;
      pending.push(group);
    } catch (error) {
      if (!(error instanceof OperationError)) throw error;
    }
  }
  if (state.view && sameJson(state.view, view)) view = state.view;
  return { ...state, view, pending };
}

function sendHeld(state: LiveState, now: number): Step {
  const tail = state.pending.at(-1);
  return tail && !tail.sent ? sendTail(state, now) : { state, send: [] };
}

function sendTail(state: LiveState, now: number): Step {
  const tail = state.pending.at(-1);
  if (!tail || !state.online) return { state, send: [] };
  const lastSent = tail.coalesceKey
    ? { ...state.lastSent, [tail.coalesceKey]: now }
    : state.lastSent;
  return {
    state: {
      ...state,
      pending: [...state.pending.slice(0, -1), { ...tail, sent: true }],
      lastSent,
    },
    send: [applyMessage(tail, state)],
  };
}

function applyMessage(group: Pending, state: LiveState): ClientMessage {
  const message: ClientMessage = {
    type: "apply",
    id: group.id,
    base_version: state.version,
    ops: group.ops,
  };
  if (group.coalesceKey) message.coalesce_key = group.coalesceKey;
  return message;
}

/** Whether two JSON values are equal, whatever the order of object keys. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => sameJson(item, b[i]))
    );
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]))
  );
}
