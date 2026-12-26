import { useCallback, useMemo, useRef, useState } from "react";
import { patchCatalog } from "@engine/patch";
import type { EngineModule } from "../../../audio/engine-module";
import type { User } from "../../auth/lib/api";
import { useLocalizedCatalog } from "../../catalog/lib/localized";
import { ModulePalette } from "../../canvas/components/module-palette";
import { PatchCanvas } from "../../canvas/components/patch-canvas";
import { Screensaver } from "../../screensaver/components/screensaver";
import { DisplayContext, type DisplayReader } from "../../canvas/hooks/use-display";
import type { DocumentActions } from "../../documents/hooks/use-document-actions";
import { RecordButton } from "../../moments/components/record-button";
import { LayersPanel } from "../../layers/components/layers-panel";
import { useLayers } from "../../layers/hooks/use-layers";
import { ConnectedClientsMenu } from "../../oauth/components/connected-clients-menu";
import { FeaturesDialog } from "../../preferences/components/features-dialog";
import { useFeatures } from "../../preferences/hooks/use-features";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { StudyPanel } from "../../study/components/study-panel";
import { CreateSubPatchDialog } from "../../subpatch/components/create-subpatch-dialog";
import { ScopeBar } from "../../subpatch/components/scope-bar";
import { VoiceDialog, type VoiceRequest } from "../../subpatch/components/voice-dialogs";
import { SceneBar } from "../../scenes/components/scene-bar";
import { useCanvasScope } from "../../subpatch/hooks/use-scope";
import { useAddModule } from "../hooks/use-add-module";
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
import { ExitImmersive, Isolating, WorkspaceBar } from "./workspace-bar";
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
  // Starts recording a moment (the audio too, if it is off) or stops it.
  onRecord: () => void;
  onMoments: () => void;
}

