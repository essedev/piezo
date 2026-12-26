import type { Locale } from "@engine/locale";
import { LANGUAGES, useLocale } from "../../../lib/locale";

/** The languages of the page side by side, each in its own words; the current one is marked. */
export function LanguageChoice({ onChoose }: { onChoose: (locale: Locale) => void }) {
  const current = useLocale();
  return (
    <div role="group" aria-label="Language / Lingua" className="flex gap-1">
      {LANGUAGES.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          lang={id}
          aria-pressed={id === current}
          onClick={() => onChoose(id)}
          className={`cursor-pointer rounded-block border px-2.5 py-1 font-mono text-[11px] focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            id === current
              ? "border-accent text-accent"
              : "border-line text-ink-muted hover:border-line-strong hover:text-ink"
          }`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
