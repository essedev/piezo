import { say } from "@engine/locale";

/** A short notice: what just happened, why (an MCP client's note), and the way back. */
export interface Toast {
  message: string;
  // The reason an MCP client gave for its change.
  note?: string | null;
  error?: boolean;
  // Left out when the change can no longer be undone from here.
  onUndo?: () => void;
  onClose: () => void;
}

interface Props {
  toast: Toast;
  // The immersive view: one quiet line instead of a panel.
  minimal?: boolean;
}

// A notice after a change (a replaced patch, a save, an MCP client's edit), with the way back.
export function UndoToast({ toast, minimal = false }: Props) {
  const { message, note, error, onUndo, onClose } = toast;
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 z-40 flex justify-center px-4 ${
        minimal ? "bottom-4" : "bottom-14"
      }`}
    >
      <div
        role="status"
        className={
          minimal
            ? "panel-in pointer-events-auto flex max-w-[min(40rem,100%)] items-baseline gap-3 rounded-block bg-surface/70 px-3 py-1 backdrop-blur-sm"
            : "panel-in pointer-events-auto flex max-w-[min(40rem,100%)] items-center gap-4 rounded-block border border-line bg-panel/95 py-2 pr-2 pl-4 shadow-2xl shadow-black/60 backdrop-blur"
        }
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span
            className={`${minimal ? "text-[12px]" : "text-[13px]"} ${error ? "text-danger" : "text-ink-muted"}`}
          >
            {message}
          </span>
          {note && (
            <span className={`${minimal ? "text-[11px]" : "text-[12px]"} text-ink-faint`}>
              {say("Why:", "Perché:")} <span className="text-ink-muted">{note}</span>
            </span>
          )}
        </span>
        {onUndo && (
          <button
            type="button"
            onClick={onUndo}
            className="shrink-0 cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-accent uppercase hover:bg-panel-head"
          >
            {say("Undo", "Annulla")}
          </button>
        )}
        {!minimal && (
          <button
            type="button"
            onClick={onClose}
            aria-label={say("Close", "Chiudi")}
            className="shrink-0 cursor-pointer rounded-block px-1.5 py-0.5 font-mono text-sm text-ink-muted hover:bg-panel-head hover:text-ink"
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}
