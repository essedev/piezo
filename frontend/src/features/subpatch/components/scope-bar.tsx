import { useEffect } from "react";
import { say } from "@engine/locale";

interface Props {
  name: string;
  instance: string;
  onExit: () => void;
}

/** Where the canvas is when it shows a sub-patch, and the way back out (also Esc). */
export function ScopeBar({ name, instance, onExit }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement | null)?.closest("input, textarea, [role=menu]");
      if (event.key === "Escape" && !typing) onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);
  return (
    <nav
      aria-label={say("Path", "Percorso")}
      className="absolute top-3 left-3 z-10 flex items-center gap-2 rounded-block border border-line bg-panel px-3 py-1.5 text-[12px] text-ink-muted"
    >
      <button
        type="button"
        onClick={onExit}
        className="cursor-pointer text-ink-muted underline-offset-2 hover:text-ink hover:underline"
      >
        Patch
      </button>
      <span aria-hidden>/</span>
      <span className="text-ink">{name}</span>
      <span className="font-mono text-[11px] text-ink-faint">{instance}</span>
      <button
        type="button"
        onClick={onExit}
        className="ml-2 cursor-pointer rounded-block border border-line-strong px-2 py-0.5 font-mono text-[10.5px] tracking-[0.06em] text-ink-muted uppercase hover:text-ink"
      >
        {say("Leave the sub-patch", "Esci dalla sub-patch")}
      </button>
    </nav>
  );
}
