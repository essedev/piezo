import { describe, expect, it } from "vitest";
import type { Cable } from "@engine/patch";
import { CableRopes, replug } from "./replug";

const cable: Cable = {
  from: { module: "valvola-1", port: "out" },
  to: { module: "altoparlante-1", port: "left" },
};
const right = { module: "altoparlante-1", port: "right" };

describe("replug", () => {
  it("changes nothing when the plug goes back into its own input", () => {
    // Its own input is never a valid target: the cable is already there.
    expect(replug(cable, cable.to, false)).toEqual({ ops: [], plugged: cable });
  });

  it("moves the cable to another input in one edit", () => {
    const moved = { from: cable.from, to: right };
    expect(replug(cable, right, true)).toEqual({
      ops: [
        { op: "disconnect", from: cable.from, to: cable.to },
        { op: "connect", from: cable.from, to: right },
      ],
      plugged: moved,
    });
  });

  it("unplugs the cable dropped on nothing or where it cannot go", () => {
    const unplugged = {
      ops: [{ op: "disconnect", from: cable.from, to: cable.to }],
      plugged: null,
    };
    expect(replug(cable, null, false)).toEqual(unplugged);
    expect(replug(cable, right, false)).toEqual(unplugged);
  });
});

describe("cable ropes", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 200, y: 0 };

  it("hands the held rope to the cable it lands as", () => {
    const ropes = new CableRopes();
    const rope = ropes.ropeFor("old", a, b);
    ropes.attach("old", rope);
    ropes.hold("old");
    expect(ropes.held).toBe(rope);
    // The old edge goes away while the rope is held: that must not lose it.
    ropes.detach("old", rope);
    ropes.land({ from: cable.from, to: right });
    expect(ropes.held).toBeNull();
    expect(ropes.ropeFor("valvola-1.out>altoparlante-1.right", a, b)).toBe(rope);
    expect(ropes.ropeFor("old", a, b)).not.toBe(rope);
  });

  it("lets an unplugged cable's rope go", () => {
    const ropes = new CableRopes();
    const rope = ropes.ropeFor("old", a, b);
    ropes.attach("old", rope);
    ropes.hold("old");
    ropes.land(null);
    expect(ropes.held).toBeNull();
    expect(ropes.ropeFor("old", a, b)).not.toBe(rope);
  });
  it("keeps a cable's depth when it moves to another parameter", () => {
    const modulating = { ...cable, to: { module: "prisma-1", port: "cutoff" }, amount: -0.5 };
    const to = { module: "prisma-1", port: "resonance" };
    expect(replug(modulating, to, true, true).plugged).toEqual({ ...modulating, to });
  });

  it("gives a depth to a cable that moves into a parameter, and none back into an input", () => {
    const to = { module: "prisma-1", port: "cutoff" };
    expect(replug(cable, to, true, true).plugged).toEqual({ ...cable, to, amount: 0.25 });
    const modulating = { ...cable, to, amount: 0.5 };
    expect(replug(modulating, right, true, false).plugged).toEqual({ from: cable.from, to: right });
  });
});
