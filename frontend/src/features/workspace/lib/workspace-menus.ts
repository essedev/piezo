// The menus of the workspace bar, from what the workspace can do right now. Pure: the
// workspace hands in its commands and states, the menu bar draws the result.
import type { MenuEntry, TopMenu } from "./menu-model";
import { SHORTCUTS } from "./shortcuts";

/** What the menus can run, and the states their entries show. */
export interface WorkspaceCommands {
  home: () => void;
  record: () => void;
  recording: boolean;
  capture: () => void;
  moments: () => void;
  newEmpty: () => void;
  save: () => void;
  saveAs: () => void;
  duplicate: () => void;
  rename: () => void;
  importFile: () => void;
  exportFile: () => void;
  logout: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  removeSelection: () => void;
  hasSelection: boolean;
  immersive: boolean;
  toggleImmersive: () => void;
  screensaver: boolean;
  toggleScreensaver: () => void;
  fitView: () => void;
  arrange: () => void;
  overview: boolean;
  toggleOverview: () => void;
  layers: boolean;
  toggleLayers: () => void;
  study: boolean;
  toggleStudy: () => void;
  guide: () => void;
  clients: () => void;
  shortcuts: () => void;
  // The optional features the user keeps on: an entry of one turned off is left out.
  available: { layers: boolean; moments: boolean; screensaver: boolean };
  features: () => void;
}

/** File, Modifica, Visualizza, Connessioni and Aiuto, with their shortcuts. */
export function workspaceMenus(c: WorkspaceCommands): TopMenu[] {
  const menus: TopMenu[] = [
    {
      label: "File",
      entries: [
        { kind: "item", label: "Nuova patch", run: c.newEmpty },
        { kind: "item", label: "Menu principale", run: c.home, shortcut: SHORTCUTS.home },
        { kind: "separator" },
        ...when(c.available.moments, [
          {
            kind: "item",
            label: c.recording ? "Ferma la registrazione" : "Registra un momento",
            run: c.record,
          },
          { kind: "item", label: "Cattura alcuni secondi…", run: c.capture, disabled: c.recording },
          { kind: "item", label: "I miei momenti", run: c.moments },
        ]),
        { kind: "separator" },
        { kind: "item", label: "Salva", run: c.save, shortcut: SHORTCUTS.save },
        { kind: "item", label: "Salva come…", run: c.saveAs, shortcut: SHORTCUTS.saveAs },
        { kind: "item", label: "Duplica", run: c.duplicate },
        { kind: "item", label: "Rinomina…", run: c.rename },
        { kind: "separator" },
        { kind: "item", label: "Importa…", run: c.importFile },
        { kind: "item", label: "Esporta", run: c.exportFile },
        { kind: "separator" },
        { kind: "item", label: "Esci dall'account", run: c.logout },
      ],
    },
    {
      label: "Modifica",
      entries: [
        {
          kind: "item",
          label: "Annulla",
          run: c.undo,
          disabled: !c.canUndo,
          shortcut: SHORTCUTS.undo,
        },
        {
          kind: "item",
          label: "Ripeti",
          run: c.redo,
          disabled: !c.canRedo,
          shortcut: SHORTCUTS.redo,
        },
        { kind: "separator" },
        {
          kind: "item",
          label: "Elimina selezione",
          run: c.removeSelection,
          disabled: !c.hasSelection,
          shortcut: SHORTCUTS.remove,
        },
      ],
    },
    {
      label: "Visualizza",
      entries: [
        {
          kind: "check",
          label: "Vista immersiva",
          checked: c.immersive,
          run: c.toggleImmersive,
          shortcut: SHORTCUTS.immersive,
        },
        ...when(c.available.screensaver, [
          {
            kind: "check",
            label: "Salvaschermo",
            checked: c.screensaver,
            run: c.toggleScreensaver,
          },
        ]),
        { kind: "separator" },
        { kind: "item", label: "Adatta alla finestra", run: c.fitView },
        { kind: "item", label: "Disponi i moduli", run: c.arrange },
        { kind: "separator" },
        {
          kind: "check",
          label: "Minimappa e legenda",
          checked: c.overview,
          run: c.toggleOverview,
        },
        ...when(c.available.layers, [
          { kind: "check", label: "Livelli", checked: c.layers, run: c.toggleLayers },
        ]),
        { kind: "check", label: "Studio", checked: c.study, run: c.toggleStudy },
        { kind: "separator" },
        { kind: "item", label: "Funzioni…", run: c.features },
      ],
    },
    {
      label: "Connessioni",
      entries: [{ kind: "item", label: "Client collegati…", run: c.clients }],
    },
    {
      label: "Aiuto",
      entries: [
        { kind: "item", label: "Guida", run: c.guide },
        {
          kind: "item",
          label: "Scorciatoie e comandi",
          run: c.shortcuts,
          shortcut: SHORTCUTS.controls,
        },
      ],
    },
  ];
  return menus.map((menu) => ({ ...menu, entries: tidy(menu.entries) }));
}

function when(on: boolean, entries: MenuEntry[]): MenuEntry[] {
  return on ? entries : [];
}

// Separators only between groups: none doubled, none at either end, once entries are left out.
function tidy(entries: MenuEntry[]): MenuEntry[] {
  const kept: MenuEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === "separator" && (kept.length === 0 || kept.at(-1)?.kind === "separator")) {
      continue;
    }
    kept.push(entry);
  }
  if (kept.at(-1)?.kind === "separator") kept.pop();
  return kept;
}
