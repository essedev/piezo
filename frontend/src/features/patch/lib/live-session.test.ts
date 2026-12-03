import { describe, expect, it } from "vitest";
import type { Patch } from "@engine/patch";
import { catalog } from "../../../test/catalog";
import { defaultPatch } from "./default-patch";
import {
  THROTTLE_MS,
  canRedo,
  canUndo,
  disconnected,
  flush,
  initialLiveState,
  localApply,
  nextFlushAt,
  receive,
  request,
  requestArrange,
  sameJson,
  shownDocument,
  type LiveContext,
  type LiveDocument,
  type LiveState,
  type ServerMessage,
  type Step,
} from "./live-session";
import type { Operation } from "./operations";

const start = defaultPatch(catalog);
const context = (stored: Patch | null = null): LiveContext => ({
  catalog,
  storedPatch: () => stored,
  defaultPatch: () => start,
});

const UNTITLED: LiveDocument = { id: null, name: null, dirty: false };
const snapshot = (patch: Patch | null, version = 0, document = UNTITLED): ServerMessage => ({
  type: "snapshot",
  version,
  patch,
  can_undo: false,
  can_redo: false,
  client: "page:me",
  document,
});

const cutoff = (value: number): Operation[] => [
  { op: "set_param", module: "prisma-1", param: "cutoff", value },
];
const resonance = (value: number): Operation[] => [
  { op: "set_param", module: "prisma-1", param: "resonance", value },
];
const param = (patch: Patch | null, name: string) =>
  patch!.modules.find((m) => m.id === "prisma-1")!.params[name];

function change(
  version: number,
  ops: Operation[],
  from: { client?: string; id?: string; mcp?: string; note?: string } = {},
): ServerMessage {
  return {
    type: "change",
    version,
    ops,
    kind: "do",
    actor: from.mcp ? "llm" : "user",
    client: from.client ?? (from.mcp ? "oauth:client" : "page:other"),
    client_name: from.mcp ?? null,
    id: from.id ?? null,
    note: from.note ?? null,
    can_undo: true,
    can_redo: false,
    document: { ...UNTITLED, dirty: true },
  };
}

function online(): LiveState {
  return receive(initialLiveState(), snapshot(start), context(), 0).state;
}

function edit(state: LiveState, id: string, ops: Operation[], now: number, key?: string): Step {
  return localApply(state, { id, ops, coalesceKey: key }, catalog, now);
}

