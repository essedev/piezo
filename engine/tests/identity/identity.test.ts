// The engine must give the same samples whatever the host chunk size, and sound sane.
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PatchSound } from "../../bindings/js/patch.ts";
import { framesOf } from "../../bindings/js/piezo_engine.ts";
import {
  ENGINE_DIR,
  momentCase,
  momentEngine,
  renderMomentCase,
  renderScenario,
  scenario,
} from "./scenario.ts";

const reference = renderScenario(128);

test("chunk size does not change a single sample", () => {
  for (const chunk of [1, 31, 100, 512, 4096]) {
    assert.equal(renderScenario(chunk).sha256, reference.sha256, `chunk of ${chunk} frames`);
  }
});

test("a patch sounds the same however it was built", () => {
  const { modules, cables } = scenario.patch;
  // Built in another order, with a module and cables that are later removed and a module
  // that changes type: slots differ from a fresh load, the sound must not.
  const detour: PatchSound = {
    modules: [
      { id: "zz-extra", type: "osc", params: {} },
      ...[...modules].reverse().map((m) => (m.id === "vca" ? { ...m, type: "env" } : m)),
    ],
    cables: [
      { from: { module: "zz-extra", port: "out" }, to: { module: "filter", port: "in" } },
      ...cables.filter((c) => c.to.module !== "vca" && c.from.module !== "vca"),
    ],
  };
  const partial: PatchSound = {
    modules: modules.filter((m) => m.id !== "filter"),
    cables: cables.filter((c) => c.from.module !== "filter" && c.to.module !== "filter"),
  };
  assert.equal(renderScenario(128, [detour, partial]).sha256, reference.sha256);
});

test("output is finite, within full scale and not silent", () => {
  let peak = 0;
  let energy = 0;
  for (const channel of [reference.left, reference.right]) {
    for (const s of channel) {
      assert.ok(Number.isFinite(s), "non-finite sample");
      peak = Math.max(peak, Math.abs(s));
      energy += s * s;
    }
  }
  const rms = Math.sqrt(energy / (2 * scenario.frames));
  assert.ok(peak <= 1, `peak ${peak} above full scale`);
  assert.ok(rms > 0.01, `rms ${rms} is too low: the patch is not sounding`);
});

test("a polyphonic keyboard runs a copy of each module per voice, the output sums them", () => {
  const { engine } = reference;
  assert.equal(engine.channelsOf("poly"), 4, "the keyboard went from three voices to four");
  for (const id of ["pad", "padenv", "padvca", "scatter"]) assert.equal(engine.channelsOf(id), 4);
  for (const id of ["osc", "filter", "vca", "wobble", "out"])
    assert.equal(engine.channelsOf(id), 1);
});

test("a cable into a parameter is heard, and so is a new amount", () => {
  const { modules, cables } = scenario.patch;
  const still: PatchSound = { modules, cables: cables.filter((c) => c.from.module !== "wobble") };
  assert.notEqual(renderScenario(128, [], still).sha256, reference.sha256);
  const deeper: PatchSound = {
    modules,
    cables: cables.map((c) => (c.amount === 0.4 ? { ...c, amount: 0.8 } : c)),
  };
  const fresh = renderScenario(128, [], deeper).sha256;
  assert.notEqual(fresh, reference.sha256);
  // Only the amount changes on the way: the engine updates it in place, as from a fresh load.
  assert.equal(renderScenario(128, [scenario.patch], deeper).sha256, fresh);
});

test("mono patch is mirrored on both channels", () => {
  assert.deepEqual(reference.left, reference.right);
});

const moment = renderMomentCase();

test("a moment renders its whole duration, and its notes sound", () => {
  assert.equal(moment.left.length, framesOf(momentCase.duration_s, momentCase.sample_rate));
  let energy = 0;
  for (const s of moment.left) energy += s * s;
  assert.ok(Math.sqrt(energy / moment.left.length) > 0.01, "the moment is silent");
});

test("a moment renders the same every time", () => {
  assert.equal(renderMomentCase().sha256, moment.sha256);
});

test("an engine that rendered before renders a moment as a fresh one", () => {
  // Each render re-creates the engine inside the same memory, and its output buffers move: by
  // the twentieth render they had moved under views the binding still held.
  const engine = momentEngine();
  for (let i = 0; i < 30; i++) {
    assert.equal(renderMomentCase(engine).sha256, moment.sha256, `render ${i + 1}`);
  }
});

// The Python test compares the wasmtime renders with these hashes.
mkdirSync(`${ENGINE_DIR}build/identity`, { recursive: true });
writeFileSync(`${ENGINE_DIR}build/identity/js.sha256`, `${reference.sha256}\n`);
writeFileSync(`${ENGINE_DIR}build/identity/moment-js.sha256`, `${moment.sha256}\n`);

test("a mixer sums the voices it receives: what follows it runs once", () => {
  const engine = momentEngine();
  engine.loadPatch({
    modules: [
      { id: "poly", type: "keyboard", params: { voices: 4 } },
      { id: "voice", type: "osc", params: {} },
      { id: "drone", type: "osc", params: {} },
      { id: "mix", type: "mixer", params: {} },
      { id: "space", type: "reverb", params: {} },
      { id: "out", type: "output", params: {} },
    ],
    cables: [
      { from: { module: "poly", port: "pitch" }, to: { module: "voice", port: "pitch" } },
      { from: { module: "voice", port: "out" }, to: { module: "mix", port: "in1" } },
      { from: { module: "drone", port: "out" }, to: { module: "mix", port: "in2" } },
      { from: { module: "mix", port: "left" }, to: { module: "space", port: "in" } },
      { from: { module: "space", port: "left" }, to: { module: "out", port: "left" } },
    ],
  });
  engine.render(128);
  assert.equal(engine.channelsOf("voice"), 4);
  for (const id of ["mix", "space", "out"]) assert.equal(engine.channelsOf(id), 1, id);
});
