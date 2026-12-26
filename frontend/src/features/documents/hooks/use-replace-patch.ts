import { useEffect, useRef, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { AudioEngine } from "../../../audio/audio-engine";
import type { PatchSession } from "../../patch/hooks/use-patch-session";

const TOAST_MS = 6000;
const FIT = { duration: 300, padding: 0.12 };

interface Toast {
  message: string;
  // The version the replacement produced: undo is offered while it is the newest.
  version: number;
}

/**
 * Replacing the whole live patch (open, new, import) as the user lives it: the sound fades out
 * and back in instead of jumping, the view fits the new patch once its change arrives, and a
 * notice offers the way back while that change is still the newest.
 */
export function useReplacePatch(session: PatchSession, running: AudioEngine | null) {
  const flow = useReactFlow();
  const [toast, setToast] = useState<Toast | null>(null);
  const fitted = useRef(0);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // The change may land before or after the server's answer: fit once it is here.
  const arrived = toast !== null && session.version >= toast.version;
  useEffect(() => {
    if (!toast || !arrived || fitted.current === toast.version) return;
    fitted.current = toast.version;
    requestAnimationFrame(() => void flow.fitView(FIT));
  }, [toast, arrived, flow]);

  /** Runs a replacement that resolves to the version it produced; throws what it throws. */
  const replace = async (message: string, run: () => Promise<number>) => {
    if (running) await running.fadeTo(0, 90);
    try {
      setToast({ message, version: await run() });
    } finally {
      if (running) setTimeout(() => void running.restoreLive(160), 40);
    }
  };

  return {
    replace,
    toast: toast !== null && session.version <= toast.version ? toast.message : null,
    undoReplace: () => {
      session.undo();
      setToast(null);
    },
    closeToast: () => setToast(null),
  };
}
