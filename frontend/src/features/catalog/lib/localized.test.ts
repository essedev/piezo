import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { freeModuleId } from "../../patch/lib/operations";
import { ENGLISH_LABELS, localizedCatalog } from "./localized";

const english = localizedCatalog(catalog, "en");

// That the file names everything the engine declares, and nothing else, is in
// engine/tests/modules/study.test.ts.
it.each(catalog.modules)("names $type in full", (spec) => {
  const names = ENGLISH_LABELS[spec.type];
  const labels = [names, ...Object.values(names.params)].map((n) => n.label);
  for (const label of [
    ...labels,
    names.kind,
    ...Object.values(names.inputs),
    ...Object.values(names.outputs),
  ])
    expect(label.trim()).not.toBe("");
  // A unit that is an Italian word needs its English one; Hz, dB and the like do not.
  for (const { id, unit } of spec.params)
    if (/^[a-zà-ù]{4,}$/.test(unit ?? "")) expect(names.params[id].unit).toBeDefined();
});

describe("the catalog in English", () => {
  it("changes only what a person reads", () => {
    const silent = (value: unknown) =>
      JSON.parse(
        JSON.stringify(value, (key, v: unknown) =>
          ["label", "id_label", "kind", "unit", "options", "locale"].includes(key) ? undefined : v,
        ),
      ) as unknown;
    expect(silent(english)).toEqual(silent(catalog));
    expect(english.modules.find((m) => m.type === "osc")?.label).toBe(ENGLISH_LABELS.osc.label);
    expect(localizedCatalog(catalog, "it")).toBe(catalog);
    expect(localizedCatalog(catalog, "en")).toBe(english);
  });

  it("gives new modules the ids the backend gives them", () => {
    const patch = { schema_version: 4, modules: [], cables: [], layout: { modules: {} } };
    for (const { type } of catalog.modules)
      expect(freeModuleId(patch as never, english, type)).toBe(
        freeModuleId(patch as never, catalog, type),
      );
    expect(freeModuleId(patch as never, english, "osc")).toBe("cristallo-1");
  });
});
