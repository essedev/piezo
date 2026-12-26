import { say } from "@engine/locale";
import { useLocale } from "./lib/locale";
import { AccessScreen } from "./features/auth/components/access-screen";
import { useAuth } from "./features/auth/hooks/use-auth";
import { useEngineModule } from "./features/engine/hooks/use-engine-module";
import { CONSENT_PATH, ConsentApp } from "./features/oauth/components/consent-app";
import { PrimaryButton } from "./features/workspace/components/chrome";
import { SessionShell } from "./features/shell/components/session-shell";

// Two pages on one bundle: the consent screen of an MCP client (/consent, where /authorize
// sends the browser) and piezo itself (main menu and workspace).
export default function App() {
  // A change of language renders the whole page again, in place.
  useLocale();
  return window.location.pathname === CONSENT_PATH ? <ConsentApp /> : <WorkspaceApp />;
}

// The engine compiles while the server says who is logged in: nobody gets the login screen,
// or the first account on a piezo just installed.
function WorkspaceApp() {
  const engine = useEngineModule();
  const auth = useAuth();
  const { state } = auth;

  if (state.status === "anonymous") {
    return <AccessScreen firstAccount={state.firstAccount} onLoggedIn={auth.signedIn} />;
  }
  if (state.status === "error") {
    return (
      <Centered>
        <p className="max-w-lg font-mono text-xs text-danger">{state.message}</p>
        <PrimaryButton onClick={auth.retry}>{say("Try again", "Riprova")}</PrimaryButton>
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
      <SessionShell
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
        {engine.status === "loading"
          ? say("Loading the engine…", "Carico il motore…")
          : say("Checking your login…", "Controllo l'accesso…")}
      </p>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex h-screen flex-col items-center justify-center gap-4 p-6">{children}</main>
  );
}
