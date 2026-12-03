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
      pattern: [
        "in clock:gate",
        "in reset:gate",
        "out pitch:control",
        "out gate:gate",
        "out velocity:control",
      ],
      random: ["in clock:gate", "out out:control"],
      output: ["in left:audio", "in right:audio"],
      diffuser: ["in in:audio", "in in_right:audio", "out left:audio", "out right:audio"],
      chorus: ["in in:audio", "in in_right:audio", "out left:audio", "out right:audio"],
      moddelay: ["in in:audio", "out left:audio", "out right:audio"],
      pitchshift: ["in in:audio", "out out:audio"],
      width: ["in in:audio", "in in_right:audio", "out left:audio", "out right:audio"],
      panner: ["in in:audio", "out left:audio", "out right:audio"],
      mixer: [
        "in in1:audio",
        "in in2:audio",
        "in in3:audio",
        "in in4:audio",
        "out left:audio",
        "out right:audio",
      ],
      compressor: ["in in:audio", "in in_right:audio", "out left:audio", "out right:audio"],
      svf: [
        "in in:audio",
        "in cutoff_cv:control",
        "out lowpass:audio",
        "out bandpass:audio",
        "out highpass:audio",
        "out notch:audio",
      ],
      sallenkey: ["in in:audio", "in cutoff_cv:control", "out out:audio"],
      folder: ["in in:audio", "out out:audio"],
      drive: ["in in:audio", "out out:audio"],
      comb: ["in in:audio", "in pitch:control", "out out:audio"],
      crusher: ["in in:audio", "out out:audio"],
      noise: ["out out:audio"],
      pluck: ["in pitch:control", "in gate:gate", "out out:audio"],
      modal: ["in in:audio", "in pitch:control", "out out:audio"],
      fm: ["in pitch:control", "in fm:audio", "out out:audio"],
      drum: ["in gate:gate", "in pitch:control", "out out:audio"],
      samplehold: ["in in:control", "in clock:gate", "out out:control"],
      slew: ["in in:control", "out out:control"],
      math: [
        "in a:control",
        "in b:control",
        "out out:control",
        "out product:control",
        "out minimum:control",
        "out maximum:control",
      ],
      crossfade: ["in a:audio", "in b:audio", "out out:audio"],
      comparator: ["in in:control", "out gate:gate", "out inverse:gate"],
      logic: [
        "in a:gate",
        "in b:gate",
        "out and:gate",
        "out or:gate",
        "out xor:gate",
        "out not:gate",
      ],
      function: ["in trigger:gate", "in in:control", "out out:control", "out end:gate"],
      burst: ["in trigger:gate", "out out:gate"],
      gatelength: ["in in:gate", "out out:gate"],
      router: [
        "in pitch:control",
        "in gate:gate",
        "in velocity:control",
        "out pitch:control",
        "out gate:gate",
        "out velocity:control",
      ],
      euclid: ["in clock:gate", "in reset:gate", "out out:gate"],
      turing: ["in clock:gate", "out out:control", "out gate:gate"],
      scope: ["in in:audio", "in in_b:audio"],
      spectrum: ["in in:audio"],
    });
  });
});
