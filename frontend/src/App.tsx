import { useEngineModule } from "./features/engine/hooks/use-engine-module";
import { Workspace } from "./features/workspace/components/workspace";

export default function App() {
  const engine = useEngineModule();

  if (engine.status === "ready") return <Workspace engine={engine.engine} />;
  return (
    <main className="flex h-screen items-center justify-center p-6">
      {engine.status === "loading" ? (
        <p className="font-mono text-xs text-ink-muted">Carico il motore…</p>
      ) : (
        <p className="max-w-lg font-mono text-xs text-danger">{engine.message}</p>
      )}
    </main>
  );
}
