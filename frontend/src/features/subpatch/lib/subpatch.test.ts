import { describe, expect, it } from "vitest";
import { patchErrors, type Patch } from "@engine/patch";
import { unrollPatch } from "@engine/unroll";
import { applyOperations } from "../../patch/lib/operations";
import { catalog } from "../../../test/catalog";
import base from "../../../../../contracts/patches/base.json";
import {
  SelectionError,
  freeDefinitionId,
  scopeOf,
  scopedOps,
  subPatchFromSelection,
} from "./subpatch";

const patch = base as unknown as Patch;

describe("subPatchFromSelection", () => {
  it("closes the selection in a sub-patch that sounds the same", () => {
    const made = subPatchFromSelection(
      patch,
      catalog,
      ["cristallo-1", "prisma-1"],
      "Voce di prova",
    );
    expect(made.definition).toBe("voce-di-prova");
    expect(made.instance).toBe("voce-di-prova-1");
    const after = applyOperations(patch, made.ops, catalog).patch;
    expect(patchErrors(after, catalog)).toEqual([]);
    const inside = after.definitions?.["voce-di-prova"]?.patch;
    expect(inside?.modules.map((m) => m.type).sort()).toEqual(["ladder", "osc", "outlet"]);
    // The engine plays the same cables, the inner modules now under the instance's id.
    const rename = (id: string) =>
      ["cristallo-1", "prisma-1"].includes(id) ? `voce-di-prova-1/${id}` : id;
    const flat = unrollPatch(patch, catalog).sound.cables.map(
      (c) => `${rename(c.from.module)}.${c.from.port}>${rename(c.to.module)}.${c.to.port}`,
    );
    const unrolled = unrollPatch(after, catalog).sound.cables.map(
      (c) => `${c.from.module}.${c.from.port}>${c.to.module}.${c.to.port}`,
    );
    expect(unrolled.sort()).toEqual(flat.sort());
    // One undo step gives the patch back.
    const undone = applyOperations(
      after,
      applyOperations(patch, made.ops, catalog).inverse,
      catalog,
    );
    expect(undone.patch).toEqual(patch);
  });

  it("one outside output reaching two modules makes one inlet", () => {
    const made = subPatchFromSelection(patch, catalog, ["prisma-1", "altoparlante-1"], "Uscita");
    const after = applyOperations(patch, made.ops, catalog).patch;
    const inside = after.definitions?.uscita?.patch;
    expect(inside?.modules.filter((m) => m.type === "inlet")).toHaveLength(1);
  });

  it("refuses an empty selection and a sub-patch inside", () => {
    expect(() => subPatchFromSelection(patch, catalog, [], "X")).toThrow(SelectionError);
    const made = subPatchFromSelection(patch, catalog, ["cristallo-1"], "Uno");
    const after = applyOperations(patch, made.ops, catalog).patch;
    expect(() => subPatchFromSelection(after, catalog, [made.instance], "Due")).toThrow(
      "una sub-patch non ne contiene altre",
    );
  });
});

describe("scopes", () => {
  it("binds the canvas's operations to a definition, and finds an instance's", () => {
    const made = subPatchFromSelection(patch, catalog, ["cristallo-1"], "Uno");
    const after = applyOperations(patch, made.ops, catalog).patch;
    expect(scopeOf(after, made.instance)).toEqual({ instance: made.instance, definition: "uno" });
    expect(scopeOf(after, "tastiera-1")).toBeNull();
    expect(freeDefinitionId(after, "Uno")).toBe("uno-2");
    expect(freeDefinitionId(after, "3 voci")).toBe("voci");
    const ops = scopedOps(
      [
        { op: "move_module", id: "cristallo-1", position: { x: 1, y: 1 } },
        { op: "remove_macro", id: "k" },
        { op: "remove_definition", id: "x" },
      ],
      "uno",
    );
    expect(ops).toEqual([
      { op: "move_module", id: "cristallo-1", position: { x: 1, y: 1 }, definition: "uno" },
      { op: "remove_macro", id: "k", definition: "uno" },
      { op: "remove_definition", id: "x" },
    ]);
  });
});
