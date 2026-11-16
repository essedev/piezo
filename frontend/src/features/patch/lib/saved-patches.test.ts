import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { applyOperations } from "./operations";
import { defaultPatch } from "./default-patch";
import { MAX_SAVED, soundSignature, withCopy, type SavedPatch } from "./saved-patches";

const start = defaultPatch(catalog);
const copy = (n: number, patch = start): SavedPatch => ({ id: `p${n}`, savedAt: n, patch });

describe("saved patches", () => {
  it("ignore order and layout when comparing sounds", () => {
    const moved = applyOperations(
      start,
      [{ op: "move_module", id: "cristallo-1", position: { x: 999, y: 999 } }],
      catalog,
    ).patch;
    const reordered = { ...start, modules: [...start.modules].reverse() };
    expect(soundSignature(moved)).toBe(soundSignature(start));
    expect(soundSignature(reordered)).toBe(soundSignature(start));
    const tuned = applyOperations(
      start,
      [{ op: "set_param", module: "cristallo-1", param: "tune", value: 3 }],
      catalog,
    ).patch;
    expect(soundSignature(tuned)).not.toBe(soundSignature(start));
  });

  it("skip a copy that sounds like the newest one and keep the most recent", () => {
    expect(withCopy([copy(1)], copy(2))).toHaveLength(1);
    const many = Array.from({ length: MAX_SAVED }, (_, i) => copy(i, { ...start, cables: [] }));
    const next = withCopy(many, copy(99));
    expect(next).toHaveLength(MAX_SAVED);
    expect(next[0].id).toBe("p99");
  });
});
