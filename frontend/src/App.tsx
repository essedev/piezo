import { useState } from "react";
import { DEFAULT_PATCH } from "./audio/default-patch";
import type { AudioEngine } from "./audio/audio-engine";
import { StatusBar } from "./features/engine/components/status-bar";
import { useActiveNotes } from "./features/engine/hooks/use-active-notes";
import { useAudioEngine } from "./features/engine/hooks/use-audio-engine";
import { useComputerKeyboard } from "./features/input/hooks/use-computer-keyboard";
import { useMidiInput } from "./features/input/hooks/use-midi-input";
import { ModulePanel } from "./features/rack/components/module-panel";
import { noteName } from "./lib/notes";

export default function App() {
  const { state, start } = useAudioEngine(DEFAULT_PATCH);

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      <header className="flex items-baseline gap-4">
        <h1 className="font-display text-4xl text-brass">piezo</h1>
        <p className="text-ink-muted">synth modulare</p>
      </header>

      {state.status === "idle" && (
        <Notice>
          <p>Il browser avvia l'audio solo dopo un tuo gesto.</p>
          <StartButton onClick={start}>Avvia l'audio</StartButton>
        </Notice>
      )}
      {state.status === "loading" && (
        <Notice>
          <p className="text-ink-muted">Carico il motore audio…</p>
        </Notice>
      )}
      {state.status === "error" && (
        <Notice>
          <p className="text-danger">{state.message}</p>
          <StartButton onClick={start}>Riprova</StartButton>
        </Notice>
      )}
      {state.status === "running" && <Instrument engine={state.engine} />}
    </main>
  );
}

function Instrument({ engine }: { engine: AudioEngine }) {
  const { active, player } = useActiveNotes(engine);
  const { octave } = useComputerKeyboard(player);
  const midi = useMidiInput(player);
  const [values, setValues] = useState(() => initialValues(engine));

  const change = (moduleId: string, paramId: string, value: number) => {
    engine.setParam(moduleId, paramId, value);
    setValues((prev) => ({ ...prev, [moduleId]: { ...prev[moduleId], [paramId]: value } }));
  };

  return (
    <>
      <StatusBar engine={engine} midi={midi} />
      <p className="text-sm text-ink-muted">
        Suona con <Keys>A W S E D F T G Y H U J K</Keys>, cambia ottava con <Keys>Z</Keys>{" "}
        <Keys>X</Keys> (ora da {noteName((octave + 1) * 12)}). Doppio clic su un controllo per il
        valore iniziale.
        <span className="ml-3 font-mono text-signal">
          {[...active]
            .sort((a, b) => a - b)
            .map(noteName)
            .join(" ")}
        </span>
      </p>
      <div className="flex flex-wrap gap-4">
        {engine.patch.modules.map((module) => {
          const spec = engine.catalog.modules.find((m) => m.type === module.type);
          if (!spec) return null;
          return (
            <ModulePanel
              key={module.id}
              id={module.id}
              spec={spec}
              values={values[module.id] ?? {}}
              onChange={(paramId, value) => change(module.id, paramId, value)}
            />
          );
        })}
      </div>
    </>
  );
}

// Parameter values as the engine starts them: catalog defaults, then the patch's own.
function initialValues(engine: AudioEngine): Record<string, Record<string, number>> {
  const values: Record<string, Record<string, number>> = {};
  for (const module of engine.patch.modules) {
    const spec = engine.catalog.modules.find((m) => m.type === module.type);
    values[module.id] = Object.fromEntries(spec?.params.map((p) => [p.id, p.default]) ?? []);
    Object.assign(values[module.id], module.params);
  }
  return values;
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-panel border border-panel-edge bg-panel p-6">
      {children}
    </div>
  );
}

function StartButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-panel bg-brass px-5 py-2 font-medium text-surface hover:brightness-110"
    >
      {children}
    </button>
  );
}

function Keys({ children }: { children: React.ReactNode }) {
  return <kbd className="font-mono text-ink">{children}</kbd>;
}
