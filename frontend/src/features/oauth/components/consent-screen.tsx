import { useState } from "react";
import { read, say } from "@engine/locale";
import type { User } from "../../auth/lib/api";
import { Logo } from "../../workspace/components/chrome";
import { useAccountLanguage } from "../../preferences/hooks/use-features";
import { useConsent } from "../hooks/use-consent";
import { SCOPE_LABELS, clientLabel, clientSite, type ConsentRequest } from "../lib/api";

interface Props {
  requestId: string;
  user: User;
}

// An MCP client asks to use piezo: who it is, where the answer goes, which permissions. The
// user can leave out writing; reading comes with any access.
export function ConsentScreen({ requestId, user }: Props) {
  useAccountLanguage();
  const { state, approve, deny } = useConsent(requestId);
  if (state.status === "loading")
    return <Card>{note(say("Loading the request…", "Carico la richiesta…"))}</Card>;
  if (state.status === "leaving")
    return <Card>{note(say("Going back to the client…", "Torno al client…"))}</Card>;
  if (state.status === "error") return <ConsentError message={state.message} />;
  return (
    <Decision
      request={state.request}
      user={user}
      busy={state.busy}
      error={state.error}
      onApprove={(scopes) => void approve(scopes)}
      onDeny={() => void deny()}
    />
  );
}

/** The card shown when the request cannot be decided: expired, unknown, or refused upfront. */
export function ConsentError({ message }: { message: string }) {
  return (
    <Card>
      <p role="alert" className="text-[13px] leading-snug text-danger">
        {message}
      </p>
      <p className="text-[12px] leading-snug text-ink-muted">
        {say(
          "You can close this tab and try again from the client.",
          "Puoi chiudere questa scheda e riprovare dal client.",
        )}
      </p>
    </Card>
  );
}

function Decision(props: {
  request: ConsentRequest;
  user: User;
  busy: boolean;
  error: string | null;
  onApprove: (scopes: string[]) => void;
  onDeny: () => void;
}) {
  const { request, user, busy, error } = props;
  const [write, setWrite] = useState(request.scopes.includes("patch:write"));
  const name = clientLabel(request);
  const site = clientSite(request);
  const chosen = request.scopes.filter((scope) => scope !== "patch:write" || write);
  return (
    <Card label={say("Consent", "Consenso")}>
      <div className="flex items-center gap-3">
        <ClientLogo src={request.logo_uri} />
        <h2 className="text-[15px] leading-snug font-semibold text-ink">{name}</h2>
      </div>
      <p className="text-[13px] leading-snug text-ink-muted">
        {say("asks to use piezo with the account of", "chiede di usare piezo con l'account di")}{" "}
        <span className="text-ink">{user.email}</span>.
      </p>
      <dl className="flex flex-col gap-2 text-[12px] leading-snug">
        <Fact term={say("Who it is", "Chi è")}>
          {site
            ? say(`Identified by the site ${site}.`, `Identificato dal sito ${site}.`)
            : say(
                "It registered on its own: the name is not verified.",
                "Si è registrato da solo: il nome non è verificato.",
              )}
        </Fact>
        <Fact term={say("Answer to", "Risposta a")}>
          <span className="font-mono text-ink">{request.redirect_host}</span>
          {request.loopback && (
            <span className="block text-ink-muted">
              {say(
                "A program on this computer: approve only if you started it.",
                "Un programma su questo computer: approva solo se l'hai avviato tu.",
              )}
            </span>
          )}
        </Fact>
      </dl>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
          {say("Permissions", "Permessi")}
        </legend>
        {request.scopes.map((scope) => (
          <label key={scope} className="flex cursor-pointer items-start gap-2 text-[12px]">
            <input
              type="checkbox"
              className="mt-0.5 cursor-pointer accent-accent disabled:cursor-default"
              checked={scope === "patch:write" ? write : true}
              // Reading comes with any access: only writing can be left out.
              disabled={scope !== "patch:write" || busy}
              onChange={(event) => setWrite(event.target.checked)}
            />
            <span className="leading-snug text-ink">
              {SCOPE_LABELS[scope] ? read(SCOPE_LABELS[scope]) : scope}
            </span>
          </label>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="font-mono text-[11px] leading-snug text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={props.onDeny}
          className="cursor-pointer rounded-block border border-line px-3 py-1.5 font-mono text-[11px] tracking-[0.06em] text-ink-muted uppercase hover:border-line-strong hover:text-ink disabled:cursor-default disabled:opacity-60"
        >
          {say("Refuse", "Rifiuta")}
        </button>
        <button
          type="button"
          disabled={busy || chosen.length === 0}
          onClick={() => props.onApprove(chosen)}
          className="cursor-pointer rounded-block border border-accent px-3 py-1.5 font-mono text-[11px] tracking-[0.06em] text-accent uppercase hover:bg-accent hover:text-surface disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent disabled:hover:text-accent"
        >
          {busy ? say("One moment…", "Un momento…") : say("Approve", "Approva")}
        </button>
      </div>
    </Card>
  );
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] gap-2">
      <dt className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">{term}</dt>
      <dd className="text-ink-muted">{children}</dd>
    </div>
  );
}

// A logo from another site loads only if that site allows it (the page is cross-origin
// isolated): until it has loaded, and when it fails, nothing is shown instead of an empty box.
function ClientLogo({ src }: { src: string | null }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  if (!src || state === "failed") return null;
  return (
    <img
      src={src}
      alt=""
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      onLoad={() => setState("loaded")}
      onError={() => setState("failed")}
      className={`size-9 shrink-0 rounded-block border border-line bg-surface object-contain ${
        state === "loaded" ? "" : "hidden"
      }`}
    />
  );
}

function note(text: string) {
  return <p className="font-mono text-xs text-ink-muted">{text}</p>;
}

function Card({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <section
        aria-label={label}
        className="panel-in flex w-full max-w-sm flex-col gap-4 rounded-block border border-line bg-panel p-6 shadow-2xl shadow-black/60"
      >
        <Logo className="h-10" />
        {children}
      </section>
    </main>
  );
}
