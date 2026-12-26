import { useReactFlow, useStore } from "@xyflow/react";
import { say } from "@engine/locale";
import type { DocumentActions } from "../../documents/hooks/use-document-actions";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { downloadPatch } from "../../patch/lib/storage";
import type { TopMenu } from "../lib/menu-model";
import { SHORTCUTS } from "../lib/shortcuts";
import { workspaceMenus, type WorkspaceCommands } from "../lib/workspace-menus";
import { useShortcuts } from "./use-shortcuts";

interface Deps {
  session: PatchSession;
  actions: DocumentActions;
  onHome: () => void;
  // Starts or stops recording a moment; a capture asks how long, without notes.
  onRecord: () => void;
  recording: boolean;
  onCapture: () => void;
  onMoments: () => void;
  onLogout: () => void;
  onImport: () => void;
  onClients: () => void;
  immersive: boolean;
  setImmersive: (on: boolean) => void;
  screensaver: boolean;
  setScreensaver: (on: boolean) => void;
  overview: boolean;
  setOverview: (on: boolean) => void;
  layers: boolean;
  setLayers: (on: boolean) => void;
  available: WorkspaceCommands["available"];
  onFeatures: () => void;
  studying: string | null;
  setStudying: (id: string | null) => void;
  openStudyPage: (page: string) => void;
  help: boolean;
  setHelp: (open: boolean) => void;
}

const FIT = { duration: 300, padding: 0.12 };

const capitalized = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

/** The workspace's menus and keyboard shortcuts, wired to what each one does. */
export function useWorkspaceCommands(deps: Deps): TopMenu[] {
  const { session, actions } = deps;
  const flow = useReactFlow();
  const hasSelection = useStore(
    (s) => s.nodes.some((n) => n.selected) || s.edges.some((e) => e.selected),
  );

  // The selected module's page, else the page last read: "" opens Studio without a module.
  const toggleStudy = () => {
    if (deps.studying !== null) return deps.setStudying(null);
    deps.setStudying(flow.getNodes().find((n) => n.selected)?.id ?? "");
  };
  // Deleting through the canvas runs its onDelete, which turns the selection into operations.
  const removeSelection = () =>
    void flow.deleteElements({
      nodes: flow.getNodes().filter((n) => n.selected),
      edges: flow.getEdges().filter((e) => e.selected),
    });

  useShortcuts([
    { shortcut: SHORTCUTS.home, run: deps.onHome },
    { shortcut: SHORTCUTS.save, run: () => void actions.save() },
    { shortcut: SHORTCUTS.saveAs, run: actions.askSaveAs },
    { shortcut: SHORTCUTS.undo, run: session.undo },
    { shortcut: SHORTCUTS.redo, run: session.redo },
    { shortcut: SHORTCUTS.controls, run: () => deps.setHelp(!deps.help) },
    {
      shortcut: { key: "F10" },
      run: () => document.querySelector<HTMLElement>('[role="menubar"] [tabindex="0"]')?.focus(),
    },
  ]);

  return workspaceMenus({
    home: deps.onHome,
    record: deps.onRecord,
    recording: deps.recording,
    capture: deps.onCapture,
    moments: deps.onMoments,
    newEmpty: actions.newEmpty,
    save: () => void actions.save(),
    saveAs: actions.askSaveAs,
    duplicate: actions.duplicate,
    rename: () => actions.askRename(actions.document.id, actions.name),
    importFile: deps.onImport,
    exportFile: () => downloadPatch(session.patch, actions.name),
    logout: deps.onLogout,
    undo: session.undo,
    redo: session.redo,
    canUndo: session.canUndo,
    canRedo: session.canRedo,
    removeSelection,
    hasSelection,
    immersive: deps.immersive,
    toggleImmersive: () => deps.setImmersive(!deps.immersive),
    screensaver: deps.screensaver,
    toggleScreensaver: () => deps.setScreensaver(!deps.screensaver),
    fitView: () => void flow.fitView(FIT),
    arrange: () =>
      void session.arrange().then((refused) => {
        if (refused) return actions.report(capitalized(refused));
        actions.report(say("Modules arranged.", "Moduli disposti."));
        requestAnimationFrame(() => void flow.fitView(FIT));
      }),
    overview: deps.overview,
    toggleOverview: () => deps.setOverview(!deps.overview),
    layers: deps.layers,
    toggleLayers: () => deps.setLayers(!deps.layers),
    study: deps.studying !== null,
    toggleStudy,
    guide: () => deps.openStudyPage("introduzione"),
    clients: deps.onClients,
    shortcuts: () => deps.setHelp(true),
    available: deps.available,
    features: deps.onFeatures,
  });
}
