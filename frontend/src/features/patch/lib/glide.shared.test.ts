// The shared glide cases in contracts/glide, also run by pytest on backend/app/patch/glide.py.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { glideSteps, type GlideStep } from "@engine/glide";

interface GlideCase {
  name: string;
  param: { min: number; max: number; step: number; scale: "linear" | "log" };
  from: number;
  to: number;
  duration_s: number;
  expect: GlideStep[];
}

const cases = (
  JSON.parse(
    readFileSync(new URL("../../../../../contracts/glide/glide.json", import.meta.url), "utf8"),
  ) as { cases: GlideCase[] }
).cases;

describe("glide_steps", () => {
  for (const c of cases) {
    it(c.name, () => {
      expect(glideSteps(c.param, c.from, c.to, c.duration_s)).toEqual(c.expect);
    });
  }
});
