import { PATCH_SCHEMA_VERSION, type Patch } from "@engine/patch";

// The starting instrument: keyboard, oscillator, ladder opened by the envelope, VCA, output.
// Parameters not listed take the catalog defaults when the patch is parsed. Positions sit on
// the 16 px grid of the canvas.
export const DEFAULT_PATCH: Patch = {
  schema_version: PATCH_SCHEMA_VERSION,
  modules: [
    { id: "keyboard", type: "keyboard", params: {} },
    { id: "osc", type: "osc", params: { shape: 0.2 } },
    { id: "env", type: "env", params: {} },
    { id: "filter", type: "ladder", params: { cutoff: 600, resonance: 0.45, cv_amount: 3 } },
    { id: "vca", type: "vca", params: {} },
    { id: "output", type: "output", params: { volume: 0.6 } },
  ],
  cables: [
    { from: { module: "keyboard", port: "pitch" }, to: { module: "osc", port: "pitch" } },
    { from: { module: "keyboard", port: "gate" }, to: { module: "env", port: "gate" } },
    { from: { module: "osc", port: "out" }, to: { module: "filter", port: "in" } },
    { from: { module: "env", port: "out" }, to: { module: "filter", port: "cutoff_cv" } },
    { from: { module: "filter", port: "out" }, to: { module: "vca", port: "in" } },
    { from: { module: "env", port: "out" }, to: { module: "vca", port: "cv" } },
    { from: { module: "vca", port: "out" }, to: { module: "output", port: "left" } },
  ],
  layout: {
    modules: {
      keyboard: { x: 0, y: 48 },
      osc: { x: 288, y: 0 },
      env: { x: 288, y: 384 },
      filter: { x: 576, y: 0 },
      vca: { x: 864, y: 0 },
      output: { x: 1152, y: 48 },
    },
    cables: {
      "keyboard.pitch>osc.pitch": 1,
      "keyboard.gate>env.gate": 4,
      "osc.out>filter.in": 3,
      "env.out>filter.cutoff_cv": 5,
      "filter.out>vca.in": 2,
      "env.out>vca.cv": 0,
      "vca.out>output.left": 1,
    },
  },
};
