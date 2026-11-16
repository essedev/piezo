import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { BEHAVIORS, FAMILIES } from "./characteristics";

describe("characteristics", () => {
  it.each(catalog.modules.map((m) => [m.label, m] as const))(
    "%s declares a known family and behavior",
    (_label, spec) => {
      expect(FAMILIES.map((f) => f.id)).toContain(spec.family);
      expect(Object.keys(BEHAVIORS)).toContain(spec.behavior);
      expect(spec.jargon, "the word synth players use").not.toBe("");
    },
  );
});
