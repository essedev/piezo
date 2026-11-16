import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import type { Position } from "@engine/patch";
import type { EngineModule } from "../../../audio/engine-module";
import { noteName } from "../../../lib/notes";
import { ModulePalette } from "../../canvas/components/module-palette";
import { PatchCanvas } from "../../canvas/components/patch-canvas";
import { StatusBar } from "../../engine/components/status-bar";
import { useActiveNotes } from "../../engine/hooks/use-active-notes";
import { useAudioEngine, type AudioState } from "../../engine/hooks/use-audio-engine";
import { isTyping, useComputerKeyboard } from "../../input/hooks/use-computer-keyboard";
import { useMidiInput, type MidiState } from "../../input/hooks/use-midi-input";
import { usePatch } from "../../patch/hooks/use-patch";
import { freeModuleId } from "../../patch/lib/operations";
import { downloadPatch, readPatchFile } from "../../patch/lib/storage";
import { keepCopy, savedName, soundSignature } from "../../patch/lib/saved-patches";
import { TEMPLATES, templatePatch } from "../../patch/lib/templates";
import { parsePatch, type Patch } from "@engine/patch";
import { useIdle } from "../hooks/use-idle";
import { useImmersive } from "../hooks/use-immersive";
import type { CanvasTarget } from "../../canvas/components/patch-canvas";
import { StudyPanel } from "../../study/components/study-panel";
import { moduleSpec } from "@engine/patch";
import { CanvasMenu } from "./canvas-menu";
import { TemplatesMenu } from "./templates-menu";
import { UndoToast } from "./undo-toast";

export function Workspace({ engine }: { engine: EngineModule }) {
  return (
    <ReactFlowProvider>
      <WorkspaceContent engine={engine} />
    </ReactFlowProvider>
  );
}

interface OpenMenu {
  target: CanvasTarget;
  at: Position;
}

