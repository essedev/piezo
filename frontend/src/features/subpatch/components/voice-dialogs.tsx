// The library of voices in the page (docs/features/subpatch.md #Voice library (S5)): choosing
// a voice to put in the patch, bringing a copy up to date, saving a sub-patch as a voice.
import { useState } from "react";
import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import { DEFINITION_NAME_MAX, type Patch, type Position } from "@engine/patch";
import { errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import type { Operation } from "../../patch/lib/operations";
import { useSaveVoice, useVoices } from "../hooks/use-voices";
import { insideAsPatch } from "../lib/subpatch";
import { NotAVoice, insertVoiceOps, refreshVoiceOps } from "../lib/voice";
import type { LibraryVoice } from "../lib/voices-api";
import { VoiceList } from "./voice-list";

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

function InsertVoice({ patch, catalog, apply, onClose, at }: Props & { at: Position }) {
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
    <Dialog title={say("Voices from the library", "Voci dalla libreria")} onClose={onClose}>
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        {say(
          "They enter the patch as sub-patches: piezo's voices, ready to play, and your saved patches with at least one Outlet. The ones in the moments and songs you liked come first.",
          "Entrano nella patch come sub-patch: le voci di piezo, pronte da suonare, e le tue patch salvate con almeno un'Uscita. Prima quelle dei momenti e dei brani che ti sono piaciuti.",
        )}
      </p>
      <VoiceList onChoose={insert} />
      {failed && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Voice not added:", "Voce non inserita:")} {failed}.
        </p>
      )}
      <DialogButtons>
        <DialogButton type="button" onClick={onClose}>
          {say("Close", "Chiudi")}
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
    <Dialog title={say("Update from the library", "Aggiorna dalla libreria")} onClose={onClose}>
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        {say("“", "«")}
        {held?.name ?? definition}
        {say(
          "” takes the version saved in the library",
          "» prende la versione salvata in libreria",
        )}
        {source ? ` («${source.name}»)` : ""}
        {say(
          ": all its instances change. You can undo it.",
          ": cambiano tutte le sue istanze. Si può annullare.",
        )}
      </p>
      {voices.isPending && (
        <p className="text-[12.5px] text-ink-muted">
          {say("Loading the library…", "Carico la libreria…")}
        </p>
      )}
      {voices.isError && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Library not loaded:", "Libreria non caricata:")} {errorMessage(voices.error)}.
        </p>
      )}
      {voices.data && !source && (
        <p role="alert" className="text-[12px] text-danger">
          {say(
            "The voice it comes from is no longer in the library.",
            "La voce da cui viene non è più in libreria.",
          )}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Not updated:", "Non aggiornata:")} {failed}.
        </p>
      )}
      <DialogButtons>
        <DialogButton type="button" onClick={onClose}>
          {say("Cancel", "Annulla")}
        </DialogButton>
        <DialogButton tone="main" type="button" disabled={!source} onClick={refresh}>
          {say("Update", "Aggiorna")}
        </DialogButton>
      </DialogButtons>
    </Dialog>
  );
}

function SaveVoice({ patch, apply, onClose, definition }: Props & { definition: string }) {
  const held = patch.definitions?.[definition];
  const [name, setName] = useState(held?.name ?? say("Voice", "Voce"));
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
    <Dialog title={say("Save as a voice", "Salva come voce")} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !save.isPending) submit();
        }}
      >
        <p className="text-[12.5px] leading-relaxed text-ink-muted">
          {say(
            "The sub-patch enters the library as a saved patch, to put in other patches and in songs. This copy stays linked to the voice.",
            "La sub-patch entra in libreria come patch salvata, da mettere in altre patch e nei brani. Questa copia resta legata alla voce.",
          )}
        </p>
        <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
          {say("Name", "Nome")}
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
            {say("Voice not saved:", "Voce non salvata:")} {errorMessage(save.error)}.
          </p>
        )}
        <DialogButtons>
          <DialogButton type="button" onClick={onClose}>
            {say("Cancel", "Annulla")}
          </DialogButton>
          <DialogButton tone="main" type="submit" disabled={!valid || save.isPending}>
            {save.isPending ? say("Saving…", "Salvo…") : say("Save", "Salva")}
          </DialogButton>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
