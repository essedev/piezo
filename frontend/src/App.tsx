import { LoginScreen } from "./features/auth/components/login-screen";
import { useAuth } from "./features/auth/hooks/use-auth";
import { useEngineModule } from "./features/engine/hooks/use-engine-module";
import { PrimaryButton } from "./features/workspace/components/chrome";
import { Workspace } from "./features/workspace/components/workspace";

// The engine compiles while the server says who is logged in: nobody gets the login screen.
export default function App() {
  const engine = useEngineModule();
  const auth = useAuth();
  const { state } = auth;

  if (state.status === "anonymous") return <LoginScreen onLoggedIn={auth.signedIn} />;
  if (state.status === "error") {
    return (
      <Centered>
        <p className="max-w-lg font-mono text-xs text-danger">{state.message}</p>
        <PrimaryButton onClick={auth.retry}>Riprova</PrimaryButton>
      </Centered>
    );
  }
  if (engine.status === "error") {
    return (
      <Centered>
        <p className="max-w-lg font-mono text-xs text-danger">{engine.message}</p>
      </Centered>
    );
  }
  if (state.status === "authenticated" && engine.status === "ready") {
    return (
      <Workspace
        engine={engine.engine}
        account={{
          user: state.user,
          error: state.error,
          onLogout: () => void auth.logout(),
          onSessionEnded: auth.retry,
        }}
      />
    );
  }
  return (
    <Centered>
      <p className="font-mono text-xs text-ink-muted">
        {engine.status === "loading" ? "Carico il motore…" : "Controllo l'accesso…"}
      </p>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex h-screen flex-col items-center justify-center gap-4 p-6">{children}</main>
  );
}
