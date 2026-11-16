import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { initialState, patchReducer, type PatchAction } from "./history";
import { defaultPatch } from "./default-patch";

const reduce = patchReducer(catalog);
const start = initialState(defaultPatch(catalog));

function run(...actions: PatchAction[]) {
  return actions.reduce(reduce, start);
}

const cutoff = (value: number, at: number): PatchAction => ({
  type: "apply",
  actor: "user",
  ops: [{ op: "set_param", module: "prisma-1", param: "cutoff", value }],
  at,
  coalesceKey: "param:filter.cutoff",
});

const cutoffOf = (state: ReturnType<typeof run>) =>
  state.patch.modules.find((m) => m.id === "prisma-1")!.params.cutoff;

describe("history", () => {
  it("undo and redo walk the entries", () => {
    const moved = run({
      type: "apply",
      actor: "user",
      ops: [{ op: "move_module", id: "cristallo-1", position: { x: 5, y: 5 } }],
      at: 0,
    });
    const undone = reduce(moved, { type: "undo" });
    expect(undone.patch).toEqual(start.patch);
    expect(reduce(undone, { type: "redo" }).patch).toEqual(moved.patch);
  });

  it("a slider drag is one entry, undone to the value before the drag", () => {
    const dragged = run(cutoff(700, 0), cutoff(900, 100), cutoff(1500, 200));
    expect(dragged.past).toHaveLength(1);
    expect(cutoffOf(dragged)).toBe(1500);
    expect(cutoffOf(reduce(dragged, { type: "undo" }))).toBe(cutoffOf(start));
  });

  it("a pause splits a drag into separate entries", () => {
    expect(run(cutoff(700, 0), cutoff(900, 5000)).past).toHaveLength(2);
  });

  it("a new edit clears the redo stack", () => {
    const state = run(cutoff(700, 0), { type: "undo" }, cutoff(800, 9000));
    expect(state.future).toHaveLength(0);
  });

  it("a rejected operation keeps the patch and reports the error", () => {
    const state = run({
      type: "apply",
      actor: "llm",
      ops: [{ op: "remove_module", id: "x" }],
      at: 0,
    });
    expect(state.patch).toBe(start.patch);
    expect(state.error).toContain("non esiste");
  });
});
