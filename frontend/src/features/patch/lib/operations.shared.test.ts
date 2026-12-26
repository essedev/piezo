// The shared operation cases in contracts/operations, also run by pytest on the Python twin
// (backend/app/patch/operations.py). Same files, same expectations on both sides.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { setLocale } from "@engine/locale";
import { soundErrors, type Patch } from "@engine/patch";
import { catalog } from "../../../test/catalog";
import { OperationError, applyOperations, freeModuleId, type Operation } from "./operations";

const contracts = new URL("../../../../../contracts/", import.meta.url);

interface ApplyCase {
  name: string;
  patch: string | Patch;
  ops: Operation[];
  expect: { patch: Patch; inverse: Operation[] } | { error: string };
}

interface FreeIdCase {
  name: string;
  patch: string | Patch;
  type: string;
  expect: { id: string };
}

type CaseFile =
  | { subject: "apply_operations"; cases: ApplyCase[] }
  | { subject: "free_module_id"; cases: FreeIdCase[] };

function readJson<T>(url: URL): T {
  return JSON.parse(readFileSync(url, "utf8")) as T;
}

function loadPatch(ref: string | Patch): Patch {
  return typeof ref === "string"
    ? readJson<Patch>(new URL(`patches/${ref}.json`, contracts))
    : structuredClone(ref);
}

const { english } = readJson<{ english: Record<string, string> }>(
  new URL("messages/operations.json", contracts),
);

const files = readdirSync(new URL("operations/", contracts))
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => ({
    stem: name.replace(/\.json$/, ""),
    data: readJson<CaseFile>(new URL(`operations/${name}`, contracts)),
  }));

describe("fixture patches", () => {
  const names = readdirSync(new URL("patches/", contracts)).filter((n) => n.endsWith(".json"));
  it.each(names)("%s is valid", (name) => {
    expect(soundErrors(loadPatch(name.replace(/\.json$/, "")), catalog)).toEqual([]);
  });
});

for (const { stem, data } of files) {
  describe(stem, () => {
    if (data.subject === "free_module_id") {
      for (const c of data.cases) {
        it(c.name, () => {
          expect(freeModuleId(loadPatch(c.patch), catalog, c.type)).toBe(c.expect.id);
        });
      }
      return;
    }
    for (const c of data.cases) {
      it(c.name, () => {
        const start = loadPatch(c.patch);
        const untouched = structuredClone(start);
        if ("error" in c.expect) {
          // The cases hold the Italian message; its English one is in messages/operations.json.
          for (const [locale, message] of [
            ["it", c.expect.error],
            ["en", english[c.expect.error]],
          ] as const) {
            setLocale(locale);
            let thrown: unknown;
            try {
              applyOperations(start, c.ops, catalog);
            } catch (error) {
              thrown = error;
            }
            expect(thrown).toBeInstanceOf(OperationError);
            expect((thrown as Error).message).toBe(message);
          }
          expect(start).toEqual(untouched);
          return;
        }
        const applied = applyOperations(start, c.ops, catalog);
        expect(applied.patch).toEqual(c.expect.patch);
        expect(applied.inverse).toEqual(c.expect.inverse);
        expect(start).toEqual(untouched);
        // The inverse restores the starting patch exactly, list order included.
        expect(applyOperations(applied.patch, applied.inverse, catalog).patch).toEqual(start);
      });
    }
  });
}
