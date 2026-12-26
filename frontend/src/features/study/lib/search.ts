// The search field of the Studio index: titles and summaries first, then the text of the
// pages, ignoring case and accents (typing the plain letter finds the accented one).
import type { StudyPage } from "./study-pages";

/** A page that matches, and where: the title block, or the text with a snippet around it. */
export interface SearchHit {
  page: StudyPage;
  snippet: string | null;
}

const SNIPPET = 90;

// Removing the combining marks after NFD keeps one character per NFC character, so an index
// in the folded text is an index in the NFC text too.
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The reading text of a page body, without Markdown marks or its title block. */
export function plainText(source: string): string {
  return source
    .split("\n")
    .slice(2)
    .map((line) =>
      line
        .trim()
        .replace(/^-\s+/, "")
        .replace(/^##\s+(.*)$/, "$1:"),
    )
    .join(" ")
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFC");
}

function snippet(text: string, at: number, length: number): string {
  const start = Math.max(0, at - Math.floor((SNIPPET - length) / 2));
  const end = Math.min(text.length, start + SNIPPET);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** The pages matching a query: title or summary matches first, then text matches. */
export function searchPages(pages: StudyPage[], query: string): SearchHit[] {
  const needle = fold(query.trim());
  if (needle === "") return [];
  const titled: SearchHit[] = [];
  const texted: SearchHit[] = [];
  for (const page of pages) {
    if (fold(`${page.title} ${page.summary}`).includes(needle)) {
      titled.push({ page, snippet: null });
      continue;
    }
    const text = plainText(page.source);
    const at = fold(text).indexOf(needle);
    if (at >= 0) texted.push({ page, snippet: snippet(text, at, needle.length) });
  }
  return [...titled, ...texted];
}
