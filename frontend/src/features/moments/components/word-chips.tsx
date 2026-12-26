import { useState } from "react";
import { say } from "@engine/locale";
import { MAX_WORDS, addWords } from "../lib/judgment";

/** Free words as chips: a comma or Enter adds what is typed, × takes a chip away. */
export function WordChips({
  words,
  onChange,
}: {
  words: string[];
  onChange: (words: string[]) => void;
}) {
  const [typed, setTyped] = useState("");
  const commit = (text: string, done: boolean) => {
    const [next, rest] = addWords(words, text, done);
    if (next.length !== words.length) onChange(next);
    setTyped(rest);
  };
  return (
    <div className="flex flex-col gap-1 text-[12px] text-ink-muted">
      <label htmlFor="judgment-words">{say("Words", "Parole")}</label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-block border border-line-strong bg-surface px-2 py-1.5 focus-within:border-accent">
        {words.map((word) => (
          <span
            key={word}
            className="flex items-center gap-1 rounded-block bg-panel-head px-1.5 py-0.5 text-[12px] text-ink"
          >
            {word}
            <button
              type="button"
              aria-label={say(`Remove ${word}`, `Togli ${word}`)}
              onClick={() => onChange(words.filter((w) => w !== word))}
              className="cursor-pointer text-ink-faint hover:text-danger"
            >
              ×
            </button>
          </span>
        ))}
        <input
          id="judgment-words"
          value={typed}
          disabled={words.length >= MAX_WORDS}
          placeholder={
            words.length ? "" : say("wistful, night, glass…", "malinconico, notte, vetro…")
          }
          onChange={(event) => commit(event.target.value, false)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(typed, true);
            } else if (event.key === "Backspace" && typed === "" && words.length) {
              onChange(words.slice(0, -1));
            }
          }}
          onBlur={() => commit(typed, true)}
          className="min-w-24 flex-1 bg-transparent text-[13px] text-ink outline-none"
        />
      </div>
    </div>
  );
}