// Two layouts over the same canvas: the classic one with the menu bar and the palette, and the
// immersive one where only the devices and cables show until something is called up.
export function Workspace(props: Props) {
  const { engine, account, session, playback, actions, toast } = props;
  const catalog = useLocalizedCatalog(engine.catalog);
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
  // Off unless chosen in Visualizza: it starts by itself in the immersive view.
  const [screensaver, setScreensaver] = useStoredFlag("piezo.screensaver", false);
  const features = useFeatures();
  const [featuresOpen, setFeaturesOpen] = useState(false);
  const available = {
    layers: features.on("layers"),
    moments: features.on("moments"),
    screensaver: features.on("screensaver"),
    scenes: features.on("scenes"),
    voices: features.on("voices"),
  };
  const [layersOpen, setLayersOpen] = useStoredFlag("piezo.layers", false);
  // Layers read the patch's own modules, sub-patch instances included.
  const wholeCatalog = patchCatalog(catalog, patch);
  const listen = useLayers(patch, wholeCatalog, playback.running, available.layers);
  const revealed = useReveal(immersive, menuOpen || barFocus);
  // The canvas shows the patch, or the inside of the sub-patch the user entered.
  const view = useCanvasScope(patch, catalog, apply);
  const inside = view.scope;
  const [subPatchOf, setSubPatchOf] = useState<string[] | null>(null);
  const [voiceRequest, setVoiceRequest] = useState<VoiceRequest | null>(null);
  // Voices go in the patch, never inside a sub-patch: sub-patches do not nest.
  const voiceMenu =
    available.voices && !inside
      ? {
          onInsert: (at: { x: number; y: number }) => setVoiceRequest({ kind: "insert", at }),
          onRefresh: (definition: string) => setVoiceRequest({ kind: "refresh", definition }),
          onSave: (definition: string) => setVoiceRequest({ kind: "save", definition }),
        }
      : null;
  const { canvasRef, addModule } = useAddModule(view.patch, view.apply, view.catalog);
  const fileRef = useRef<HTMLInputElement>(null);

  const { recorder } = playback;
  const menus = useWorkspaceCommands({
    session,
    actions,
    onHome: props.onHome,
    onRecord: props.onRecord,
    recording: recorder.recording,
    onCapture: recorder.capture,
    onMoments: props.onMoments,
    onLogout: account.onLogout,
    onImport: () => fileRef.current?.click(),
    onClients: () => {
      const bar = document.querySelector('[role="menubar"]')?.getBoundingClientRect();
      overlays.openClients({ x: bar?.left ?? 16, y: (bar?.bottom ?? 40) + 8 });
    },
    immersive,
    setImmersive,
    screensaver,
    setScreensaver,
    overview,
    setOverview,
    layers: layersOpen,
    setLayers: setLayersOpen,
    available,
    onFeatures: () => setFeaturesOpen(true),
    studying: overlays.studying,
    setStudying: overlays.setStudying,
    openStudyPage: overlays.openStudyPage,
    help,
    setHelp,
  });

  const studied = view.patch.modules.find((m) => m.id === overlays.studying);
  // A sub-patch has no Studio page: its kind opens it instead.
  const studyOrEnter = (id: string) =>
    view.patch.modules.find((m) => m.id === id)?.type.startsWith("sub:")
      ? view.enter(id)
      : overlays.setStudying(id);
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

  const showOverview = !immersive || revealed.overview || help;
  // The display modules read their pictures from the running engine, none while it is off.
  const running = playback.running;
  const instance = inside?.instance ?? null;
  const readDisplay = useMemo<DisplayReader | null>(
    () => (running ? (id) => running.display(instance ? `${instance}/${id}` : id) : null),
    [running, instance],
  );
  // data-audio lets the canvas styles follow whether the engine is playing.
  const canvas = (
    <div
      ref={canvasRef}
      data-audio={playback.running ? "on" : "off"}
      className={`relative min-h-0 min-w-0 flex-1 ${showOverview ? "" : "overview-hidden"}`}
    >
      <DisplayContext value={readDisplay}>
        <PatchCanvas
          key={inside ? `${inside.instance}:${inside.definition}` : "patch"}
          patch={view.patch}
          catalog={view.catalog}
          apply={view.apply}
          onPaneDoubleClick={overlays.openCatalog}
          onContextMenu={overlays.openMenu}
          onStudy={studyOrEnter}
          onEnter={view.enter}
          playing={playback.active.size > 0}
          onModuleClick={(id) => overlays.studying !== null && overlays.setStudying(id)}
          overview={overview || (immersive && (revealed.overview || help))}
          silenced={inside ? undefined : listen.silenced}
        />
      </DisplayContext>
      {!inside && available.scenes && !immersive && (
        <SceneBar patch={patch} catalog={catalog} apply={apply} />
      )}
      {inside && (
        <ScopeBar
          name={patch.definitions?.[inside.definition]?.name ?? inside.definition}
          instance={inside.instance}
          onExit={view.exit}
        />
      )}
      {available.layers && layersOpen && !inside && (
        <LayersPanel
          listen={listen}
          patch={patch}
          catalog={wholeCatalog}
          immersive={immersive}
          onClose={() => setLayersOpen(false)}
        />
      )}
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
      record={
        available.moments && (
          <RecordButton
            recorder={recorder}
            onRecord={props.onRecord}
            playable={patch.modules.some((m) => m.type === "keyboard")}
          />
        )
      }
      extra={
        <>
          {available.layers && listen.isolating && (
            <Isolating onListenAll={listen.listenAll} onShow={() => setLayersOpen(true)} />
          )}
          {immersive && <ExitImmersive onClick={() => setImmersive(false)} />}
        </>
      }
    />
  );
  const floating = (
    <>
      {help && <HelpOverlay immersive={immersive} octave={playback.octave} onClose={closeHelp} />}
      {toast && <UndoToast toast={toast} minimal={immersive} />}
      <Screensaver
        enabled={available.screensaver && screensaver}
        immersive={immersive}
        engine={playback.running}
      />
      {featuresOpen && (
        <FeaturesDialog features={features} onClose={() => setFeaturesOpen(false)} />
      )}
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
        <ClassicLayout
          {...slots}
          palette={<ModulePalette catalog={view.addable} onAdd={addModule} />}
        />
      )}
      {overlays.clientsAt && (
        <ConnectedClientsMenu at={overlays.clientsAt} onClose={overlays.closeClients} />
      )}
      {overlays.menu && (
        <CanvasMenu
          target={overlays.menu.target}
          at={overlays.menu.at}
          patch={view.patch}
          catalog={view.catalog}
          addable={view.addable}
          apply={view.apply}
          onStudy={overlays.setStudying}
          onEnter={view.enter}
          onCreateSubPatch={inside ? null : setSubPatchOf}
          inside={inside !== null}
          onClose={overlays.closeMenu}
          listen={available.layers && !inside ? listen : null}
          voices={voiceMenu}
        />
      )}
      {voiceRequest && (
        <VoiceDialog
          request={voiceRequest}
          patch={patch}
          catalog={catalog}
          apply={apply}
          onClose={() => setVoiceRequest(null)}
        />
      )}
      {subPatchOf && (
        <CreateSubPatchDialog
          patch={patch}
          catalog={catalog}
          ids={subPatchOf}
          apply={apply}
          onClose={() => setSubPatchOf(null)}
        />
      )}
    </div>
  );
}
