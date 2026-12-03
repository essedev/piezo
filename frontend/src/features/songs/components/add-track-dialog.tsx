// "Aggiungi traccia": a saved patch of the library becomes a new track of the song, a copy
// linked to the patch it came from, as for an agent's set_track with patch_id.
import { useState } from "react";
import { parsePatch } from "@engine/patch";
import type { Catalog } from "@engine/piezo_engine";
import type { Song } from "@engine/song";
import { errorMessage } from "../../../lib/api-client";
import { Dialog, DialogButton, DialogButtons } from "../../documents/components/dialog";
import { useLibrary } from "../../documents/hooks/use-library";
import { fetchSavedPatch } from "../../documents/lib/api";
import { addTrack } from "../lib/edit";

interface Props {
  catalog: Catalog;
  onAdd: (change: (song: Song) => Song) => void;
  onClose: () => void;
}

/** Chooses a saved patch to play on a new track. */
export function AddTrackDialog({ catalog, onAdd, onClose }: Props) {
  const library = useLibrary();
  const patches = library.query.data;
  const [loading, setLoading] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const add = async (id: string, name: string) => {
    setLoading(id);
    setFailed(null);
    try {
      const saved = await fetchSavedPatch(id);
      const parsed = parsePatch(saved.graph, catalog);
      if (!parsed.ok) throw new Error(parsed.errors.join("; "));
      onAdd((song) => addTrack(song, name, parsed.patch, id));
      onClose();
    } catch (error) {
      setFailed(`«${name}»: ${errorMessage(error)}`);
    } finally {
      setLoading(null);
    }
  };

  return (
    <Dialog title="Aggiungi traccia" onClose={onClose}>
      <p className="text-[12.5px] leading-relaxed text-ink-muted">
        La traccia suona una copia della patch: cambiare la patch salvata dopo non cambia il brano.
      </p>
      {library.query.isPending && <p className="text-[12.5px] text-ink-muted">Carico le patch…</p>}
      {library.query.isError && (
        <p role="alert" className="text-[12px] text-danger">
          Patch non caricate: {errorMessage(library.query.error)}.
        </p>
      )}
      {patches?.length === 0 && (
        <p className="text-[12.5px] text-ink-muted">
          Non hai patch salvate: salvane una dal canvas e torna qui.
        </p>
      )}
      {patches && patches.length > 0 && (
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
          {patches.map((patch) => (
            <li key={patch.id}>
              <button
                type="button"
                disabled={loading !== null}
                onClick={() => void add(patch.id, patch.name)}
                className="w-full cursor-pointer rounded-block border border-line px-3 py-2 text-left text-[13px] text-ink hover:border-line-strong hover:bg-surface disabled:cursor-default"
              >
                {patch.name}
                {loading === patch.id && <span className="ml-2 text-ink-faint">…</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p role="alert" className="text-[12px] text-danger">
          Traccia non aggiunta: {failed}.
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