describe("live session", () => {
  it("first connection: init with the stored patch, then forget it", () => {
    const stored = { ...start, modules: start.modules.slice(0, 0), cables: [] };
    stored.layout = { modules: {} };
    const asked = receive(initialLiveState(), snapshot(null), context(stored), 0);
    expect(asked.send).toEqual([{ type: "init", patch: stored }]);
    const created = receive(asked.state, snapshot(stored), context(stored), 1);
    expect(created.clearStored).toBe(true);
    expect(created.state.view).toEqual(stored);
  });

  it("first connection without a stored patch: init with the default, nothing to forget", () => {
    const asked = receive(initialLiveState(), snapshot(null), context(), 0);
    expect(asked.send).toEqual([{ type: "init", patch: start }]);
    expect(receive(asked.state, snapshot(start), context(), 1).clearStored).toBe(false);
  });

  it("a refused stored patch falls back to the default", () => {
    const asked = receive(initialLiveState(), snapshot(null), context(start), 0);
    const refused = receive(
      asked.state,
      { type: "reject", id: null, error: "patch non valida", version: null },
      context(start),
      1,
    );
    expect(refused.send).toEqual([{ type: "init", patch: start }]);
    expect(refused.state.initFrom).toBe("default");
  });

  it("an edit shows at once and is sent with the version it saw", () => {
    const step = edit(online(), "a", cutoff(700), 0);
    expect(param(step.state.view, "cutoff")).toBe(700);
    expect(param(step.state.confirmed, "cutoff")).not.toBe(700);
    expect(step.send).toEqual([{ type: "apply", id: "a", base_version: 0, ops: cutoff(700) }]);
    expect(canUndo(step.state)).toBe(true);
  });

  it("an invalid edit is refused locally and sends nothing", () => {
    const step = edit(online(), "a", [{ op: "remove_module", id: "nope" }], 0);
    expect(step.send).toEqual([]);
    expect(step.state.pending).toEqual([]);
    expect(step.state.error).toContain("non esiste");
  });

  it("the own change confirms the group, keeping the same view object", () => {
    const sent = edit(online(), "a", cutoff(700), 0).state;
    const confirmed = receive(
      sent,
      change(1, cutoff(700), { client: "page:me", id: "a" }),
      context(),
      1,
    );
    expect(confirmed.state.pending).toEqual([]);
    expect(confirmed.state.version).toBe(1);
    expect(confirmed.state.view).toBe(sent.view);
  });

  it("a remote change rebases the pending groups on top", () => {
    const sent = edit(online(), "a", cutoff(700), 0).state;
    const remote = receive(sent, change(1, resonance(0.9)), context(), 1).state;
    expect(remote.pending.map((g) => g.id)).toEqual(["a"]);
    expect(param(remote.view, "cutoff")).toBe(700);
    expect(param(remote.view, "resonance")).toBe(0.9);
    expect(param(remote.confirmed, "cutoff")).not.toBe(700);
  });

  it("a group that no longer applies is dropped in silence", () => {
    const connect: Operation[] = [
      {
        op: "connect",
        from: { module: "valvola-1", port: "out" },
        to: { module: "altoparlante-1", port: "right" },
      },
    ];
    const ready = edit(online(), "a", cutoff(700), 0).state;
    const sent = edit(ready, "b", connect, 1).state;
    const removed = receive(
      sent,
      change(1, [{ op: "remove_module", id: "valvola-1" }]),
      context(),
      2,
    );
    expect(removed.state.pending.map((g) => g.id)).toEqual(["a"]);
    expect(removed.state.error).toBeNull();
  });

  it("a reject drops the group and says why", () => {
    const sent = edit(online(), "a", cutoff(700), 0).state;
    const rejected = receive(
      sent,
      { type: "reject", id: "a", error: "no", version: 0 },
      context(),
      1,
    ).state;
    expect(rejected.pending).toEqual([]);
    expect(rejected.view).toEqual(start);
    expect(rejected.error).toBe("no");
  });

  it("a reject without error (already applied) drops the group silently", () => {
    const sent = edit(online(), "a", cutoff(700), 0).state;
    const reject: ServerMessage = { type: "reject", id: "a", error: null, version: 1 };
    expect(receive(sent, reject, context(), 1).state.error).toBeNull();
  });

  it("a gap in the versions asks for a new snapshot", () => {
    expect(receive(online(), change(2, cutoff(700)), context(), 0).resync).toBe(true);
  });

  it("a drag sends at most one message per key every 50 ms, and always the last value", () => {
    const key = "param:prisma-1.cutoff";
    let step = edit(online(), "a", cutoff(700), 0, key);
    expect(step.send).toHaveLength(1);
    step = edit(step.state, "b", cutoff(800), 16, key);
    expect(step.send).toEqual([]);
    step = edit(step.state, "c", cutoff(900), 32, key);
    expect(step.send).toEqual([]);
    expect(param(step.state.view, "cutoff")).toBe(900);
    expect(nextFlushAt(step.state)).toBe(THROTTLE_MS);
    expect(flush(step.state, 40).send).toEqual([]);
    const flushed = flush(step.state, THROTTLE_MS);
    expect(flushed.send).toEqual([
      { type: "apply", id: "b", base_version: 0, ops: cutoff(900), coalesce_key: key },
    ]);
    expect(nextFlushAt(flushed.state)).toBeNull();
  });

  it("another edit sends the held group first, in order", () => {
    const key = "param:prisma-1.cutoff";
    let step = edit(online(), "a", cutoff(700), 0, key);
    step = edit(step.state, "b", cutoff(800), 10, key);
    step = edit(step.state, "c", resonance(0.5), 20);
    expect(step.send.map((m) => (m.type === "apply" ? m.id : m.type))).toEqual(["b", "c"]);
  });

  it("undo is asked of the server after the held edits, never applied locally", () => {
    const key = "param:prisma-1.cutoff";
    let step = edit(online(), "a", cutoff(700), 0, key);
    step = edit(step.state, "b", cutoff(800), 10, key);
    const undo = request(step.state, "undo", 20);
    expect(undo.send.map((m) => m.type)).toEqual(["apply", "undo"]);
    expect(undo.state.view).toBe(step.state.view);
    expect(canRedo(undo.state)).toBe(false);
  });

  it("offline, edits wait and go again after the next snapshot", () => {
    const sent = edit(online(), "a", cutoff(700), 0).state;
    const offline = disconnected(sent);
    expect(canUndo(offline)).toBe(false);
    expect(request(offline, "undo", 1).send).toEqual([]);
    const queued = edit(offline, "b", resonance(0.5), 1);
    expect(queued.send).toEqual([]);
    expect(param(queued.state.view, "resonance")).toBe(0.5);
    // The server had applied "a" before the connection dropped.
    const applied = receive(initialLiveState(), snapshot(start), context(), 0).state;
    const serverPatch = edit(applied, "x", cutoff(700), 0).state.view;
    const back = receive(queued.state, snapshot(serverPatch, 1), context(), 2);
    expect(back.send.map((m) => (m.type === "apply" ? [m.id, m.base_version] : m.type))).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
    expect(back.state.pending.every((g) => g.sent)).toBe(true);
    expect(param(back.state.view, "resonance")).toBe(0.5);
  });
});

