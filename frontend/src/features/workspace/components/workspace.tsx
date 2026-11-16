import { useRef } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { moduleSpec } from "@engine/patch";
import type { EngineModule } from "../../../audio/engine-module";
import type { User } from "../../auth/lib/api";
import { ModulePalette } from "../../canvas/components/module-palette";
import { PatchCanvas } from "../../canvas/components/patch-canvas";
import { usePatchSession, type PatchSession } from "../../patch/hooks/use-patch-session";
import { useSavedPatches } from "../../patch/hooks/use-saved-patches";
import { ConnectedClientsMenu } from "../../oauth/components/connected-clients-menu";
import { freeModuleId } from "../../patch/lib/operations";
import { StudyPanel } from "../../study/components/study-panel";
import { useIdle } from "../hooks/use-idle";
import { useImmersive } from "../hooks/use-immersive";
import { useOverlays } from "../hooks/use-overlays";
import { usePlayback } from "../hooks/use-playback";
import { useRemoteNotices } from "../hooks/use-remote-notices";
import { useReplacePatch } from "../hooks/use-replace-patch";
import { useUndoShortcuts } from "../hooks/use-undo-shortcuts";
import { AudioControls } from "./audio-controls";
import { CanvasMenu } from "./canvas-menu";
import { Hints } from "./hints";
import { TemplatesMenu } from "./templates-menu";
import { Toolbar } from "./toolbar";
import { UndoToast } from "./undo-toast";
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
}

export function Workspace({ engine, account }: Props) {
  return (
    <ReactFlowProvider>
      <WorkspaceContent engine={engine} account={account} />
    </ReactFlowProvider>
  );
}

// The live patch comes from the server: until its first snapshot there is nothing to draw.
function WorkspaceContent({ engine, account }: Props) {
  const live = usePatchSession(engine.catalog, account.onSessionEnded);
  if (live.status === "loading") {
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-4 p-6">
        <p className="font-mono text-xs text-ink-muted">Carico la patch…</p>
        {live.notice && <p className="font-mono text-xs text-danger">{live.notice}</p>}
      </main>
    );
  }
  return <WorkspaceView engine={engine} account={account} session={live.session} />;
}

// Two layouts over the same canvas: the classic one with bars and palette, and the immersive
// one where the canvas fills the screen and the controls float, fading when you play.
function WorkspaceView({ engine, account, session }: Props & { session: PatchSession }) {
  const { catalog } = engine;
  const { patch, apply } = session;
  const { audio, start, stop, running, active, player, octave, midi } = usePlayback(engine, patch);
  const remote = useRemoteNotices(session, player, running !== null);
  const overlays = useOverlays();
  const loader = useReplacePatch(session, catalog, running);
  const library = useSavedPatches(catalog);
  const { immersive, setImmersive } = useImmersive(!overlays.anyOpen);
  const idle = useIdle(immersive);
  const flow = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useUndoShortcuts(session.undo, session.redo);

  const studied = patch.modules.find((m) => m.id === overlays.studying);
  const studiedSpec = studied && moduleSpec(catalog, studied.type);
  const study =
    studied && studiedSpec ? (
      <StudyPanel
        moduleId={studied.id}
        spec={studiedSpec}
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

  // data-audio lets the canvas styles follow whether the engine is playing.
  const canvas = (
    <div
      ref={canvasRef}
      data-audio={running ? "on" : "off"}
      className={`relative min-h-0 min-w-0 flex-1 ${immersive && idle ? "chrome-idle" : ""}`}
    >
      <PatchCanvas
        patch={patch}
        catalog={catalog}
        apply={apply}
        onPaneDoubleClick={overlays.openCatalog}
        onContextMenu={overlays.openMenu}
        onStudy={overlays.setStudying}
        playing={active.size > 0}
        onModuleClick={(id) => overlays.studying !== null && overlays.setStudying(id)}
      />
    </div>
  );
  const slots = {
    canvas,
    tools: (
      <Toolbar
        session={session}
        immersive={immersive}
        onToggleImmersive={() => setImmersive(!immersive)}
        onImport={() => fileRef.current?.click()}
        onTemplates={overlays.openTemplates}
        onClients={overlays.openClients}
        account={account}
      />
    ),
    audio: <AudioControls audio={audio} midi={midi} start={start} stop={stop} />,
    study,
    hints: <Hints octave={octave} active={active} />,
    message: account.error ?? session.error ?? loader.loadError ?? session.notice ?? library.error,
  };

  return (
    <div className="relative flex h-screen flex-col overflow-hidden">
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          void loader.importPatch(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {immersive ? (
        <ImmersiveLayout
          {...slots}
          idle={idle}
          playing={active.size > 0}
          onModuleMenu={(at) => overlays.openMenu({ kind: "pane", flow: viewCenter() }, at)}
        />
      ) : (
        <ClassicLayout {...slots} palette={<ModulePalette catalog={catalog} onAdd={addModule} />} />
      )}

      {overlays.templatesAt && (
        <TemplatesMenu
          at={overlays.templatesAt}
          catalog={catalog}
          library={library}
          onClose={overlays.closeTemplates}
          onPickTemplate={(template) => {
            overlays.closeTemplates();
            loader.loadTemplate(template);
          }}
          onPickSaved={(saved) => {
            overlays.closeTemplates();
            void loader.loadSaved(saved);
          }}
        />
      )}
      {overlays.clientsAt && (
        <ConnectedClientsMenu at={overlays.clientsAt} onClose={overlays.closeClients} />
      )}
      {loader.toast ? (
        <UndoToast message={loader.toast} onUndo={loader.undoReplace} onClose={loader.closeToast} />
      ) : (
        remote.notice && (
          <UndoToast
            message={remote.notice.text}
            onUndo={remote.notice.undoable ? remote.undo : undefined}
            onClose={remote.close}
          />
        )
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
