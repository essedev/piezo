import { useEffect, useState } from "react";
import { say } from "@engine/locale";
import { useStoredFlag } from "../hooks/use-stored-flag";

const SHOWN_MS = 6000;

/**
 * How to get out and where the controls went, said once: the first time the immersive view
 * opens in this browser. A tiny line that fades by itself.
 */
export function ImmersiveHint() {
  const [seen, setSeen] = useStoredFlag("piezo.immersive-hint-seen", false);
  // Decided once per opening: marking it seen must not hide it at once.
  const [visible, setVisible] = useState(!seen);
  useEffect(() => {
    if (!visible) return;
    setSeen(true);
    const timer = setTimeout(() => setVisible(false), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [visible, setSeen]);
  if (!visible) return null;
  return (
    <p
      role="status"
      className="panel-in pointer-events-none absolute inset-x-0 top-3 z-20 mx-auto w-fit rounded-block bg-surface/70 px-3 py-1 text-center font-mono text-[11px] text-ink-muted backdrop-blur-sm"
    >
      <Key>Esc</Key>{" "}
      {say(
        "to leave · pointer to the top for the menu ·",
        "per uscire · puntatore in alto per il menu ·",
      )}{" "}
      <Key>?</Key> {say("for the controls", "per i comandi")}
    </p>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="text-ink">{children}</kbd>;
}
