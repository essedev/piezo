import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { BEHAVIORS, FAMILIES, SIGNALS } from "./characteristics";

describe("characteristics", () => {
  it.each(catalog.modules.map((m) => [m.label, m] as const))(
    "%s declares a known family and behavior",
    (_label, spec) => {
      expect(FAMILIES.map((f) => f.id)).toContain(spec.family);
      expect(Object.keys(BEHAVIORS)).toContain(spec.behavior);
      expect(spec.jargon, "the word synth players use").not.toBe("");
      for (const port of [...spec.inputs, ...spec.outputs]) {
        expect(
          SIGNALS.map((k) => k.id),
          `${spec.type}.${port.id}`,
        ).toContain(port.signal);
      }
    },
  );

  // Read from the DSP, not from the names: what each jack really carries or expects.
  it("every port declares the signal its DSP carries", () => {
    const signals = Object.fromEntries(
      catalog.modules.map((m) => [
        m.type,
        [
          ...m.inputs.map((p) => `in ${p.id}:${p.signal}`),
          ...m.outputs.map((p) => `out ${p.id}:${p.signal}`),
        ],
      ]),
    );
    expect(signals).toEqual({
      keyboard: ["out pitch:control", "out gate:gate", "out velocity:control"],
      osc: ["in pitch:control", "in shape_cv:control", "out out:audio"],
      ladder: ["in in:audio", "in cutoff_cv:control", "in resonance_cv:control", "out out:audio"],
      env: ["in gate:gate", "out out:control"],
      vca: ["in in:audio", "in cv:control", "out out:audio"],
      clock: ["out tick:gate"],
      attenuverter: ["in in:control", "out out:control"],
      lfo: ["in reset:gate", "out out:control"],
      divider: ["in clock:gate", "in reset:gate", "out out:gate"],
      quantizer: ["in in:control", "out out:control", "out change:gate"],
      coin: ["in in:gate", "out out:gate"],
      delay: ["in in:audio", "out out:audio"],
      reverb: ["in in:audio", "out left:audio", "out right:audio"],
      sequencer: ["in clock:gate", "in reset:gate", "out pitch:control", "out gate:gate"],
      random: ["in clock:gate", "out out:control"],
      output: ["in left:audio", "in right:audio"],
    });
  });
});
