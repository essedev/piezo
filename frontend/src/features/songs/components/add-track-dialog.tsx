// "Aggiungi traccia": a voice between a keyboard and a speaker, or a saved patch of the library,
// becomes a new track of the song, as for an agent's set_tracks with voice or patch_id.
import { useState } from "react";
import { say } from "@engine/locale";
import { parsePatch } from "@engine/patch";
import type { Catalog } from "@engine/piezo_engine";
import type { Song } from "@engine/song";
import { errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import { useLibrary } from "../../documents/hooks/use-library";
import { fetchSavedPatch } from "../../documents/lib/api";
import { VoiceList } from "../../subpatch/components/voice-list";
import { useVoices } from "../../subpatch/hooks/use-voices";
import { fetchInstrument, type LibraryVoice } from "../../subpatch/lib/voices-api";
import { addTrack } from "../lib/edit";

interface Props {
  catalog: Catalog;
  onAdd: (change: (song: Song) => Song) => void;
  onClose: () => void;
}

/** Chooses a voice or a saved patch to play on a new track. */
export function AddTrackDialog({ catalog, onAdd, onClose }: Props) {
  const library = useLibrary();
  const voices = useVoices();
  // A saved voice is in the list above, playable; on its own it has no speaker.
  const voiceIds = new Set(voices.data?.map((v) => v.id));
  const patches = library.query.data?.filter((patch) => !voiceIds.has(patch.id));
  const [loading, setLoading] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const add = async (id: string, name: string, graph: () => Promise<unknown>, source = true) => {
    setLoading(id);
    setFailed(null);
    try {
      const parsed = parsePatch(await graph(), catalog);
      if (!parsed.ok) throw new Error(parsed.errors.join("; "));
      onAdd((song) => addTrack(song, name, parsed.patch, source ? id : null));
      onClose();
    } catch (error) {
      setFailed(`«${name}»: ${errorMessage(error)}`);
    } finally {
      setLoading(null);
    }
  };
  // A factory voice is no saved patch: its definition says where the track comes from.
  const addVoice = (voice: LibraryVoice) =>
    add(voice.id, voice.name, async () => (await fetchInstrument(voice.id)).patch, !voice.factory);

  return (
    <Dialog title={say("Add track", "Aggiungi traccia")} onClose={onClose}>
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        {say(
          "The track plays a copy of the voice or the patch: changing the original later does not change the song.",
          "La traccia suona una copia della voce o della patch: cambiare l'originale dopo non cambia il brano.",
        )}
      </p>
      <VoiceList onChoose={(voice) => void addVoice(voice)} busy={loading} />
      {library.query.isError && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Patches not loaded:", "Patch non caricate:")} {errorMessage(library.query.error)}.
        </p>
      )}
      {patches && patches.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-[12px] text-ink-muted">{say("Your patches", "Le tue patch")}</h3>
          <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
            {patches.map((patch) => (
              <li key={patch.id}>
                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={() =>
                    void add(
                      patch.id,
                      patch.name,
                      async () => (await fetchSavedPatch(patch.id)).graph,
                    )
                  }
                  className="w-full cursor-pointer rounded-block border border-line px-3 py-2 text-left text-[13px] text-ink hover:border-line-strong hover:bg-surface disabled:cursor-default"
                >
                  {patch.name}
                  {loading === patch.id && <span className="ml-2 text-ink-faint">…</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {failed && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Track not added:", "Traccia non aggiunta:")} {failed}.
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
