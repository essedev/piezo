import { useEffect, useRef, useState } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import type { EngineModule } from "../../audio/engine-module";
import { ModulePalette } from "../canvas/components/module-palette";
import { PatchCanvas } from "../canvas/components/patch-canvas";
import { StatusBar } from "../engine/components/status-bar";
import { useActiveNotes } from "../engine/hooks/use-active-notes";
import { useAudioEngine } from "../engine/hooks/use-audio-engine";
import { useComputerKeyboard, isTyping } from "../input/hooks/use-computer-keyboard";
import { useMidiInput } from "../input/hooks/use-midi-input";
import { usePatch } from "../patch/hooks/use-patch";
import { freeModuleId } from "../patch/lib/operations";
import { defaultPatch, downloadPatch, readPatchFile } from "../patch/lib/storage";
import { noteName } from "../../lib/notes";

export function Workspace({ engine }: { engine: EngineModule }) {
  return (
    <ReactFlowProvider>
      <WorkspaceContent engine={engine} />
    </ReactFlowProvider>
  );
}

function WorkspaceContent({ engine }: { engine: EngineModule }) {
  const { catalog } = engine;
  const { patch, error, notice, canUndo, canRedo, apply, undo, redo } = usePatch(catalog);
  const { state: audio, start } = useAudioEngine(engine, patch);
  const running = audio.status === "running" ? audio.audio : null;
  const { active, player } = useActiveNotes(running);
  const { octave } = useComputerKeyboard(player);
  const midi = useMidiInput(player);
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

  const addModule = (type: string) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const center = flow.screenToFlowPosition({
      x: rect ? rect.left + rect.width / 2 : 0,
      y: rect ? rect.top + rect.height / 2 : 0,
    });
    const position = { x: Math.round(center.x - 120), y: Math.round(center.y - 100) };
    apply([{ op: "add_module", id: freeModuleId(patch, type), type, position }]);
  };

  const importPatch = async (file: File | undefined) => {
    if (!file) return;
    const result = await readPatchFile(file, catalog);
    if (result.ok) {
      setImportError(null);
      apply([{ op: "replace_patch", patch: result.patch }]);
    } else {
      setImportError(`Patch non importata: ${result.error}`);
    }
  };

  const message = error ?? importError ?? notice;
  return (
    <div className="flex h-screen flex-col">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-panel-edge bg-panel px-4 py-2">
        <h1 className="font-display text-2xl text-brass">piezo</h1>
        <div className="flex gap-1">
          <ToolButton onClick={undo} disabled={!canUndo} title="Annulla (Cmd+Z)">
            Annulla
          </ToolButton>
          <ToolButton onClick={redo} disabled={!canRedo} title="Ripeti (Cmd+Shift+Z)">
            Ripeti
          </ToolButton>
          <ToolButton onClick={() => downloadPatch(patch)}>Esporta</ToolButton>
          <ToolButton onClick={() => fileRef.current?.click()}>Importa</ToolButton>
          <ToolButton
            onClick={() => apply([{ op: "replace_patch", patch: defaultPatch(catalog) }])}
          >
            Patch iniziale
          </ToolButton>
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
        </div>
        <div className="ml-auto flex items-center gap-4">
          {audio.status === "idle" && <PrimaryButton onClick={start}>Avvia l'audio</PrimaryButton>}
          {audio.status === "loading" && <span className="text-ink-muted">Avvio l'audio…</span>}
          {audio.status === "error" && (
            <>
              <span className="max-w-md text-sm text-danger">{audio.message}</span>
              <PrimaryButton onClick={start}>Riprova</PrimaryButton>
            </>
          )}
          {running && <StatusBar engine={running} midi={midi} />}
        </div>
      </header>

      {message && (
        <p
          role="status"
          className="border-b border-panel-edge bg-surface px-4 py-2 text-sm text-danger"
        >
          {message}
        </p>
      )}

      <div className="flex min-h-0 flex-1">
        <ModulePalette catalog={catalog} onAdd={addModule} />
        <div ref={canvasRef} className="min-w-0 flex-1">
          <PatchCanvas patch={patch} catalog={catalog} apply={apply} />
        </div>
      </div>

      <footer className="flex flex-wrap items-center gap-x-4 border-t border-panel-edge bg-panel px-4 py-1.5 text-xs text-ink-muted">
        <span>
          Suona con <Keys>A W S E D F T G Y H U J K</Keys>, ottava con <Keys>Z</Keys> <Keys>X</Keys>{" "}
          (da {noteName((octave + 1) * 12)})
        </span>
        <span>Trascina da un jack all'altro per collegare, Canc per eliminare</span>
        <span className="font-mono text-signal">
          {[...active]
            .sort((a, b) => a - b)
            .map(noteName)
            .join(" ")}
        </span>
      </footer>
    </div>
  );
}

function ToolButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className="cursor-pointer rounded-panel px-2.5 py-1 text-sm text-ink hover:bg-panel-edge disabled:cursor-default disabled:text-ink-muted/50 disabled:hover:bg-transparent"
    />
  );
}

function PrimaryButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-panel bg-brass px-4 py-1.5 text-sm font-medium text-surface hover:brightness-110"
    >
      {children}
    </button>
  );
}

function Keys({ children }: { children: React.ReactNode }) {
  return <kbd className="font-mono text-ink">{children}</kbd>;
}
