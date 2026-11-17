// A small Markdown renderer for the Studio pages, which we write ourselves: headings, paragraphs,
// lists, bold, inline code and links to other pages ([I segnali](segnali)). Anything else stays
// plain text.
import type { ReactNode } from "react";

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/;
const TOKENS = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

/** The page ids a source links to, in order of appearance. */
export function pageLinks(source: string): string[] {
  return [...source.matchAll(new RegExp(LINK.source, "g"))].map((match) => match[2]!);
}

/** The DOM id of the n-th heading of the open page, for the in-page outline. */
export const headingId = (index: number) => `study-heading-${index}`;

type OnLink = (page: string) => void;

function inline(text: string, onLink: OnLink): ReactNode[] {
  return text.split(TOKENS).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-medium text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={i} className="font-mono text-[0.92em] text-accent">
          {part.slice(1, -1)}
        </code>
      );
    }
    const link = part.match(LINK);
    if (link && link.index === 0 && link[0] === part) {
      const [, label, target] = link;
      return (
        <button
          key={i}
          type="button"
          onClick={() => onLink(target!)}
          className="cursor-pointer text-ink underline decoration-line-strong decoration-1 underline-offset-[3px] hover:decoration-accent focus-visible:outline-1 focus-visible:outline-accent"
        >
          {label}
        </button>
      );
    }
    return part;
  });
}

/** A rendered page: the title block (first heading and the line after it), body and headings. */
export interface RenderedPage {
  title: string;
  summary: string;
  body: ReactNode[];
  headings: string[];
}

/** The page as React nodes; links call onLink with the page id they point to. */
export function renderMarkdown(source: string, onLink: OnLink = () => {}): RenderedPage {
  const lines = source.split("\n");
  const title = lines[0]?.replace(/^#\s+/, "") ?? "";
  const summary = lines[1]?.trim() ?? "";
  const body: ReactNode[] = [];
  const headings: string[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];

  const flush = () => {
    if (paragraph.length > 0) {
      body.push(
        <p key={body.length} className="leading-relaxed">
          {inline(paragraph.join(" "), onLink)}
        </p>,
      );
      paragraph = [];
    }
    if (list.length > 0) {
      body.push(
        <ul key={body.length} className="flex flex-col gap-1.5">
          {list.map((item, i) => (
            <li key={i} className="flex gap-2 leading-relaxed">
              <span className="text-ink-faint" aria-hidden>
                ·
              </span>
              <span>{inline(item, onLink)}</span>
            </li>
          ))}
        </ul>,
      );
      list = [];
    }
  };

  for (const line of lines.slice(2)) {
    const text = line.trim();
    if (text === "") flush();
    else if (text.startsWith("## ")) {
      flush();
      body.push(
        <h3
          key={body.length}
          id={headingId(headings.length)}
          className="scroll-mt-3 pt-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase"
        >
          {text.slice(3)}
        </h3>,
      );
      headings.push(text.slice(3));
    } else if (text.startsWith("- ")) {
      if (paragraph.length > 0) flush();
      list.push(text.slice(2));
    } else {
      if (list.length > 0) flush();
      paragraph.push(text);
    }
  }
  flush();
  return { title, summary, body, headings };
}
