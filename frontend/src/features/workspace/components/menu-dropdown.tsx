import { useEffect, useRef } from "react";
import { isActionable, nextActionable, type MenuEntry, type TopMenu } from "../lib/menu-model";
import { shortcutLabel } from "../lib/shortcuts";

interface Props {
  menu: TopMenu;
  initial: "first" | "last";
  onClose: () => void;
  // Left or Right: the neighbouring menu of the bar.
  onMove: (step: 1 | -1) => void;
  onChosen: () => void;
}

/** One open menu of the bar: Up and Down cycle through its entries, Home and End jump. */
export function MenuDropdown({ menu, initial, onClose, onMove, onChosen }: Props) {
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const { entries } = menu;

  // The focus goes in once, when the menu opens: later changes of its entries leave it alone.
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current) return;
    focused.current = true;
    const start = initial === "first" ? -1 : entries.length;
    items.current[nextActionable(entries, start, initial === "first" ? 1 : -1)]?.focus();
  }, [entries, initial]);

  const focusFrom = (index: number, step: 1 | -1) =>
    items.current[nextActionable(entries, index, step)]?.focus();

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => focusFrom(index, 1),
      ArrowUp: () => focusFrom(index, -1),
      Home: () => focusFrom(-1, 1),
      End: () => focusFrom(entries.length, -1),
      ArrowRight: () => onMove(1),
      ArrowLeft: () => onMove(-1),
      Escape: onClose,
      Tab: onClose,
    };
    const run = keys[event.key];
    if (!run) return;
    if (event.key !== "Tab") event.preventDefault();
    event.stopPropagation();
    run();
  };

  const choose = (entry: MenuEntry) => {
    if (!isActionable(entry)) return;
    onChosen();
    entry.run();
  };

  return (
    <div
      role="menu"
      aria-label={menu.label}
      className="panel-in absolute top-full left-0 z-50 mt-1 min-w-60 overflow-hidden rounded-block border border-line bg-panel/95 py-1 shadow-2xl shadow-black/60 backdrop-blur"
    >
      {entries.map((entry, index) => {
        if (entry.kind === "separator") {
          return (
            <div key={`sep-${index}`} role="separator" className="my-1 border-t border-line" />
          );
        }
        const tone = entry.disabled
          ? "text-ink-faint cursor-default"
          : entry.kind === "item" && entry.danger
            ? "text-danger cursor-pointer"
            : "text-ink-muted hover:text-ink focus-visible:text-ink cursor-pointer";
        return (
          <button
            key={entry.label}
            ref={(el) => {
              items.current[index] = el;
            }}
            type="button"
            role={entry.kind === "check" ? "menuitemcheckbox" : "menuitem"}
            aria-checked={entry.kind === "check" ? entry.checked : undefined}
            aria-disabled={entry.disabled || undefined}
            tabIndex={-1}
            onClick={() => choose(entry)}
            onKeyDown={(event) => onKeyDown(event, index)}
            onPointerEnter={(event) => !entry.disabled && event.currentTarget.focus()}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12.5px] focus-visible:bg-panel-head focus-visible:outline-none ${
              entry.disabled ? "" : "hover:bg-panel-head"
            } ${tone}`}
          >
            <span aria-hidden className="w-3 text-accent">
              {entry.kind === "check" && entry.checked ? "✓" : ""}
            </span>
            <span className="flex-1">{entry.label}</span>
            {entry.shortcut && (
              <kbd className="font-mono text-[10.5px] text-ink-faint">
                {shortcutLabel(entry.shortcut)}
              </kbd>
            )}
          </button>
        );
      })}
    </div>
  );
}
