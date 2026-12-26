// Keyboard shortcuts of the workspace: how they read in the menus (the platform's own symbols)
// and whether a key press is one of them. Used by the menu bar and useShortcuts.
import { say } from "@engine/locale";

/** A shortcut: a physical key (code) or a character (key), with Cmd/Ctrl and Shift. */
export interface Shortcut {
  code?: string;
  key?: string;
  mod?: boolean;
  shift?: boolean;
}

/** Whether the page runs on a Mac, where the command key replaces Ctrl. */
export const IS_MAC =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function keyName(shortcut: Shortcut): string {
  const names: Record<string, string> = {
    Delete: say("Del", "Canc"),
    Escape: "Esc",
    Backspace: "⌫",
  };
  if (shortcut.key) return names[shortcut.key] ?? shortcut.key.toUpperCase();
  const code = shortcut.code ?? "";
  return names[code] ?? code.replace(/^Key|^Digit/, "");
}

/** The shortcut as the menus show it: ⇧⌘S on a Mac, Ctrl+Shift+S elsewhere. */
export function shortcutLabel(shortcut: Shortcut): string {
  const key = keyName(shortcut);
  if (IS_MAC) return `${shortcut.shift ? "⇧" : ""}${shortcut.mod ? "⌘" : ""}${key}`;
  return [shortcut.mod && "Ctrl", shortcut.shift && "Shift", key].filter(Boolean).join("+");
}

/** Whether a key press is this shortcut; a character shortcut ignores Shift (it makes the "?"). */
export function matchesShortcut(event: KeyboardEvent, shortcut: Shortcut): boolean {
  const mod = event.metaKey || event.ctrlKey;
  if (Boolean(shortcut.mod) !== mod || event.altKey) return false;
  if (shortcut.key) return event.key.toLowerCase() === shortcut.key.toLowerCase();
  return event.code === shortcut.code && Boolean(shortcut.shift) === event.shiftKey;
}

/** The shortcuts of the workspace, by action. */
export const SHORTCUTS = {
  home: { code: "KeyO", mod: true },
  save: { code: "KeyS", mod: true },
  saveAs: { code: "KeyS", mod: true, shift: true },
  undo: { code: "KeyZ", mod: true },
  redo: { code: "KeyZ", mod: true, shift: true },
  remove: { key: "Delete" },
  immersive: { code: "KeyI" },
  controls: { key: "?" },
} satisfies Record<string, Shortcut>;
