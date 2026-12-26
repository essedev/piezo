import { say } from "@engine/locale";
import { AccessScreen } from "../../auth/components/access-screen";
import { useAuth } from "../../auth/hooks/use-auth";
import { PrimaryButton } from "../../workspace/components/chrome";
import { authorizeErrorMessage } from "../lib/api";
import { ConsentError, ConsentScreen } from "./consent-screen";

/** The path /authorize sends the browser to, with ?request=<id> or ?error=<code>. */
export const CONSENT_PATH = "/consent";

// The consent page on its own: no engine, no workspace. Login first if needed, then the
// request; the query says which request, or why /authorize could not even record one.
export function ConsentApp() {
  const params = new URLSearchParams(window.location.search);
  const requestId = params.get("request");
  const errorCode = params.get("error");
  const auth = useAuth();
  const { state } = auth;

  if (errorCode || !requestId) {
    return <ConsentError message={authorizeErrorMessage(errorCode ?? "")} />;
  }
  if (state.status === "anonymous") {
    return <AccessScreen firstAccount={state.firstAccount} onLoggedIn={auth.signedIn} />;
  }
  if (state.status === "error") {
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-4 p-6">
        <p className="max-w-lg font-mono text-xs text-danger">{state.message}</p>
        <PrimaryButton onClick={auth.retry}>{say("Try again", "Riprova")}</PrimaryButton>
      </main>
    );
  }
  if (state.status === "loading") {
    return (
      <main className="flex h-screen items-center justify-center p-6">
        <p className="font-mono text-xs text-ink-muted">
          {say("Checking your login…", "Controllo l'accesso…")}
        </p>
      </main>
    );
  }
  return <ConsentScreen requestId={requestId} user={state.user} />;
}
