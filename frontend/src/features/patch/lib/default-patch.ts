import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";
import { TEMPLATES, templatePatch } from "./templates";

/** The patch a new user starts from: the first template. */
export function defaultPatch(catalog: Catalog): Patch {
  return templatePatch(TEMPLATES[0], catalog);
}
