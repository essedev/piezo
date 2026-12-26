import { useCallback, useRef, useState } from "react";
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { usePanelWidth } from "../hooks/use-panel-width";
import { rememberedPage, useStudyHistory } from "../hooks/use-study-history";
import { FIRST_PAGE, studyPage } from "../lib/study-pages";
import { StudyIndex } from "./study-index";
import { StudyPageView } from "./study-page-view";

/** What the workspace asks Studio to show: a page (null: the last one read) and from where. */
export interface StudyRequest {
  page: string | null;
  // The module instance the request came from, shown next to the kind on its page.
  module: string | null;
  // A new number for every request, so asking again for the same page still lands on it.
  seq: number;
}

interface Props {
  catalog: Catalog;
  request: StudyRequest;
  onClose: () => void;
}

const known = (page: string | null): page is string => page !== null && !!studyPage(page);

const ICON_BUTTON =
  "flex size-8 cursor-pointer items-center justify-center rounded-block font-mono text-sm text-ink-muted hover:bg-panel-head hover:text-ink disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent focus-visible:outline-1 focus-visible:outline-accent";

// Studio, in a side panel that stays out of the way: the guide and a page per module, with an
// index, back and forward, and a width the reader sets. Esc closes it (useOverlays).
export function StudyPanel({ catalog, request, onClose }: Props) {
  const nav = useStudyHistory(() => {
    if (known(request.page)) return request.page;
    const remembered = rememberedPage();
    return known(remembered) ? remembered : FIRST_PAGE;
  });
  const [indexOpen, setIndexOpen] = useState(false);
  const { width, handle } = usePanelWidth();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [seen, setSeen] = useState(request.seq);
  const { go } = nav;

  // A module asked again (its kind, the context menu, a click while open): go to its page.
  // Adjusted while rendering, as React suggests for state that follows a prop.
  if (request.seq !== seen) {
    setSeen(request.seq);
    if (known(request.page)) {
      go(request.page);
      setIndexOpen(false);
    }
  }

  // Moving from inside the panel (a link, the index) keeps the keyboard where the reading is.
  const open = useCallback(
    (page: string) => {
      if (!known(page)) return;
      go(page);
      setIndexOpen(false);
      requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
    },
    [go],
  );

  const page = studyPage(nav.current) ?? studyPage(FIRST_PAGE)!;
  const isModule = page.section === "module";
  const instance = isModule && request.page === page.id ? request.module : null;

  return (
    <aside
      aria-label={
        isModule
          ? say(`How it works: ${page.title}`, `Come funziona: ${page.title}`)
          : `Studio: ${page.title}`
      }
      style={{ width }}
      className="panel-in relative flex h-full max-w-full shrink-0 flex-col border-l border-line bg-panel"
    >
      <div
        {...handle}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none focus-visible:bg-accent/40 focus-visible:outline-none hover:bg-line-strong/60"
      />
      <header className="border-b border-line px-3 pt-2 pb-3">
        <div className="flex items-center gap-1">
          <span className="mr-auto pl-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
            Studio
          </span>
          <button
            type="button"
            onClick={() => setIndexOpen((o) => !o)}
            aria-expanded={indexOpen}
            className={`h-8 cursor-pointer rounded-block px-2.5 font-mono text-[11px] tracking-[0.06em] uppercase hover:bg-panel-head hover:text-ink focus-visible:outline-1 focus-visible:outline-accent ${
              indexOpen ? "bg-panel-head text-ink" : "text-ink-muted"
            }`}
          >
            {say("Index", "Indice")}
          </button>
          <button
            type="button"
            onClick={nav.back}
            disabled={!nav.canBack}
            aria-label={say("Previous page", "Pagina precedente")}
            title={say("Previous page", "Pagina precedente")}
            className={ICON_BUTTON}
          >
            ←
          </button>
          <button
            type="button"
            onClick={nav.forward}
            disabled={!nav.canForward}
            aria-label={say("Next page", "Pagina successiva")}
            title={say("Next page", "Pagina successiva")}
            className={ICON_BUTTON}
          >
            →
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={say("Close", "Chiudi")}
            title={say("Close (Esc)", "Chiudi (Esc)")}
            className={ICON_BUTTON}
          >
            ×
          </button>
        </div>
        <div className="px-2 pt-2">
          <h2
            ref={titleRef}
            tabIndex={-1}
            className="font-mono text-sm font-semibold tracking-[0.1em] text-ink uppercase focus:outline-none"
          >
            {page.title}
          </h2>
          <p className="mt-0.5 text-[12px] text-ink-muted">
            {page.summary}
            {instance && <span className="font-mono text-[11px]"> · {instance}</span>}
          </p>
        </div>
      </header>
      {indexOpen ? (
        <StudyIndex catalog={catalog} current={page.id} onOpen={open} />
      ) : (
        <StudyPageView page={page} catalog={catalog} onOpen={open} />
      )}
    </aside>
  );
}
