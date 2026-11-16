import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { defaultPatch } from "./default-patch";
import { OperationError, applyOperations, freeModuleId, type Operation } from "./operations";

const start = defaultPatch(catalog);

// Every operation must be exactly undone by its inverse, order of lists included.
const roundTrips: [string, Operation[]][] = [
  ["add_module", [{ op: "add_module", id: "cristallo-2", type: "osc", position: { x: 1, y: 2 } }]],
  ["remove_module with cables", [{ op: "remove_module", id: "prisma-1" }]],
  ["move_module", [{ op: "move_module", id: "valvola-1", position: { x: -50, y: 75 } }]],
  [
    "connect",
    [
      {
        op: "connect",
        from: { module: "cristallo-1", port: "out" },
        to: { module: "altoparlante-1", port: "right" },
      },
    ],
  ],
  [
    "disconnect a middle cable",
    [
      {
        op: "disconnect",
        from: { module: "cristallo-1", port: "out" },
        to: { module: "prisma-1", port: "in" },
      },
    ],
  ],
  ["set_param", [{ op: "set_param", module: "prisma-1", param: "cutoff", value: 3000 }]],
  [
    "set_cable_color",
    [
      {
        op: "set_cable_color",
        from: { module: "cristallo-1", port: "out" },
        to: { module: "prisma-1", port: "in" },
        color: 0,
      },
    ],
  ],
  [
    "replace_patch",
    [
      {
        op: "replace_patch",
        patch: { ...start, cables: [], layout: { ...start.layout, cables: {} } },
      },
    ],
  ],
  [
    "a batch",
    [
      { op: "add_module", id: "lfo", type: "osc", position: { x: 0, y: 0 } },
      {
        op: "connect",
        from: { module: "lfo", port: "out" },
        to: { module: "cristallo-1", port: "pitch" },
      },
      { op: "remove_module", id: "respiro-1" },
    ],
  ],
];

describe("operations", () => {
  it.each(roundTrips)("%s is undone by its inverse", (_name, ops) => {
    const applied = applyOperations(start, ops, catalog);
    expect(applied.patch).not.toEqual(start);
    expect(applyOperations(applied.patch, applied.inverse, catalog).patch).toEqual(start);
  });

  it("removing a module takes its cables and layout with it", () => {
    const { patch } = applyOperations(start, [{ op: "remove_module", id: "respiro-1" }], catalog);
    expect(
      patch.cables.some((c) => c.from.module === "respiro-1" || c.to.module === "respiro-1"),
    ).toBe(false);
    expect(patch.layout.modules["respiro-1"]).toBeUndefined();
  });

  it("a new module carries every parameter", () => {
    const { patch } = applyOperations(
      start,
      [{ op: "add_module", id: "f2", type: "ladder", position: { x: 0, y: 0 } }],
      catalog,
    );
    const ladder = catalog.modules.find((m) => m.type === "ladder")!;
    expect(Object.keys(patch.modules.at(-1)!.params)).toEqual(ladder.params.map((p) => p.id));
  });

  it.each<[string, Operation]>([
    ["unknown type", { op: "add_module", id: "x", type: "theremin", position: { x: 0, y: 0 } }],
    ["taken id", { op: "add_module", id: "cristallo-1", type: "osc", position: { x: 0, y: 0 } }],
    ["bad id", { op: "add_module", id: "Osc 2", type: "osc", position: { x: 0, y: 0 } }],
    ["missing module", { op: "remove_module", id: "nope" }],
    [
      "output used as input",
      {
        op: "connect",
        from: { module: "cristallo-1", port: "out" },
        to: { module: "valvola-1", port: "out" },
      },
    ],
    [
      "duplicate cable",
      {
        op: "connect",
        from: { module: "cristallo-1", port: "out" },
        to: { module: "prisma-1", port: "in" },
      },
    ],
    ["param out of range", { op: "set_param", module: "prisma-1", param: "resonance", value: 2 }],
    ["unknown param", { op: "set_param", module: "prisma-1", param: "drive", value: 1 }],
    [
      "color out of the palette",
      {
        op: "set_cable_color",
        from: { module: "cristallo-1", port: "out" },
        to: { module: "prisma-1", port: "in" },
        color: 9,
      },
    ],
  ])("rejects %s", (_name, op) => {
    expect(() => applyOperations(start, [op], catalog)).toThrow(OperationError);
  });

  it("a failing batch changes nothing", () => {
    const ops: Operation[] = [
      { op: "remove_module", id: "valvola-1" },
      { op: "remove_module", id: "valvola-1" },
    ];
    expect(() => applyOperations(start, ops, catalog)).toThrow(OperationError);
  });

  it("gives a new cable the least used color and keeps it through undo", () => {
    const connect: Operation = {
      op: "connect",
      from: { module: "cristallo-1", port: "out" },
      to: { module: "altoparlante-1", port: "right" },
    };
    const { patch, inverse } = applyOperations(start, [connect], catalog);
    const key = "cristallo-1.out>altoparlante-1.right";
    const used = Object.values(start.layout.cables);
    const color = patch.layout.cables[key];
    expect(used.filter((c) => c === color).length).toBe(
      Math.min(...[0, 1, 2, 3, 4, 5].map((c) => used.filter((u) => u === c).length)),
    );
    const removed = applyOperations(patch, [{ op: "remove_module", id: "cristallo-1" }], catalog);
    const restored = applyOperations(removed.patch, removed.inverse, catalog).patch;
    expect(restored.layout.cables[key]).toBe(color);
    expect(applyOperations(patch, inverse, catalog).patch).toEqual(start);
  });

  it("finds a free readable id", () => {
    expect(freeModuleId(start, catalog, "osc")).toBe("cristallo-2");
    expect(freeModuleId(start, catalog, "random")).toBe("dado-1");
  });
});
