// The engine must give the same samples whatever the host chunk size, and sound sane.
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINE_DIR, renderScenario, scenario } from "./scenario.ts";

const reference = renderScenario(128);

test("chunk size does not change a single sample", () => {
  for (const chunk of [1, 31, 100, 512, 4096]) {
    assert.equal(renderScenario(chunk).sha256, reference.sha256, `chunk of ${chunk} frames`);
  }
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

test("mono patch is mirrored on both channels", () => {
  assert.deepEqual(reference.left, reference.right);
});

// The Python test compares the wasmtime render with this hash.
mkdirSync(`${ENGINE_DIR}build/identity`, { recursive: true });
writeFileSync(`${ENGINE_DIR}build/identity/js.sha256`, `${reference.sha256}\n`);
