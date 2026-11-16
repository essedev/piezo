import { useEffect, useMemo, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { Catalog } from "@engine/piezo_engine";
import { parsePatch, type Patch } from "@engine/patch";
import type { AudioEngine } from "../../../audio/audio-engine";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import {
  keepCopy,
  savedName,
  soundSignature,
  type SavedPatch,
} from "../../patch/lib/saved-patches";
import { readPatchFile } from "../../patch/lib/storage";
import { TEMPLATES, templatePatch, type Template } from "../../patch/lib/templates";

interface Toast {
  message: string;
  patch: Patch;
}

// Loading a whole patch (template, saved copy, imported file) as one undoable edit. The user's
// own work is copied to "Le mie patch" first, the sound fades out and back in instead of
// jumping, and a notice offers the way back while that patch is still the current one.
export function useReplacePatch(
  session: PatchSession,
  catalog: Catalog,
  running: AudioEngine | null,
) {
  const { patch, apply, undo } = session;
  const flow = useReactFlow();
  const [toast, setToast] = useState<Toast | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const templateSounds = useMemo(
    () => new Set(TEMPLATES.map((t) => soundSignature(templatePatch(t, catalog)))),
    [catalog],
  );

  const replacePatch = async (next: Patch, name: string) => {
    const own = patch.modules.length > 0 && !templateSounds.has(soundSignature(patch));
    const kept = own && keepCopy(patch);
    if (running) await running.fadeTo(0, 90);
    apply([{ op: "replace_patch", patch: next }]);
    if (running) setTimeout(() => void running.fadeTo(1, 160), 40);
    requestAnimationFrame(() => void flow.fitView({ duration: 300, padding: 0.12 }));
    setToast({
      message: kept ? `Caricato ${name}. La tua patch è in Le mie patch.` : `Caricato ${name}.`,
      patch: next,
    });
  };

  // The notice lasts a few seconds.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const importPatch = async (file: File | undefined) => {
    if (!file) return;
    const result = await readPatchFile(file, catalog);
    if (result.ok) {
      setLoadError(null);
      await replacePatch(result.patch, file.name);
    } else {
      setLoadError(`Patch non importata: ${result.error}`);
    }
  };

  const loadTemplate = (template: Template) =>
    void replacePatch(templatePatch(template, catalog), template.name);

  const loadSaved = (saved: SavedPatch) => {
    const parsed = parsePatch(saved.patch, catalog);
    if (parsed.ok) void replacePatch(parsed.patch, savedName(saved));
    else setLoadError(`Copia non caricata: ${parsed.errors[0]}`);
  };

  return {
    importPatch,
    loadTemplate,
    loadSaved,
    loadError,
    toast: toast !== null && toast.patch === patch ? toast.message : null,
    undoReplace: () => {
      undo();
      setToast(null);
    },
    closeToast: () => setToast(null),
  };
}
