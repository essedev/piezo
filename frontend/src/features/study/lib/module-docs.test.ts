import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { moduleDoc } from "./module-docs";

// Labels like "Nota 1" … "Nota 8" are documented once, by their common stem.
const stem = (label: string) => label.replace(/\s+\d+$/, "");

describe("study pages", () => {
  it.each(catalog.modules.map((m) => [m.type, m] as const))(
    "%s has a page that names every control and jack",
    (_type, spec) => {
      const doc = moduleDoc(spec.type);
      expect(doc, `engine/modules/docs/it/${spec.type}.md is missing`).toBeDefined();
      expect(doc!.split("\n")[0]).toBe(`# ${spec.label}`);
      expect(doc!.split("\n")[1]).toBe(spec.kind);
      for (const item of [...spec.params, ...spec.inputs, ...spec.outputs]) {
        expect(doc, `"${item.label}" is not explained`).toContain(`**${stem(item.label)}`);
      }
    },
  );
});
