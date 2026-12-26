import { describe, expect, it } from "vitest";
import { catalog } from "../../../test/catalog";
import { pageLinks } from "./markdown";
import { documentedTypes, moduleDoc } from "./module-docs";
import { searchPages } from "./search";
import { GUIDE_ORDER } from "./doc-files";
import { allPages, guideFileIds, guidePages, studyPage } from "./study-pages";

const FORBIDDEN = [/—/, /§/];

describe("guide pages", () => {
  it("are all listed in order.json, once, and every listed id has a file", () => {
    expect(new Set(GUIDE_ORDER).size).toBe(GUIDE_ORDER.length);
    expect([...GUIDE_ORDER].sort()).toEqual(guideFileIds().sort());
    expect(GUIDE_ORDER[0]).toBe("introduzione");
  });

  it("never share an id with a module type", () => {
    const types = new Set(documentedTypes());
    expect(GUIDE_ORDER.filter((id) => types.has(id))).toEqual([]);
  });

  it.each(guidePages().map((p) => [p.id, p] as const))(
    "%s has a title, a one-line summary and a plain body",
    (_id, page) => {
      const [first, second, third] = page.source.split("\n");
      expect(first).toMatch(/^# \S/);
      expect(second?.trim()).not.toBe("");
      expect(second).not.toMatch(/^#/);
      expect(third).toBe("");
      for (const pattern of FORBIDDEN) expect(page.source).not.toMatch(pattern);
    },
  );
});

describe("links between pages", () => {
  it.each(allPages(catalog).map((p) => [p.id, p] as const))(
    "every link on %s opens a page",
    (_id, page) => {
      for (const target of pageLinks(page.source)) {
        expect(studyPage(target), `${page.id} links to "${target}"`).toBeDefined();
      }
    },
  );

  it("reach every guide page from the introduction or the glossary", () => {
    const reached = new Set([
      ...pageLinks(studyPage("introduzione")!.source),
      ...pageLinks(studyPage("glossario")!.source),
    ]);
    expect(GUIDE_ORDER.filter((id) => id !== "introduzione" && !reached.has(id))).toEqual([]);
  });

  it("include module pages, which keep their first two lines", () => {
    expect(moduleDoc("osc")?.split("\n")[0]).toBe("# Cristallo");
    expect(studyPage("osc")?.section).toBe("module");
  });
});

describe("search", () => {
  const pages = allPages(catalog);

  it("puts title matches first and ignores case and accents", () => {
    const hits = searchPages(pages, "SEGNALI");
    expect(hits[0]?.page.id).toBe("segnali");
    expect(searchPages(pages, "velocita").some((h) => h.page.id === "keyboard")).toBe(true);
  });

  it("finds words in the text, with a snippet around them", () => {
    const hit = searchPages(pages, "monofonica").find((h) => h.page.id === "suonare");
    expect(hit?.snippet).toMatch(/monofonica/);
  });

  it("finds nothing for an empty query or an unknown word", () => {
    expect(searchPages(pages, "  ")).toEqual([]);
    expect(searchPages(pages, "zzqx")).toEqual([]);
  });
});
