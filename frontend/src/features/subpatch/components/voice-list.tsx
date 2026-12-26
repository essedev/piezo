// The voices of the library to choose from: the user's own and the factory's, with a search. Used
// to put a voice in the patch and to make a song's track of one.
import { useState } from "react";
import { errorMessage } from "../../../lib/api-client";
import { useVoices } from "../hooks/use-voices";
import { searchVoices } from "../lib/voice-search";
import type { LibraryVoice, VoiceTaste } from "../lib/voices-api";

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function tasteText(taste: VoiceTaste): string {
  if (taste.judged === 0) return "Mai giudicata";
  const liked = `Piaciuta ${taste.liked === 1 ? "1 volta" : `${taste.liked} volte`} su ${taste.judged}`;
  return taste.words.length > 0 ? `${liked} · ${taste.words.join(", ")}` : liked;
}

function faceText(voice: LibraryVoice): string {
  return [
    plural(voice.inputs.length, "ingresso", "ingressi"),
    plural(voice.outputs.length, "uscita", "uscite"),
    plural(voice.knobs.length, "manopola", "manopole"),
  ].join(", ");
}

/** The voices, each a button; `busy` is the id of the one being fetched, if any. */
export function VoiceList({
  onChoose,
  busy = null,
}: {
  onChoose: (voice: LibraryVoice) => void;
  busy?: string | null;
}) {
  const voices = useVoices();
  const [query, setQuery] = useState("");
  if (voices.isPending) return <p className="text-[12.5px] text-ink-muted">Carico le voci…</p>;
  if (voices.isError)
    return (
      <p role="alert" className="text-[12px] text-danger">
        Voci non caricate: {errorMessage(voices.error)}.
      </p>
    );
  const found = searchVoices(voices.data, query);
  return (
    <div className="flex flex-col gap-2">
      <input
        type="search"
        value={query}
        aria-label="Cerca una voce"
        placeholder="Cerca: basso, acid, pad…"
        onChange={(event) => setQuery(event.target.value)}
        className="rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
      />
      {found.length === 0 && (
        <p className="text-[12.5px] text-ink-muted">Nessuna voce corrisponde.</p>
      )}
      <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
        {found.map((voice) => (
          <li key={voice.id}>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => onChoose(voice)}
              className="flex w-full cursor-pointer flex-col gap-0.5 rounded-block border border-line px-3 py-2 text-left hover:border-line-strong hover:bg-surface focus-visible:outline-1 focus-visible:outline-accent disabled:cursor-default"
            >
              <span className="text-[13px] text-ink">
                {voice.name}
                {busy === voice.id && <span className="ml-2 text-ink-faint">…</span>}
              </span>
              {voice.factory && (
                <span className="text-[11.5px] text-ink-muted">{voice.factory.description.it}</span>
              )}
              {(!voice.factory || voice.taste.judged > 0) && (
                <span className="text-[11.5px] text-ink-muted">{tasteText(voice.taste)}</span>
              )}
              {!voice.factory && (
                <span className="font-mono text-[10.5px] text-ink-faint">{faceText(voice)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
