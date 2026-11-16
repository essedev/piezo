import { useEffect } from "react";
import type { Catalog } from "@engine/piezo_engine";
import type { Position } from "@engine/patch";

interface Props {
  catalog: Catalog;
  at: Position; // screen point
  onPick: (type: string) => void;
  onClose: () => void;
}

const WIDTH = 200;

// The module catalog, opened where you double clicked: the module lands on that spot.
export function AddModulePopover({ catalog, at, onPick, onClose }: Props) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const height = 36 + catalog.modules.length * 33;
  const left = Math.min(at.x, window.innerWidth - WIDTH - 8);
  const top = Math.min(at.y, window.innerHeight - height - 8);
  return (
    <div className="fixed inset-0 z-50" onPointerDown={onClose}>
      <div
        role="menu"
        aria-label="Aggiungi modulo"
        style={{ left, top, width: WIDTH }}
        className="panel-in absolute overflow-hidden rounded-block border border-line bg-panel/95 shadow-2xl shadow-black/60 backdrop-blur"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <p className="border-b border-line px-3 py-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
          Aggiungi modulo
        </p>
        {catalog.modules.map((spec, i) => (
          <button
            key={spec.type}
            type="button"
            role="menuitem"
            autoFocus={i === 0}
            onClick={() => onPick(spec.type)}
            className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink focus-visible:bg-panel-head focus-visible:text-ink focus-visible:outline-none"
          >
            {spec.label}
            <span className="text-accent">+</span>
          </button>
        ))}
      </div>
    </div>
  );
}
