// The menus of the workspace bar, from what the workspace can do right now. Pure: the
// workspace hands in its commands and states, the menu bar draws the result.
import type { TopMenu } from "./menu-model";
import { SHORTCUTS } from "./shortcuts";

/** What the menus can run, and the states their entries show. */
export interface WorkspaceCommands {
  home: () => void;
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
  fitView: () => void;
  // Null while the arrangement is not available.
  arrange: (() => void) | null;
  overview: boolean;
  toggleOverview: () => void;
  study: boolean;
  toggleStudy: () => void;
  clients: () => void;
  shortcuts: () => void;
}

/** File, Modifica, Visualizza, Connessioni and Aiuto, with their shortcuts. */
export function workspaceMenus(c: WorkspaceCommands): TopMenu[] {
  return [
    {
      label: "File",
      entries: [
        { kind: "item", label: "Nuova patch", run: c.newEmpty },
        { kind: "item", label: "Menu principale", run: c.home, shortcut: SHORTCUTS.home },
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
        { kind: "separator" },
        { kind: "item", label: "Adatta alla finestra", run: c.fitView },
        { kind: "item", label: "Disponi i moduli", run: c.arrange ?? noop, disabled: !c.arrange },
        { kind: "separator" },
        {
          kind: "check",
          label: "Minimappa e legenda",
          checked: c.overview,
          run: c.toggleOverview,
        },
        { kind: "check", label: "Studio", checked: c.study, run: c.toggleStudy },
      ],
    },
    {
      label: "Connessioni",
      entries: [{ kind: "item", label: "Client collegati…", run: c.clients }],
    },
    {
      label: "Aiuto",
      entries: [
        { kind: "item", label: "Studio del modulo", run: c.toggleStudy },
        {
          kind: "item",
          label: "Scorciatoie e comandi",
          run: c.shortcuts,
          shortcut: SHORTCUTS.controls,
        },
      ],
    },
  ];
}

function noop() {}
