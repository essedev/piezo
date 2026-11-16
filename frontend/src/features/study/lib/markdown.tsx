// A small Markdown renderer for the study pages, which we write ourselves: headings, paragraphs,
// lists, bold and inline code. Anything else stays plain text.
import type { ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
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
    return part;
  });
}

/** The page as React nodes; the first heading and the line after it are the title block. */
export function renderMarkdown(source: string): { title: string; kind: string; body: ReactNode[] } {
  const lines = source.split("\n");
  const title = lines[0]?.replace(/^#\s+/, "") ?? "";
  const kind = lines[1]?.trim() ?? "";
  const body: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];

  const flush = () => {
    if (paragraph.length > 0) {
      body.push(
        <p key={body.length} className="leading-relaxed">
          {inline(paragraph.join(" "))}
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
              <span>{inline(item)}</span>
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
          className="pt-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase"
        >
          {text.slice(3)}
        </h3>,
      );
    } else if (text.startsWith("- ")) {
      if (paragraph.length > 0) flush();
      list.push(text.slice(2));
    } else {
      if (list.length > 0) flush();
      paragraph.push(text);
    }
  }
  flush();
  return { title, kind, body };
}
