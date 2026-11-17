// The shape of the menu bar: top menus with their entries, built from what the workspace can
// do (workspace-menus.ts) and drawn by components/menu-bar.tsx.
import type { Shortcut } from "./shortcuts";

/** One entry of a menu: an action, an on/off setting, or a separator. */
export type MenuEntry =
  | {
      kind: "item";
      label: string;
      run: () => void;
      shortcut?: Shortcut;
      disabled?: boolean;
      danger?: boolean;
    }
  | {
      kind: "check";
      label: string;
      checked: boolean;
      run: () => void;
      shortcut?: Shortcut;
      disabled?: boolean;
    }
  | { kind: "separator" };

/** A menu of the bar: its title and its entries. */
export interface TopMenu {
  label: string;
  entries: MenuEntry[];
}

/** Whether an entry can be focused and chosen. */
export function isActionable(entry: MenuEntry): entry is Exclude<MenuEntry, { kind: "separator" }> {
  return entry.kind !== "separator" && !entry.disabled;
}

/** The next actionable entry from index in the given direction, wrapping; -1 if none. */
export function nextActionable(entries: MenuEntry[], index: number, step: 1 | -1): number {
  const count = entries.length;
  for (let i = 1; i <= count; i++) {
    const candidate = (((index + step * i) % count) + count) % count;
    if (isActionable(entries[candidate])) return candidate;
  }
  return -1;
}
