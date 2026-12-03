// The shared unrolling cases in contracts/unroll, also run by pytest on the Python twin
// (backend/app/patch/unroll.py). Same files, same expectations on both sides.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { patchErrors, type Cable, type Patch, type PatchModule } from "@engine/patch";
import { unrollPatch, unrolledParams } from "@engine/unroll";
import { catalog } from "../../../test/catalog";

const contracts = new URL("../../../../../contracts/unroll/", import.meta.url);

interface UnrollCase {
  name: string;
  patch: Patch;
  expect: {
    modules: PatchModule[];
    cables: Cable[];
    errors: string[];
    cables_of: Record<string, string[]>;
  };
}

interface ParamsCase {
  name: string;
  patch: Patch;
  change: { module: string; param: string; value: number };
  expect: { module: string; param: string; value: number }[];
}

function read<T>(name: string): { cases: T[] } {
  return JSON.parse(readFileSync(new URL(name, contracts), "utf8")) as { cases: T[] };
}

describe("unroll_patch", () => {
  for (const c of read<UnrollCase>("unroll.json").cases) {
    it(c.name, () => {
      expect(patchErrors(c.patch, catalog)).toEqual([]);
      const unrolled = unrollPatch(c.patch, catalog);
      expect(unrolled.sound).toEqual({ modules: c.expect.modules, cables: c.expect.cables });
      expect(unrolled.errors).toEqual(c.expect.errors);
      expect(Object.fromEntries(unrolled.cablesOf)).toEqual(c.expect.cables_of);
    });
  }
});

describe("unrolled_params", () => {
  for (const c of read<ParamsCase>("params.json").cases) {
    it(c.name, () => {
      const { module, param, value } = c.change;
      expect(unrolledParams(c.patch, catalog, module, param, value)).toEqual(c.expect);
    });
  }
});
