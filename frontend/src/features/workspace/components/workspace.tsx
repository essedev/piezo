import { useCallback, useRef, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { EngineModule } from "../../../audio/engine-module";
import type { User } from "../../auth/lib/api";
import { ModulePalette } from "../../canvas/components/module-palette";
import { PatchCanvas } from "../../canvas/components/patch-canvas";
import type { DocumentActions } from "../../documents/hooks/use-document-actions";
import { ConnectedClientsMenu } from "../../oauth/components/connected-clients-menu";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { freeModuleId } from "../../patch/lib/operations";
import { StudyPanel } from "../../study/components/study-panel";
import { useImmersive } from "../hooks/use-immersive";
import { useOverlays } from "../hooks/use-overlays";
import type { usePlayback } from "../hooks/use-playback";
import { useReveal } from "../hooks/use-reveal";
import { useStoredFlag } from "../hooks/use-stored-flag";
import { useWorkspaceCommands } from "../hooks/use-workspace-commands";
import { CanvasMenu } from "./canvas-menu";
import { HelpOverlay } from "./help-overlay";
import { PlayHint } from "./play-hint";
import { UndoToast, type Toast } from "./undo-toast";
import { WorkspaceBar } from "./workspace-bar";
import { ClassicLayout, ImmersiveLayout } from "./workspace-layouts";

/** The logged-in user, a failed logout to report, the way out and what to do when it ends. */
export interface Account {
  user: User;
  error: string | null;
  onLogout: () => void;
  // The server closed the live session because the login is no longer valid.
  onSessionEnded: () => void;
}

interface Props {
  engine: EngineModule;
  account: Account;
  session: PatchSession;
  playback: ReturnType<typeof usePlayback>;
  actions: DocumentActions;
  audio: React.ReactNode;
  message: string | null;
  toast: Toast | null;
  onHome: () => void;
}

// Two layouts over the same canvas: the classic one with the menu bar and the palette, and the
// immersive one where only the devices and cables show until something is called up.
export function Workspace(props: Props) {
  const { engine, account, session, playback, actions, toast } = props;
  const { catalog } = engine;
  const { patch, apply } = session;
  const overlays = useOverlays();
  const [menuOpen, setMenuOpen] = useState(false);
  const [barFocus, setBarFocus] = useState(false);
  const [help, setHelp] = useState(false);
  const closeHelp = useCallback(() => setHelp(false), []);
  const { immersive, setImmersive } = useImmersive(
    !overlays.anyOpen && !menuOpen && !help && actions.dialog === null,
  );
  const [overview, setOverview] = useStoredFlag("piezo.overview", true);
  const revealed = useReveal(immersive, menuOpen || barFocus);
  const flow = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const menus = useWorkspaceCommands({
    session,
    actions,
    onHome: props.onHome,
    onLogout: account.onLogout,
    onImport: () => fileRef.current?.click(),
    onClients: () => {
      const bar = document.querySelector('[role="menubar"]')?.getBoundingClientRect();
      overlays.openClients({ x: bar?.left ?? 16, y: (bar?.bottom ?? 40) + 8 });
    },
    immersive,
    setImmersive,
    overview,
    setOverview,
    studying: overlays.studying,
    setStudying: overlays.setStudying,
    openStudyPage: overlays.openStudyPage,
    help,
    setHelp,
  });

  const studied = patch.modules.find((m) => m.id === overlays.studying);
  const study =
    overlays.studying !== null ? (
      <StudyPanel
        catalog={catalog}
        request={{
          page: overlays.studyPage ?? studied?.type ?? null,
          module: studied?.id ?? null,
          seq: overlays.studySeq,
        }}
        onClose={() => overlays.setStudying(null)}
      />
    ) : null;

  // The canvas point in the middle of the view, where a module added without a pointer lands.
  const viewCenter = () => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return flow.screenToFlowPosition({
      x: rect ? rect.left + rect.width / 2 : 0,
      y: rect ? rect.top + rect.height / 2 : 0,
    });
  };
  const addModule = (type: string) => {
    const point = viewCenter();
    const position = { x: Math.round(point.x - 90), y: Math.round(point.y - 60) };
    apply([{ op: "add_module", id: freeModuleId(patch, catalog, type), type, position }]);
  };

  const showOverview = !immersive || revealed.overview || help;
  // data-audio lets the canvas styles follow whether the engine is playing.
  const canvas = (
    <div
      ref={canvasRef}
      data-audio={playback.running ? "on" : "off"}
      className={`relative min-h-0 min-w-0 flex-1 ${showOverview ? "" : "overview-hidden"}`}
    >
      <PatchCanvas
        patch={patch}
        catalog={catalog}
        apply={apply}
        onPaneDoubleClick={overlays.openCatalog}
        onContextMenu={overlays.openMenu}
        onStudy={overlays.setStudying}
        playing={playback.active.size > 0}
        onModuleClick={(id) => overlays.studying !== null && overlays.setStudying(id)}
        overview={overview || (immersive && (revealed.overview || help))}
      />
      {!immersive && (
        <PlayHint
          relevant={playback.running !== null && patch.modules.some((m) => m.type === "keyboard")}
          octave={playback.octave}
        />
      )}
    </div>
  );
  const bar = (
    <WorkspaceBar
      menus={menus}
      name={actions.name}
      dirty={actions.document.dirty}
      audio={props.audio}
      active={playback.active}
      onHome={props.onHome}
      onMenuOpenChange={setMenuOpen}
      extra={
        immersive && (
          <button
            type="button"
            onClick={() => setImmersive(false)}
            className="cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink"
          >
            Esci dalla vista immersiva <kbd className="ml-1 text-ink-faint">Esc</kbd>
          </button>
        )
      }
    />
  );
  const floating = (
    <>
      {help && <HelpOverlay immersive={immersive} octave={playback.octave} onClose={closeHelp} />}
      {toast && <UndoToast toast={toast} minimal={immersive} />}
    </>
  );
  const slots = { canvas, bar, study, message: props.message, overlays: floating };

  return (
    <div className="relative flex h-screen flex-col overflow-hidden">
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          void actions.importFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {immersive ? (
        <ImmersiveLayout {...slots} showBar={revealed.bar || help} onBarFocus={setBarFocus} />
      ) : (
        <ClassicLayout {...slots} palette={<ModulePalette catalog={catalog} onAdd={addModule} />} />
      )}
      {overlays.clientsAt && (
        <ConnectedClientsMenu at={overlays.clientsAt} onClose={overlays.closeClients} />
      )}
      {overlays.menu && (
        <CanvasMenu
          target={overlays.menu.target}
          at={overlays.menu.at}
          patch={patch}
          catalog={catalog}
          apply={apply}
          onStudy={overlays.setStudying}
          onClose={overlays.closeMenu}
        />
      )}
    </div>
  );
}
