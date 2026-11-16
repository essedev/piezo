// Starting patches: JSON files in ../templates, ordered by their numeric prefix. Each one
// teaches an idea; the first is the patch a new user starts from.
import type { Catalog } from "@engine/piezo_engine";
import { parsePatch, type Patch } from "@engine/patch";

/** A starting patch with what it is about and how it is played. */
export interface Template {
  id: string;
  name: string;
  description: string;
  plays: "self" | "keys"; // on its own, or with the keyboard
  patch: unknown; // raw, checked by parsePatch when it is loaded
}

const files = import.meta.glob<Omit<Template, "id">>("../templates/*.json", {
  import: "default",
  eager: true,
});

/** All templates, in their file order. */
export const TEMPLATES: Template[] = Object.entries(files)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, data]) => ({
    ...data,
    id: path
      .split("/")
      .pop()!
      .replace(/^\d+-|\.json$/g, ""),
  }));

/** The template as a valid patch for this catalog; throws if the file is broken. */
export function templatePatch(template: Template, catalog: Catalog): Patch {
  const parsed = parsePatch(template.patch, catalog);
  if (!parsed.ok)
    throw new Error(`template "${template.id}" is invalid: ${parsed.errors.join("; ")}`);
  return parsed.patch;
}
