interface Props {
  message: string;
  onUndo: () => void;
  onClose: () => void;
}

// A short notice after a change that replaced the patch, with the way back.
export function UndoToast({ message, onUndo, onClose }: Props) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-14 z-40 flex justify-center px-4">
      <div
        role="status"
        className="panel-in pointer-events-auto flex items-center gap-4 rounded-block border border-line bg-panel/95 py-2 pr-2 pl-4 shadow-2xl shadow-black/60 backdrop-blur"
      >
        <span className="text-[13px] text-ink-muted">{message}</span>
        <button
          type="button"
          onClick={onUndo}
          className="cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-accent uppercase hover:bg-panel-head"
        >
          Annulla
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi"
          className="cursor-pointer rounded-block px-1.5 py-0.5 font-mono text-sm text-ink-muted hover:bg-panel-head hover:text-ink"
        >
          ×
        </button>
      </div>
    </div>
  );
}
