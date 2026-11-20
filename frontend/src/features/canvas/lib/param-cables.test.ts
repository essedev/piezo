import { describe, expect, it } from "vitest";
import type { Patch } from "@engine/patch";
import { clampAmount, formatAmount, modulation } from "./param-cables";

describe("param cables", () => {
  it("sums the depth of every cable into the same parameter", () => {
    const end = (port: string) => ({ module: "prisma-1", port });
    const patch = {
      cables: [
        { from: { module: "marea-1", port: "out" }, to: end("cutoff"), amount: 0.5 },
        { from: { module: "dado-1", port: "out" }, to: end("cutoff"), amount: -0.25 },
        { from: { module: "cristallo-1", port: "out" }, to: end("in") },
      ],
    } as Patch;
    expect(modulation(patch)).toEqual(new Map([["prisma-1", { cutoff: 0.25 }]]));
  });

  it("keeps a depth within its range, on hundredths", () => {
    expect(clampAmount(1.7)).toBe(1);
    expect(clampAmount(-3)).toBe(-1);
    expect(clampAmount(0.12345)).toBe(0.12);
  });

  it("writes the sign of a depth", () => {
    expect(formatAmount(0.25)).toBe("+0.25");
    expect(formatAmount(-1)).toBe("-1");
    expect(formatAmount(0)).toBe("0");
  });
});
