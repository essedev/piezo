// The shared migration cases in contracts/migrations, also run by pytest on migrate_patch in
// the backend. Same files, same expectations on both sides.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { migratePatch, parsePatch } from "@engine/patch";
import { catalog } from "../../../test/catalog";

interface MigrationCase {
  name: string;
  input: unknown;
  expect: unknown;
}

const file = JSON.parse(
  readFileSync(new URL("../../../../../contracts/migrations/patch.json", import.meta.url), "utf8"),
) as { subject: "migrate_patch"; cases: MigrationCase[] };

describe("migrate_patch", () => {
  for (const c of file.cases) {
    it(c.name, () => {
      const input = structuredClone(c.input);
      expect(migratePatch(input)).toEqual(c.expect);
      // The input is plain data the caller may still hold: never changed in place.
      expect(input).toEqual(c.input);
    });
  }

  it("parsePatch reads a v1 patch as the migrated v2 patch", () => {
    const [first] = file.cases;
    const parsed = parsePatch(first.input, catalog);
    expect(parsed).toEqual({ ok: true, patch: first.expect });
  });
});
