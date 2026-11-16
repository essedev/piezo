import type { PatchSpec } from "@engine/piezo_engine";

// The M1 instrument: keyboard, oscillator, ladder opened by the envelope, VCA, output.
export const DEFAULT_PATCH: PatchSpec = {
  modules: [
    { id: "keyboard", type: "keyboard" },
    { id: "osc", type: "osc", params: { shape: 0.2 } },
    { id: "filter", type: "ladder", params: { cutoff: 600, resonance: 0.45, cv_amount: 3 } },
    { id: "env", type: "env" },
    { id: "vca", type: "vca" },
    { id: "output", type: "output", params: { volume: 0.6 } },
  ],
  cables: [
    { from: ["keyboard", "pitch"], to: ["osc", "pitch"] },
    { from: ["keyboard", "gate"], to: ["env", "gate"] },
    { from: ["osc", "out"], to: ["filter", "in"] },
    { from: ["env", "out"], to: ["filter", "cutoff_cv"] },
    { from: ["filter", "out"], to: ["vca", "in"] },
    { from: ["env", "out"], to: ["vca", "cv"] },
    { from: ["vca", "out"], to: ["output", "left"] },
  ],
};
