import { useEffect, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { Patch } from "@engine/patch";
import type { AudioEngine } from "../../../audio/audio-engine";
import type { PatchSession } from "../../patch/hooks/use-patch-session";

const TOAST_MS = 6000;

interface Toast {
  message: string;
  patch: Patch;
}

/**
 * Replaces the whole live patch as one undoable edit: the sound fades out and back in instead
 * of jumping, the view fits the new patch, and a notice offers the way back while that patch
 * is still the current one.
 */
export function useReplacePatch(session: PatchSession, running: AudioEngine | null) {
  const { patch, apply, undo } = session;
  const flow = useReactFlow();
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const replace = async (next: Patch, message: string) => {
    if (running) await running.fadeTo(0, 90);
    apply([{ op: "replace_patch", patch: next }]);
    if (running) setTimeout(() => void running.fadeTo(1, 160), 40);
    requestAnimationFrame(() => void flow.fitView({ duration: 300, padding: 0.12 }));
    setToast({ message, patch: next });
  };

  return {
    replace,
    toast: toast !== null && toast.patch === patch ? toast.message : null,
    undoReplace: () => {
      undo();
      setToast(null);
    },
    closeToast: () => setToast(null),
  };
}
