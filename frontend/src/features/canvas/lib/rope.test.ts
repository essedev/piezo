import { describe, expect, it } from "vitest";
import { Rope } from "./rope";

describe("rope", () => {
  it("hangs below both plugs and comes to rest", () => {
    const rope = new Rope({ x: 0, y: 0 }, { x: 300, y: 0 });
    let frames = 0;
    while (rope.step() && frames < 2000) frames++;
    expect(frames).toBeLessThan(2000);
    expect(rope.lowestY()).toBeGreaterThan(30);
  });

  it("starts with its ends on the plugs", () => {
    const path = new Rope({ x: 10, y: 20 }, { x: 110, y: 60 }).path();
    expect(path.startsWith("M 10.0 20.0")).toBe(true);
    expect(path.endsWith("L 110.0 60.0")).toBe(true);
  });

  it("leaves both plugs heading down while it hangs", () => {
    const rope = new Rope({ x: 0, y: 0 }, { x: 300, y: 0 });
    rope.settle();
    // Screen coordinates: 90 degrees points down.
    expect(rope.endAngle("start")).toBeGreaterThan(0);
    expect(rope.endAngle("start")).toBeLessThan(90);
    expect(rope.endAngle("end")).toBeGreaterThan(90);
    expect(rope.endAngle("end")).toBeLessThan(180);
  });

  it("follows a plug that moves and settles again", () => {
    const rope = new Rope({ x: 0, y: 0 }, { x: 200, y: 0 });
    rope.settle();
    rope.setEnds({ x: 0, y: 0 }, { x: 200, y: 300 });
    expect(rope.step()).toBe(true);
    rope.settle();
    expect(rope.path().endsWith("L 200.0 300.0")).toBe(true);
    expect(rope.lowestY()).toBeGreaterThanOrEqual(300);
  });
});
