import { useEffect, useRef, useState } from "react";
import type { TopMenu } from "../lib/menu-model";
import { MenuDropdown } from "./menu-dropdown";

interface Props {
  menus: TopMenu[];
  /** Called when a menu opens or closes: the immersive view stays revealed while one is open. */
  onOpenChange?: (open: boolean) => void;
}

/**
 * The classic menu bar (WAI-ARIA menubar): Left and Right move between menus, Down, Enter or
 * Space open one, Esc closes it and gives the focus back to its title, a second Esc leaves the
 * bar. One title at a time is in the tab order. Keys pressed here never play notes.
 */
export function MenuBar({ menus, onOpenChange }: Props) {
  const [open, setOpen] = useState<number | null>(null);
  const [focused, setFocused] = useState(0);
  // Where the focus goes when a menu opens: its first or its last entry.
  const [entry, setEntry] = useState<"first" | "last">("first");
  const rootRef = useRef<HTMLDivElement>(null);
  const titles = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => onOpenChange?.(open !== null), [open, onOpenChange]);

  useEffect(() => {
    if (open === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(null);
    };
    const onBlur = () => setOpen(null);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [open]);

  const focusTitle = (index: number) => {
    const wrapped = (index + menus.length) % menus.length;
    setFocused(wrapped);
    titles.current[wrapped]?.focus();
    return wrapped;
  };
  const openMenu = (index: number, at: "first" | "last" = "first") => {
    setEntry(at);
    setOpen(focusTitle(index));
  };
  const close = (refocus: boolean) => {
    if (refocus && open !== null) focusTitle(open);
    setOpen(null);
  };

  const onTitleKey = (event: React.KeyboardEvent, index: number) => {
    const keys: Record<string, () => void> = {
      ArrowRight: () => (open === null ? focusTitle(index + 1) : openMenu(index + 1)),
      ArrowLeft: () => (open === null ? focusTitle(index - 1) : openMenu(index - 1)),
      ArrowDown: () => openMenu(index),
      ArrowUp: () => openMenu(index, "last"),
      Enter: () => openMenu(index),
      " ": () => openMenu(index),
      Home: () => focusTitle(0),
      End: () => focusTitle(menus.length - 1),
      // A second Esc gives the keyboard back to the page: notes and shortcuts work again.
      Escape: () => (open === null ? titles.current[index]?.blur() : close(true)),
    };
    const run = keys[event.key];
    if (!run) return;
    event.preventDefault();
    run();
  };

  return (
    <div
      ref={rootRef}
      role="menubar"
      aria-label="Menu"
      className="relative flex items-center"
      onKeyDown={(event) => {
        if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
      }}
    >
      {menus.map((menu, index) => (
        <div key={menu.label} className="relative">
          <button
            ref={(el) => {
              titles.current[index] = el;
            }}
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === index}
            tabIndex={focused === index ? 0 : -1}
            onClick={() => (open === index ? close(false) : openMenu(index))}
            onPointerEnter={() => open !== null && open !== index && openMenu(index)}
            onKeyDown={(event) => onTitleKey(event, index)}
            className={`cursor-pointer rounded-block px-2 py-1 text-[12.5px] focus-visible:outline-1 focus-visible:outline-accent ${
              open === index ? "bg-panel-head text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            {menu.label}
          </button>
          {open === index && (
            <MenuDropdown
              menu={menu}
              initial={entry}
              onClose={() => close(true)}
              onMove={(step) => openMenu(index + step)}
              onChosen={() => {
                setOpen(null);
                (document.activeElement as HTMLElement | null)?.blur();
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}
