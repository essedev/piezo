// The Studio pages as files, by language: engine/modules/docs/en and engine/modules/docs/it,
// each with the module pages and a guide folder, the same names in both (checked by
// engine/tests/modules/study.test.ts). The MCP server reads the same files.
import { getLocale, type Locale } from "@engine/locale";

type Section = "guide" | "module";

const texts = import.meta.glob<string>(
  ["@module-docs/{en,it}/*.md", "@module-docs/{en,it}/guide/*.md"],
  { query: "?raw", import: "default", eager: true },
);
const orders = import.meta.glob<string[]>("@module-docs/en/guide/order.json", {
  import: "default",
  eager: true,
});

const FILE = /\/docs\/(en|it)\/(guide\/)?([^/]+)\.md$/;

const files = new Map<string, string>();
for (const [path, text] of Object.entries(texts)) {
  const match = FILE.exec(path);
  if (match) files.set(key(match[1] as Locale, match[2] ? "guide" : "module", match[3]), text);
}

function key(locale: Locale, section: Section, id: string): string {
  return `${locale}/${section}/${id}`;
}

/** A page's Markdown in the current language. */
export function docFile(section: Section, id: string): string | undefined {
  return files.get(key(getLocale(), section, id));
}

/** The ids of the pages of a section, the same in every language. */
export function docIds(section: Section): string[] {
  const prefix = key("en", section, "");
  return [...files.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
}

/** The guide page ids in reading order, as order.json lists them: the same in every language. */
export const GUIDE_ORDER: readonly string[] = Object.values(orders)[0] ?? [];
