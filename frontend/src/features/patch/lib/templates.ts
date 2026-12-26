// Starting patches: the demos in patches/demos at the repo root, shared with the backend, which
// lists and opens them too. The manifest gives their order, title and description; each one
// teaches an idea, and the first is the patch a new user starts from.
import type { Text } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { parsePatch, type Patch } from "@engine/patch";
import manifest from "../../../../../patches/demos/manifest.json";

/** A starting patch with what it is about. Whether it moves on its own comes from its modules. */
export interface Template {
  id: string;
  name: Text;
  description: Text;
  patch: unknown; // raw, checked by parsePatch when it is loaded
}

const files = import.meta.glob<unknown>("../../../../../patches/demos/*.json", {
  import: "default",
  eager: true,
});

function demoFile(id: string): unknown {
  const entry = Object.entries(files).find(([path]) => path.endsWith(`/${id}.json`));
  if (!entry) throw new Error(`demo "${id}" is in the manifest but has no file`);
  return entry[1];
}

/** All templates, in the order of the manifest. */
export const TEMPLATES: Template[] = manifest.demos.map((demo) => ({
  id: demo.id,
  name: demo.title,
  description: demo.description,
  patch: demoFile(demo.id),
}));

/** The template as a valid patch for this catalog; throws if the file is broken. */
export function templatePatch(template: Template, catalog: Catalog): Patch {
  const parsed = parsePatch(template.patch, catalog);
  if (!parsed.ok)
    throw new Error(`template "${template.id}" is invalid: ${parsed.errors.join("; ")}`);
  return parsed.patch;
}