// Two layouts over the same canvas: the classic one with bars and palette, and the immersive
// one where the canvas fills the screen and the controls float, fading when you play.
function WorkspaceContent({ engine }: { engine: EngineModule }) {
  const { catalog } = engine;
  const { patch, error, notice, canUndo, canRedo, apply, undo, redo } = usePatch(catalog);
  const { state: audio, start, stop } = useAudioEngine(engine, patch);
  const running = audio.status === "running" ? audio.audio : null;
  const { active, player } = useActiveNotes(running);
  const { octave } = useComputerKeyboard(player);
  const midi = useMidiInput(player);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [studying, setStudying] = useState<string | null>(null);
  const [templatesAt, setTemplatesAt] = useState<Position | null>(null);
  const [toast, setToast] = useState<{ message: string; patch: Patch } | null>(null);
  const templateSounds = useMemo(
    () => new Set(TEMPLATES.map((t) => soundSignature(templatePatch(t, catalog)))),
    [catalog],
  );

  // Replaces the whole patch as one undoable edit. The user's own work is copied to
  // "Le mie patch" first, and the sound fades out and back in instead of jumping.
  const replacePatch = async (next: Patch, name: string) => {
    const own = patch.modules.length > 0 && !templateSounds.has(soundSignature(patch));
    const kept = own && keepCopy(patch);
    if (running) await running.fadeTo(0, 90);
    apply([{ op: "replace_patch", patch: next }]);
    if (running) setTimeout(() => void running.fadeTo(1, 160), 40);
    requestAnimationFrame(() => void flow.fitView({ duration: 300, padding: 0.12 }));
    setToast({
      message: kept ? `Caricato ${name}. La tua patch è in Le mie patch.` : `Caricato ${name}.`,
      patch: next,
    });
  };

  // The notice lasts a few seconds, and only while that patch is still the current one.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  const showToast = toast !== null && toast.patch === patch;
  const { immersive, setImmersive } = useImmersive(
    menu === null && studying === null && templatesAt === null,
  );
  const idle = useIdle(immersive);
  const flow = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.code !== "KeyZ" || isTyping(event.target)) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);

  // Esc closes the study panel first; menus handle their own Esc.
  useEffect(() => {
    if (studying === null || menu !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStudying(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studying, menu]);

  const studied = patch.modules.find((m) => m.id === studying);
  const studiedSpec = studied && moduleSpec(catalog, studied.type);
  const study =
    studied && studiedSpec ? (
      <StudyPanel moduleId={studied.id} spec={studiedSpec} onClose={() => setStudying(null)} />
    ) : null;

  // From the palette: the new module lands in the middle of the view.
  const addModule = (type: string) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const point = flow.screenToFlowPosition({
      x: rect ? rect.left + rect.width / 2 : 0,
      y: rect ? rect.top + rect.height / 2 : 0,
    });
    const position = { x: Math.round(point.x - 90), y: Math.round(point.y - 60) };
    apply([{ op: "add_module", id: freeModuleId(patch, catalog, type), type, position }]);
  };

  const openCatalog = (screen: Position, at?: Position) =>
    setMenu({
      target: { kind: "pane", flow: at ?? flow.screenToFlowPosition(screen) },
      at: screen,
    });
  const closeMenu = useCallback(() => setMenu(null), []);

  const importPatch = async (file: File | undefined) => {
    if (!file) return;
    const result = await readPatchFile(file, catalog);
    if (result.ok) {
      setImportError(null);
      await replacePatch(result.patch, file.name);
    } else {
      setImportError(`Patch non importata: ${result.error}`);
    }
  };

  const tools = (
    <>
      <ToolButton onClick={undo} disabled={!canUndo} title="Annulla (Cmd+Z)">
        Annulla
      </ToolButton>
      <ToolButton onClick={redo} disabled={!canRedo} title="Ripeti (Cmd+Shift+Z)">
        Ripeti
      </ToolButton>
      <ToolButton onClick={() => downloadPatch(patch)}>Esporta</ToolButton>
      <ToolButton onClick={() => fileRef.current?.click()}>Importa</ToolButton>
      <ToolButton
        onClick={(event) => {
          const r = event.currentTarget.getBoundingClientRect();
          setTemplatesAt({ x: r.left, y: r.bottom + 6 });
        }}
      >
        Modelli
      </ToolButton>
      <ToolButton
        onClick={() => setImmersive(!immersive)}
        title={immersive ? "Torna alla vista classica (Esc o I)" : "Passa alla vista immersiva (I)"}
      >
        {immersive ? "Vista classica" : "Vista immersiva"}
      </ToolButton>
    </>
  );

  const message = error ?? importError ?? notice;
  const canvas = (
    <div
      ref={canvasRef}
      className={`relative min-h-0 min-w-0 flex-1 ${immersive && idle ? "chrome-idle" : ""}`}
    >
      <PatchCanvas
        patch={patch}
        catalog={catalog}
        apply={apply}
        onPaneDoubleClick={(screen, at) => openCatalog(screen, at)}
        onContextMenu={(target, at) => setMenu({ target, at })}
        onStudy={setStudying}
        playing={active.size > 0}
        onModuleClick={(id) => studying !== null && setStudying(id)}
      />
    </div>
  );

  return (
    <div className="relative flex h-screen flex-col overflow-hidden">
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          void importPatch(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {immersive ? (
        <>
          {canvas}
          <div
            className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 transition-opacity duration-500 ${
              idle ? "opacity-0" : "opacity-100"
            }`}
          >
            <Floating>
              <Logo />
              <div className="flex gap-0.5">{tools}</div>
              <ToolButton
                onClick={(event) => {
                  const r = event.currentTarget.getBoundingClientRect();
                  const rect = canvasRef.current?.getBoundingClientRect();
                  const middle = rect
                    ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
                    : { x: 0, y: 0 };
                  setMenu({
                    target: { kind: "pane", flow: flow.screenToFlowPosition(middle) },
                    at: { x: r.left, y: r.bottom + 6 },
                  });
                }}
              >
                + Modulo
              </ToolButton>
            </Floating>
            <Floating>
              <AudioControls audio={audio} midi={midi} start={start} stop={stop} />
            </Floating>
          </div>
          {study && (
            <div className="absolute top-16 right-3 bottom-16 flex overflow-hidden rounded-block border border-line shadow-2xl shadow-black/60">
              {study}
            </div>
          )}
          {message && (
            <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center">
              <Floating>
                <Message text={message} />
              </Floating>
            </div>
          )}
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3 transition-opacity duration-500 ${
              idle && active.size === 0 ? "opacity-0" : "opacity-100"
            }`}
          >
            <Floating>
              <Hints octave={octave} active={active} />
            </Floating>
          </div>
        </>
      ) : (
        <>
          <header className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-panel px-4 py-1.5">
            <Logo />
            <div className="flex gap-1">{tools}</div>
            <div className="ml-auto">
              <AudioControls audio={audio} midi={midi} start={start} stop={stop} />
            </div>
          </header>
          {message && (
            <div className="border-b border-line bg-surface px-4 py-1.5">
              <Message text={message} />
            </div>
          )}
          <div className="flex min-h-0 flex-1">
            <ModulePalette catalog={catalog} onAdd={addModule} />
            {canvas}
            {study}
          </div>
          <footer className="border-t border-line bg-panel px-4 py-1.5">
            <Hints octave={octave} active={active} />
          </footer>
        </>
      )}

      {templatesAt && (
        <TemplatesMenu
          at={templatesAt}
          catalog={catalog}
          onClose={() => setTemplatesAt(null)}
          onPickTemplate={(template) => {
            setTemplatesAt(null);
            void replacePatch(templatePatch(template, catalog), template.name);
          }}
          onPickSaved={(saved) => {
            setTemplatesAt(null);
            const parsed = parsePatch(saved.patch, catalog);
            if (parsed.ok) void replacePatch(parsed.patch, savedName(saved));
            else setImportError(`Copia non caricata: ${parsed.errors[0]}`);
          }}
        />
      )}
      {showToast && (
        <UndoToast
          message={toast.message}
          onUndo={() => {
            undo();
            setToast(null);
          }}
          onClose={() => setToast(null)}
        />
      )}
      {menu && (
        <CanvasMenu
          target={menu.target}
          at={menu.at}
          patch={patch}
          catalog={catalog}
          apply={apply}
          onStudy={setStudying}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}

function AudioControls({
  audio,
  midi,
  start,
  stop,
}: {
  audio: AudioState;
  midi: MidiState;
  start: () => void;
  stop: () => void;
}) {
  switch (audio.status) {
    case "idle":
      return <PrimaryButton onClick={start}>Avvia l'audio</PrimaryButton>;
    case "loading":
      return <span className="font-mono text-[11px] text-ink-muted">Avvio l'audio…</span>;
    case "error":
      return (
        <div className="flex items-center gap-3">
          <span className="max-w-md font-mono text-[11px] text-danger">{audio.message}</span>
          <PrimaryButton onClick={start}>Riprova</PrimaryButton>
        </div>
      );
    case "running":
      return (
        <div className="flex items-center gap-4">
          <StatusBar engine={audio.audio} midi={midi} />
          <button
            type="button"
            onClick={stop}
            className="flex cursor-pointer items-center gap-2 rounded-block border border-line-strong px-3 py-1 font-mono text-[11px] tracking-[0.06em] text-ink uppercase hover:border-ink-muted"
          >
            <span className="size-2 bg-ink" aria-hidden />
            Ferma l'audio
          </button>
        </div>
      );
  }
}

function Hints({ octave, active }: { octave: number; active: ReadonlySet<number> }) {
  return (
    <p className="flex flex-wrap items-center gap-x-5 font-mono text-[10.5px] text-ink-faint">
      <span>
        Suona con <Keys>A W S E D F T G Y H U J K</Keys>, ottava con <Keys>Z</Keys> <Keys>X</Keys>{" "}
        (da {noteName((octave + 1) * 12)})
      </span>
      <span>
        Tasto destro per il menu, doppio clic sul canvas per aggiungere, Canc per eliminare
      </span>
      <span className="text-accent" role="status" aria-label="Note suonate">
        {[...active]
          .sort((a, b) => a - b)
          .map(noteName)
          .join(" ")}
      </span>
    </p>
  );
}

function Floating({ children }: { children: React.ReactNode }) {
  return (
    <div className="panel-in pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1 rounded-block border border-line bg-panel/85 px-3 py-1.5 shadow-xl shadow-black/50 backdrop-blur">
      {children}
    </div>
  );
}

function Logo() {
  return (
    <h1 className="flex items-center gap-2 font-mono text-sm font-semibold tracking-[0.04em]">
      <span className="size-2 bg-accent" aria-hidden />
      piezo
    </h1>
  );
}

function Message({ text }: { text: string }) {
  return (
    <p role="status" className="font-mono text-[11px] text-danger">
      {text}
    </p>
  );
}

function ToolButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className="cursor-pointer rounded-block px-2 py-1 font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:bg-panel-head hover:text-ink disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent"
    />
  );
}

function PrimaryButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-block border border-accent px-3 py-1 font-mono text-[11px] tracking-[0.06em] text-accent uppercase hover:bg-accent hover:text-surface"
    >
      {children}
    </button>
  );
}

function Keys({ children }: { children: React.ReactNode }) {
  return <kbd className="text-ink-muted">{children}</kbd>;
}
