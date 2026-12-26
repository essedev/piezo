// The menus of the workspace bar, from what the workspace can do right now. Pure: the
// workspace hands in its commands and states, the menu bar draws the result.
import { say } from "@engine/locale";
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
        { kind: "item", label: say("New patch", "Nuova patch"), run: c.newEmpty },
        {
          kind: "item",
          label: say("Main menu", "Menu principale"),
          run: c.home,
          shortcut: SHORTCUTS.home,
        },
        { kind: "separator" },
        ...when(c.available.moments, [
          {
            kind: "item",
            label: c.recording
              ? say("Stop recording", "Ferma la registrazione")
              : say("Record a moment", "Registra un momento"),
            run: c.record,
          },
          {
            kind: "item",
            label: say("Capture a few seconds…", "Cattura alcuni secondi…"),
            run: c.capture,
            disabled: c.recording,
          },
          { kind: "item", label: say("My moments", "I miei momenti"), run: c.moments },
        ]),
        { kind: "separator" },
        { kind: "item", label: say("Save", "Salva"), run: c.save, shortcut: SHORTCUTS.save },
        {
          kind: "item",
          label: say("Save as…", "Salva come…"),
          run: c.saveAs,
          shortcut: SHORTCUTS.saveAs,
        },
        { kind: "item", label: say("Duplicate", "Duplica"), run: c.duplicate },
        { kind: "item", label: say("Rename…", "Rinomina…"), run: c.rename },
        { kind: "separator" },
        { kind: "item", label: say("Import…", "Importa…"), run: c.importFile },
        { kind: "item", label: say("Export", "Esporta"), run: c.exportFile },
        { kind: "separator" },
        { kind: "item", label: say("Log out", "Esci dall'account"), run: c.logout },
      ],
    },
    {
      label: say("Edit", "Modifica"),
      entries: [
        {
          kind: "item",
          label: say("Undo", "Annulla"),
          run: c.undo,
          disabled: !c.canUndo,
          shortcut: SHORTCUTS.undo,
        },
        {
          kind: "item",
          label: say("Redo", "Ripeti"),
          run: c.redo,
          disabled: !c.canRedo,
          shortcut: SHORTCUTS.redo,
        },
        { kind: "separator" },
        {
          kind: "item",
          label: say("Delete selection", "Elimina selezione"),
          run: c.removeSelection,
          disabled: !c.hasSelection,
          shortcut: SHORTCUTS.remove,
        },
      ],
    },
    {
      label: say("View", "Visualizza"),
      entries: [
        {
          kind: "check",
          label: say("Immersive view", "Vista immersiva"),
          checked: c.immersive,
          run: c.toggleImmersive,
          shortcut: SHORTCUTS.immersive,
        },
        ...when(c.available.screensaver, [
          {
            kind: "check",
            label: say("Screensaver", "Salvaschermo"),
            checked: c.screensaver,
            run: c.toggleScreensaver,
          },
        ]),
        { kind: "separator" },
        { kind: "item", label: say("Fit to window", "Adatta alla finestra"), run: c.fitView },
        { kind: "item", label: say("Arrange modules", "Disponi i moduli"), run: c.arrange },
        { kind: "separator" },
        {
          kind: "check",
          label: say("Minimap and legend", "Minimappa e legenda"),
          checked: c.overview,
          run: c.toggleOverview,
        },
        ...when(c.available.layers, [
          {
            kind: "check",
            label: say("Layers", "Livelli"),
            checked: c.layers,
            run: c.toggleLayers,
          },
        ]),
        { kind: "check", label: "Studio", checked: c.study, run: c.toggleStudy },
        { kind: "separator" },
        { kind: "item", label: say("Features…", "Funzioni…"), run: c.features },
      ],
    },
    {
      label: say("Connections", "Connessioni"),
      entries: [
        { kind: "item", label: say("Connected clients…", "Client collegati…"), run: c.clients },
      ],
    },
    {
      label: say("Help", "Aiuto"),
      entries: [
        { kind: "item", label: say("Guide", "Guida"), run: c.guide },
        {
          kind: "item",
          label: say("Shortcuts and controls", "Scorciatoie e comandi"),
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
