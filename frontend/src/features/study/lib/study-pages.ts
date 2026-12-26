// Every page of Studio: the guide (general pages in engine/modules/docs/it/guide, in the order of
// its order.json) and one page per module type. The MCP server reads the same files.
import type { Catalog } from "@engine/piezo_engine";
import { FAMILIES, type Family } from "../../catalog/lib/characteristics";
import { documentedTypes, moduleDoc } from "./module-docs";

const guideFiles = import.meta.glob<string>("@module-docs/it/guide/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});
const orderFiles = import.meta.glob<string[]>("@module-docs/it/guide/order.json", {
  import: "default",
  eager: true,
});

const guideSources = new Map(
  Object.entries(guideFiles).map(([path, text]) => [
    path.split("/").pop()!.replace(/\.md$/, ""),
    text,
  ]),
);

/** The guide page ids in reading order, as order.json lists them. */
export const GUIDE_ORDER: readonly string[] = Object.values(orderFiles)[0] ?? [];

/** A page of Studio: its id (a guide slug or a module type), title, one-line summary, source. */
export interface StudyPage {
  id: string;
  section: "guide" | "module";
  title: string;
  summary: string;
  source: string;
}

function page(id: string, section: StudyPage["section"], source: string): StudyPage {
  const [first = "", second = ""] = source.split("\n");
  return { id, section, title: first.replace(/^#\s+/, ""), summary: second.trim(), source };
}

/** The guide pages, in reading order; a file missing from order.json is left out. */
export function guidePages(): StudyPage[] {
  return GUIDE_ORDER.flatMap((id) => {
    const source = guideSources.get(id);
    return source === undefined ? [] : [page(id, "guide", source)];
  });
}

/** The guide page ids that have a file, listed in order.json or not. */
export function guideFileIds(): string[] {
  return [...guideSources.keys()];
}

/** A page by id: a guide page first, then a module type. */
export function studyPage(id: string): StudyPage | undefined {
  const guide = guideSources.get(id);
  if (guide !== undefined) return page(id, "guide", guide);
  const doc = moduleDoc(id);
  return doc === undefined ? undefined : page(id, "module", doc);
}

/** Every page, guide first, then the modules in catalog order. */
export function allPages(catalog: Catalog): StudyPage[] {
  const modules = catalog.modules.flatMap((spec) => {
    const doc = moduleDoc(spec.type);
    return doc === undefined ? [] : [page(spec.type, "module", doc)];
  });
  return [...guidePages(), ...modules];
}

/** The module pages grouped by family, in palette order, for the index. */
export function modulesByFamily(
  catalog: Catalog,
): { family: Family; label: string; pages: StudyPage[] }[] {
  const documented = new Set(documentedTypes());
  return FAMILIES.map((family) => ({
    family: family.id,
    label: family.label,
    pages: catalog.modules
      .filter((spec) => spec.family === family.id && documented.has(spec.type))
      .map((spec) => page(spec.type, "module", moduleDoc(spec.type)!)),
  })).filter((group) => group.pages.length > 0);
}

/** The first page a new reader sees. */
export const FIRST_PAGE = "introduzione";