describe("changes of MCP clients", () => {
  it("name the client and what it did, with the modules' character names", () => {
    const add: Operation[] = [
      { op: "add_module", id: "cristallo-2", type: "osc", position: { x: 0, y: 0 } },
    ];
    const added = receive(online(), change(1, add, { mcp: "Claude Code" }), context(), 0).state;
    expect(added.remote).toMatchObject({
      id: 1,
      text: "Claude Code ha aggiunto Cristallo",
      note: null,
      version: 1,
      undoable: true,
    });
    const tuned = receive(added, change(2, cutoff(900), { mcp: "Claude Code" }), context(), 0);
    expect(tuned.state.remote?.text).toBe("Claude Code ha regolato Taglio di Prisma");
    expect(tuned.state.remote?.id).toBe(2);
  });

  it("carry the reason the client gave, when there is one", () => {
    const reason = "Più apertura per far respirare il basso";
    const opened = receive(
      online(),
      change(1, cutoff(900), { mcp: "Claude", note: ` ${reason} ` }),
      context(),
      0,
    );
    expect(opened.state.remote?.note).toBe(reason);
    const blank = receive(
      opened.state,
      change(2, cutoff(800), { mcp: "Claude", note: "  " }),
      context(),
      0,
    );
    expect(blank.state.remote?.note).toBeNull();
  });

  it("leave the notice alone for the user's own changes", () => {
    const added = receive(online(), change(1, cutoff(900), { mcp: "Inspector" }), context(), 0);
    const mine = receive(added.state, change(2, cutoff(800)), context(), 0).state;
    expect(mine.remote).toEqual(added.state.remote);
  });
});

describe("the document", () => {
  it("follows snapshots, changes and document messages", () => {
    const saved = { id: "d1", name: "Giro", dirty: false };
    const opened = receive(initialLiveState(), snapshot(start, 0, saved), context(), 0);
    expect(opened.state.document).toEqual(saved);
    const edited = receive(opened.state, change(1, cutoff(900)), context(), 0).state;
    expect(edited.document.dirty).toBe(true);
    const message: ServerMessage = { type: "document", version: 1, document: saved };
    const again = receive(edited, message, context(), 0).state;
    expect(again.document).toEqual(saved);
    expect(again.documentEvents).toBe(1);
    expect(again.version).toBe(1);
  });

  it("counts an edit still on its way as an unsaved change", () => {
    const saved = { id: "d1", name: "Giro", dirty: false };
    const opened = receive(initialLiveState(), snapshot(start, 0, saved), context(), 0);
    expect(shownDocument(opened.state).dirty).toBe(false);
    const pending = edit(opened.state, "a", cutoff(700), 0).state;
    expect(shownDocument(pending)).toEqual({ ...saved, dirty: true });
  });
});

describe("arrange", () => {
  it("goes after the held edits, and not while offline", () => {
    const held = edit(edit(online(), "a", cutoff(700), 0, "k").state, "b", cutoff(710), 10, "k");
    const asked = requestArrange(held.state, "r1", 20);
    expect(asked.send.map((m) => m.type)).toEqual(["apply", "arrange"]);
    expect(requestArrange(disconnected(online()), "r2", 0).send).toEqual([]);
  });
});

describe("sameJson", () => {
  it("ignores the order of object keys, not of arrays", () => {
    expect(sameJson({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true);
    expect(sameJson({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameJson({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });
});

describe("glides", () => {
  const scene: Operation[] = [
    {
      op: "set_scene",
      id: "chiara",
      scene: { name: "Chiara", values: { "prisma-1.cutoff": 4000 } },
    },
  ];
  const recall = (morph_s?: number): Operation[] => [{ op: "recall_scene", id: "chiara", morph_s }];

  it("a recall with a glide here asks the engine to glide, once per recall", () => {
    const saved = edit(online(), "a", scene, 0).state;
    expect(saved.glide).toBeNull();
    const now = edit(saved, "b", recall(), 1000).state;
    expect(now.glide).toBeNull();
    const glided = edit(now, "c", recall(4), 2000).state;
    expect(glided.glide).toEqual({ seq: 1, morphS: 4 });
    // Our own change confirmed does not glide again; another client's recall does.
    const confirmed = receive(
      glided,
      change(1, scene, { client: "page:me", id: "a" }),
      context(),
      3000,
    ).state;
    expect(confirmed.glide).toEqual({ seq: 1, morphS: 4 });
    const theirs = receive(
      confirmed,
      change(2, recall(2), { client: "page:other", id: "x" }),
      context(),
      4000,
    ).state;
    expect(theirs.glide).toEqual({ seq: 2, morphS: 2 });
  });
});
