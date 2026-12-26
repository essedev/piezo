import { useMemo, useRef, useState } from "react";
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { FAMILY_INK } from "../lib/family-ink";
import { searchPages } from "../lib/search";
import { allPages, guidePages, modulesByFamily, type StudyPage } from "../lib/study-pages";

interface Props {
  catalog: Catalog;
  current: string;
  onOpen: (page: string) => void;
}

const HEADING = "px-4 pt-3 pb-1 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase";

// The contents of Studio: the guide in reading order, the modules by family, and a search over
// titles and text. Enter opens the first result, the down arrow moves into the list.
export function StudyIndex({ catalog, current, onOpen }: Props) {
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pages = useMemo(() => allPages(catalog), [catalog]);
  const hits = useMemo(() => searchPages(pages, query), [pages, query]);
  const searching = query.trim() !== "";

  const entry = (page: StudyPage, detail: string) => (
    <li key={page.id}>
      <button
        type="button"
        onClick={() => onOpen(page.id)}
        aria-current={page.id === current ? "page" : undefined}
        className={`flex w-full cursor-pointer flex-col gap-0.5 px-4 py-1.5 text-left hover:bg-panel-head focus-visible:bg-panel-head focus-visible:outline-none ${
          page.id === current ? "bg-panel-head" : ""
        }`}
      >
        <span className="text-[13px] text-ink">{page.title}</span>
        <span className="text-[11.5px] leading-snug text-ink-muted">{detail}</span>
      </button>
    </li>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line px-4 py-2.5">
        <input
          ref={inputRef}
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query !== "") {
              event.stopPropagation();
              setQuery("");
            } else if (event.key === "Enter" && hits[0]) {
              onOpen(hits[0].page.id);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              listRef.current?.querySelector<HTMLElement>("button")?.focus();
            }
          }}
          aria-label={say("Search Studio", "Cerca in Studio")}
          placeholder={say("Search for a page or a word", "Cerca una pagina o una parola")}
          className="h-8 w-full rounded-block border border-line bg-surface px-2.5 text-[13px] text-ink placeholder:text-ink-faint focus:border-line-strong focus:outline-none"
        />
      </div>
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto pb-4"
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const buttons = [...(listRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
          const at = buttons.indexOf(document.activeElement as HTMLElement);
          const next = buttons[at + (event.key === "ArrowDown" ? 1 : -1)];
          if (next) next.focus();
          else if (event.key === "ArrowUp") inputRef.current?.focus();
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {searching ? (
          <section aria-label={say("Results", "Risultati")}>
            {hits.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-ink-muted">
                {say("No pages found.", "Nessuna pagina trovata.")}
              </p>
            ) : (
              <ul className="pt-2">
                {hits.map((hit) => entry(hit.page, hit.snippet ?? hit.page.summary))}
              </ul>
            )}
          </section>
        ) : (
          <>
            <section aria-label={say("Guide", "Guida")}>
              <h3 className={HEADING}>{say("Guide", "Guida")}</h3>
              <ul>{guidePages().map((page) => entry(page, page.summary))}</ul>
            </section>
            <section aria-label={say("Modules", "Moduli")}>
              <h3 className={`${HEADING} mt-2`}>{say("Modules", "Moduli")}</h3>
              {modulesByFamily(catalog).map((group) => (
                <div key={group.family} className="pt-1">
                  <h4
                    className={`px-4 pt-1.5 font-mono text-[10px] tracking-[0.08em] ${FAMILY_INK[group.family]}`}
                  >
                    {group.label}
                  </h4>
                  <ul>{group.pages.map((page) => entry(page, page.summary))}</ul>
                </div>
              ))}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
