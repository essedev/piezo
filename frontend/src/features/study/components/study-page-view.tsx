import { useEffect, useMemo, useRef } from "react";
import { read, say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { BEHAVIORS, familyOf } from "../../catalog/lib/characteristics";
import { FAMILY_INK } from "../lib/family-ink";
import { headingId, renderMarkdown } from "../lib/markdown";
import { GUIDE_ORDER } from "../lib/doc-files";
import { studyPage, type StudyPage } from "../lib/study-pages";

interface Props {
  page: StudyPage;
  catalog: Catalog;
  onOpen: (page: string) => void;
}

// Guide pages get an outline of their own headings; a module page is short enough to scroll.
const OUTLINE_FROM = 3;

/** One page of Studio: the module's characteristics, an outline when long, the text. */
export function StudyPageView({ page, catalog, onOpen }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rendered = useMemo(() => renderMarkdown(page.source, onOpen), [page.source, onOpen]);
  const spec = page.section === "module" ? catalog.modules.find((m) => m.type === page.id) : null;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [page.id]);

  const at = GUIDE_ORDER.indexOf(page.id);
  const previous = at > 0 ? studyPage(GUIDE_ORDER[at - 1]!) : undefined;
  const next = at >= 0 ? studyPage(GUIDE_ORDER[at + 1] ?? "") : undefined;

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
      {spec && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b border-line px-5 py-3 text-[12px] text-ink-muted">
          <dt className="text-ink-faint">{say("Family", "Famiglia")}</dt>
          <dd>
            <span className={FAMILY_INK[spec.family] ?? "text-ink"}>{familyOf(spec).label}</span>,{" "}
            {familyOf(spec).description}
          </dd>
          <dt className="text-ink-faint">{say("Behavior", "Comportamento")}</dt>
          <dd>
            <span className="text-ink">{read(BEHAVIORS[spec.behavior].label)}</span>,{" "}
            {read(BEHAVIORS[spec.behavior].description)}
          </dd>
          <dt className="text-ink-faint">{say("On other synths", "In inglese")}</dt>
          <dd>
            <span className="text-ink">{spec.jargon}</span>
            {say(", the name you find in manuals", ", il nome che trovi su manuali e altri synth")}
          </dd>
        </dl>
      )}
      {page.section === "guide" && rendered.headings.length >= OUTLINE_FROM && (
        <nav
          aria-label={say("On this page", "In questa pagina")}
          className="border-b border-line px-5 py-2.5"
        >
          <ul className="flex flex-wrap gap-x-1 gap-y-1">
            {rendered.headings.map((heading, i) => (
              <li key={heading}>
                <button
                  type="button"
                  onClick={() => {
                    const target = document.getElementById(headingId(i));
                    target?.scrollIntoView({ block: "start", behavior: "smooth" });
                  }}
                  className="cursor-pointer rounded-block px-1.5 py-0.5 font-mono text-[10.5px] text-ink-muted hover:bg-panel-head hover:text-ink focus-visible:outline-1 focus-visible:outline-accent"
                >
                  {heading}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <article className="flex max-w-[62ch] flex-col gap-3 px-5 py-4 text-[13.5px] text-ink-muted">
        {rendered.body.length > 0 ? (
          rendered.body
        ) : (
          <p>{say("This page is still empty.", "Questa pagina è ancora vuota.")}</p>
        )}
      </article>
      {(previous || next) && (
        <nav
          aria-label={say("Guide pages", "Pagine della guida")}
          className="flex justify-between gap-3 border-t border-line px-5 py-3 text-[12px]"
        >
          <NeighborLink
            page={previous}
            label={say("Page before", "Pagina prima")}
            onOpen={onOpen}
          />
          <NeighborLink page={next} label={say("Page after", "Pagina dopo")} onOpen={onOpen} end />
        </nav>
      )}
    </div>
  );
}

function NeighborLink(props: {
  page: StudyPage | undefined;
  label: string;
  onOpen: (page: string) => void;
  end?: boolean;
}) {
  const { page, label, onOpen, end } = props;
  if (!page) return <span />;
  return (
    <button
      type="button"
      onClick={() => onOpen(page.id)}
      className={`flex cursor-pointer flex-col gap-0.5 rounded-block px-2 py-1.5 hover:bg-panel-head focus-visible:outline-1 focus-visible:outline-accent ${
        end ? "items-end text-right" : "items-start text-left"
      }`}
    >
      <span className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
        {label}
      </span>
      <span className="text-ink">{page.title}</span>
    </button>
  );
}
