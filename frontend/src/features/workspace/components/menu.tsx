import { useEffect } from "react";
import type { Position } from "@engine/patch";

interface Props {
  at: Position; // screen point
  width?: number;
  title: string;
  label: string; // accessible name
  onClose: () => void;
  children: React.ReactNode;
}

// A floating menu opened at a point (right click, double click): closes on Esc, on a click
// elsewhere and when the window loses focus. Kept inside the viewport.
export function Menu({ at, width = 210, title, label, onClose, children }: Props) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50"
      onPointerDown={onClose}
      onContextMenu={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        role="menu"
        aria-label={label}
        ref={(el) => {
          if (!el) return;
          // Flip into the viewport once the real height is known.
          const height = el.offsetHeight;
          el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - width - 8))}px`;
          el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - height - 8))}px`;
        }}
        style={{ left: at.x, top: at.y, width }}
        className="panel-in absolute overflow-hidden rounded-block border border-line bg-panel/95 shadow-2xl shadow-black/60 backdrop-blur"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <p className="border-b border-line px-3 py-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
          {title}
        </p>
        {children}
      </div>
    </div>
  );
}

export function MenuItem({
  onSelect,
  danger,
  hint,
  autoFocus,
  children,
}: {
  onSelect: () => void;
  danger?: boolean;
  hint?: string;
  autoFocus?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      autoFocus={autoFocus}
      onClick={onSelect}
      className={`flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left font-mono text-[11px] tracking-[0.06em] uppercase hover:bg-panel-head focus-visible:bg-panel-head focus-visible:outline-none ${
        danger ? "text-danger" : "text-ink-muted hover:text-ink focus-visible:text-ink"
      }`}
    >
      {children}
      {hint && <span className="text-[10px] text-ink-faint">{hint}</span>}
    </button>
  );
}
