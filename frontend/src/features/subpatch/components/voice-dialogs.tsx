// The library of voices in the page (docs/features/subpatch.md #Libreria delle voci): choosing
// a voice to put in the patch, bringing a copy up to date, saving a sub-patch as a voice.
import { useState } from "react";
import type { Catalog } from "@engine/piezo_engine";
import { DEFINITION_NAME_MAX, type Patch, type Position } from "@engine/patch";
import { errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import type { Operation } from "../../patch/lib/operations";
import { useSaveVoice, useVoices } from "../hooks/use-voices";
import { insideAsPatch } from "../lib/subpatch";
import { NotAVoice, insertVoiceOps, refreshVoiceOps } from "../lib/voice";
import type { LibraryVoice, VoiceTaste } from "../lib/voices-api";

/** What the user asked of the library of voices, from the canvas menu. */
export type VoiceRequest =
  | { kind: "insert"; at: Position }
  | { kind: "refresh"; definition: string }
  | { kind: "save"; definition: string };

interface Props {
  request: VoiceRequest;
  patch: Patch;
  catalog: Catalog;
  apply: (ops: Operation[]) => void;
  onClose: () => void;
}

/** The dialog that answers a request to the library of voices. */
export function VoiceDialog(props: Props) {
  const { request } = props;
  if (request.kind === "insert") return <InsertVoice {...props} at={request.at} />;
  if (request.kind === "refresh")
    return <RefreshVoice {...props} definition={request.definition} />;
  return <SaveVoice {...props} definition={request.definition} />;
}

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

function InsertVoice({ patch, catalog, apply, onClose, at }: Props & { at: Position }) {
  const voices = useVoices();
  const [failed, setFailed] = useState<string | null>(null);
  const insert = (voice: LibraryVoice) => {
    try {
      apply(insertVoiceOps(patch, catalog, voice, at));
      onClose();
    } catch (error) {
      if (!(error instanceof NotAVoice)) throw error;
      setFailed(`«${voice.name}» ${error.message}`);
    }
  };
  return (
    <Dialog title="Voci dalla libreria" onClose={onClose}>
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        Le patch salvate con almeno un&apos;Uscita entrano qui come sub-patch. Prima le voci dei
        momenti e dei brani che ti sono piaciuti.
      </p>
      {voices.isPending && <p className="text-[12.5px] text-ink-muted">Carico le voci…</p>}
      {voices.isError && (
        <p role="alert" className="text-[12px] text-danger">
          Voci non caricate: {errorMessage(voices.error)}.
        </p>
      )}
      {voices.data?.length === 0 && (
        <p className="text-[12.5px] text-ink-muted">
          Nessuna voce in libreria: salva una sub-patch come voce dal suo menu.
        </p>
      )}
      {voices.data && voices.data.length > 0 && (
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
          {voices.data.map((voice) => (
            <li key={voice.id}>
              <button
                type="button"
                onClick={() => insert(voice)}
                className="flex w-full cursor-pointer flex-col gap-0.5 rounded-block border border-line px-3 py-2 text-left hover:border-line-strong hover:bg-surface focus-visible:outline-1 focus-visible:outline-accent"
              >
                <span className="text-[13px] text-ink">{voice.name}</span>
                <span className="text-[11.5px] text-ink-muted">{tasteText(voice.taste)}</span>
                <span className="font-mono text-[10.5px] text-ink-faint">{faceText(voice)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p role="alert" className="text-[12px] text-danger">
          Voce non inserita: {failed}.
        </p>
      )}
      <DialogButtons>
        <DialogButton type="button" onClick={onClose}>
          Chiudi
        </DialogButton>
      </DialogButtons>
    </Dialog>
  );
}

function RefreshVoice({ patch, apply, onClose, definition }: Props & { definition: string }) {
  const voices = useVoices();
  const [failed, setFailed] = useState<string | null>(null);
  const held = patch.definitions?.[definition];
  const source = voices.data?.find((v) => v.id === held?.source_patch_id);
  const refresh = () => {
    if (!source) return;
    try {
      apply(refreshVoiceOps(patch, definition, source.patch));
      onClose();
    } catch (error) {
      if (!(error instanceof NotAVoice)) throw error;
      setFailed(error.message);
    }
  };
  return (
    <Dialog title="Aggiorna dalla libreria" onClose={onClose}>
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        «{held?.name ?? definition}» prende la versione salvata in libreria
        {source ? ` («${source.name}»)` : ""}: cambiano tutte le sue istanze. Si può annullare.
      </p>
      {voices.isPending && <p className="text-[12.5px] text-ink-muted">Carico la libreria…</p>}
      {voices.isError && (
        <p role="alert" className="text-[12px] text-danger">
          Libreria non caricata: {errorMessage(voices.error)}.
        </p>
      )}
      {voices.data && !source && (
        <p role="alert" className="text-[12px] text-danger">
          La voce da cui viene non è più in libreria.
        </p>
      )}
      {failed && (
        <p role="alert" className="text-[12px] text-danger">
          Non aggiornata: {failed}.
        </p>
      )}
      <DialogButtons>
        <DialogButton type="button" onClick={onClose}>
          Annulla
        </DialogButton>
        <DialogButton tone="main" type="button" disabled={!source} onClick={refresh}>
          Aggiorna
        </DialogButton>
      </DialogButtons>
    </Dialog>
  );
}

function SaveVoice({ patch, apply, onClose, definition }: Props & { definition: string }) {
  const held = patch.definitions?.[definition];
  const [name, setName] = useState(held?.name ?? "Voce");
  const save = useSaveVoice();
  const valid = name.trim().length > 0 && held !== undefined;
  const submit = () => {
    if (!held) return;
    save.mutate(
      { name: name.trim(), graph: insideAsPatch(held.patch) },
      {
        onSuccess: (saved) => {
          // The copy now comes from the voice just saved: refresh can bring it up to date.
          apply([
            {
              op: "set_definition",
              id: definition,
              definition: { ...held, source_patch_id: saved.id },
            },
          ]);
          onClose();
        },
      },
    );
  };
  return (
    <Dialog title="Salva come voce" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !save.isPending) submit();
        }}
      >
        <p className="text-[12.5px] leading-relaxed text-ink-muted">
          La sub-patch entra in libreria come patch salvata, da mettere in altre patch e nei brani.
          Questa copia resta legata alla voce.
        </p>
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          Nome
          <input
            autoFocus
            value={name}
            maxLength={DEFINITION_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            className="rounded-block border border-line-strong bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
          />
        </label>
        {save.isError && (
          <p role="alert" className="text-[12px] text-danger">
            Voce non salvata: {errorMessage(save.error)}.
          </p>
        )}
        <DialogButtons>
          <DialogButton type="button" onClick={onClose}>
            Annulla
          </DialogButton>
          <DialogButton tone="main" type="submit" disabled={!valid || save.isPending}>
            {save.isPending ? "Salvo…" : "Salva"}
          </DialogButton>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
