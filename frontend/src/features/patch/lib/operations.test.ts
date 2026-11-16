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
    "replace_patch",
    [
      {
        op: "replace_patch",
        patch: { ...start, cables: [] },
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

  it("connects any output to any input: the signal kind informs, it never forbids", () => {
    const gateToPitch = {
      op: "connect" as const,
      from: { module: "tastiera-1", port: "gate" },
      to: { module: "cristallo-1", port: "pitch" },
    };
    const keyboard = catalog.modules.find((m) => m.type === "keyboard")!;
    const osc = catalog.modules.find((m) => m.type === "osc")!;
    expect(keyboard.outputs.find((p) => p.id === "gate")?.signal).toBe("gate");
    expect(osc.inputs.find((p) => p.id === "pitch")?.signal).toBe("control");
    const { patch } = applyOperations(start, [gateToPitch], catalog);
    expect(patch.cables.at(-1)).toEqual({ from: gateToPitch.from, to: gateToPitch.to });
  });

  it("finds a free readable id", () => {
    expect(freeModuleId(start, catalog, "osc")).toBe("cristallo-2");
    expect(freeModuleId(start, catalog, "random")).toBe("dado-1");
  });
});
