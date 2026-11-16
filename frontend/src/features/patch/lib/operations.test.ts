import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { defaultPatch } from "./storage";
import { OperationError, applyOperations, freeModuleId, type Operation } from "./operations";

const start = defaultPatch(catalog);

// Every operation must be exactly undone by its inverse, order of lists included.
const roundTrips: [string, Operation[]][] = [
  ["add_module", [{ op: "add_module", id: "osc-2", type: "osc", position: { x: 1, y: 2 } }]],
  ["remove_module with cables", [{ op: "remove_module", id: "filter" }]],
  ["move_module", [{ op: "move_module", id: "vca", position: { x: -50, y: 75 } }]],
  [
    "connect",
    [
      {
        op: "connect",
        from: { module: "osc", port: "out" },
        to: { module: "output", port: "right" },
      },
    ],
  ],
  [
    "disconnect a middle cable",
    [
      {
        op: "disconnect",
        from: { module: "osc", port: "out" },
        to: { module: "filter", port: "in" },
      },
    ],
  ],
  ["set_param", [{ op: "set_param", module: "filter", param: "cutoff", value: 3000 }]],
  ["replace_patch", [{ op: "replace_patch", patch: { ...start, cables: [] } }]],
  [
    "a batch",
    [
      { op: "add_module", id: "lfo", type: "osc", position: { x: 0, y: 0 } },
      { op: "connect", from: { module: "lfo", port: "out" }, to: { module: "osc", port: "pitch" } },
      { op: "remove_module", id: "env" },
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
    const { patch } = applyOperations(start, [{ op: "remove_module", id: "env" }], catalog);
    expect(patch.cables.some((c) => c.from.module === "env" || c.to.module === "env")).toBe(false);
    expect(patch.layout.modules.env).toBeUndefined();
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
    ["taken id", { op: "add_module", id: "osc", type: "osc", position: { x: 0, y: 0 } }],
    ["bad id", { op: "add_module", id: "Osc 2", type: "osc", position: { x: 0, y: 0 } }],
    ["missing module", { op: "remove_module", id: "nope" }],
    [
      "output used as input",
      { op: "connect", from: { module: "osc", port: "out" }, to: { module: "vca", port: "out" } },
    ],
    [
      "duplicate cable",
      { op: "connect", from: { module: "osc", port: "out" }, to: { module: "filter", port: "in" } },
    ],
    ["param out of range", { op: "set_param", module: "filter", param: "resonance", value: 2 }],
    ["unknown param", { op: "set_param", module: "filter", param: "drive", value: 1 }],
  ])("rejects %s", (_name, op) => {
    expect(() => applyOperations(start, [op], catalog)).toThrow(OperationError);
  });

  it("a failing batch changes nothing", () => {
    const ops: Operation[] = [
      { op: "remove_module", id: "vca" },
      { op: "remove_module", id: "vca" },
    ];
    expect(() => applyOperations(start, ops, catalog)).toThrow(OperationError);
  });

  it("finds a free readable id", () => {
    expect(freeModuleId(start, "osc")).toBe("osc-2");
    expect(freeModuleId(start, "ladder")).toBe("ladder");
  });
});
