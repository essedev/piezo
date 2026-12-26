// The page's side of OAuth (/api/oauth, cookie session): the consent screen of an MCP client
// and the list of connected clients. The OAuth protocol itself (/authorize, /token) is between
// the client and the backend; the page only asks the user.
import { say, type Text } from "@engine/locale";
import { languageHeaders } from "../../../lib/locale";

/** A pending authorization request, as the consent screen shows it. */
export interface ConsentRequest {
  client_name: string | null;
  client_id: string;
  /** metadata_document: the client is identified by its site; dynamic: the name is unverified. */
  registration: string;
  logo_uri: string | null;
  redirect_host: string;
  /** The answer goes to a program on this computer, whatever its name says. */
  loopback: boolean;
  scopes: string[];
  expires_at: string;
}

/** A client that can use piezo on the user's behalf. */
export interface ConnectedClient {
  grant_id: string;
  client_name: string | null;
  client_id: string;
  registration: string;
  scopes: string[];
  created_at: string;
  last_issued_at: string;
}

/** The permissions a client can get, in the order the server publishes them. */
export const SCOPES = ["patch:read", "patch:write"] as const;

/** What each permission lets a client do, in the user's words. */
export const SCOPE_LABELS: Record<string, Text> = {
  "patch:read": {
    en: "Read: catalog, live patch, Studio pages and history.",
    it: "Leggere: catalogo, patch dal vivo, schede Studio e cronologia.",
  },
  "patch:write": {
    en: "Edit: add and connect modules, undo, redo, play notes.",
    it: "Modificare: aggiungere e collegare moduli, annullare, ripetere, suonare note.",
  },
};

function unreachable(status?: number): string {
  const text = say(
    "The server does not answer. Try again shortly.",
    "Il server non risponde. Riprova fra poco.",
  );
  return status === undefined ? text : `${text} (${say("error", "errore")} ${status})`;
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: { ...languageHeaders(), ...init?.headers },
    });
  } catch {
    throw new Error(unreachable());
  }
}

// Unsafe requests must declare a JSON body: the backend refuses anything else (CSRF check).
function post(path: string, body: unknown): Promise<Response> {
  return call(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function failure(response: Response): Promise<Error> {
  if (response.status === 401)
    return new Error(
      say("Your session has expired: reload the page.", "Sessione scaduta: ricarica la pagina."),
    );
  const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
  const detail = typeof body?.detail === "string" ? body.detail : null;
  if (detail) return new Error(detail.charAt(0).toUpperCase() + detail.slice(1) + ".");
  return new Error(unreachable(response.status));
}

/** The pending request behind a consent link; throws with a message for the user. */
export async function fetchConsentRequest(requestId: string): Promise<ConsentRequest> {
  const response = await call(`/api/oauth/requests/${encodeURIComponent(requestId)}`);
  if (!response.ok) throw await failure(response);
  return (await response.json()) as ConsentRequest;
}

/** Approves with the chosen permissions; the URL that takes the browser back to the client. */
export async function approveRequest(requestId: string, scopes: string[]): Promise<string> {
  const response = await post(`/api/oauth/requests/${encodeURIComponent(requestId)}/approve`, {
    scopes,
  });
  if (!response.ok) throw await failure(response);
  return ((await response.json()) as { redirect_to: string }).redirect_to;
}

/** Refuses the request; the URL that tells the client. */
export async function denyRequest(requestId: string): Promise<string> {
  const response = await post(`/api/oauth/requests/${encodeURIComponent(requestId)}/deny`, {});
  if (!response.ok) throw await failure(response);
  return ((await response.json()) as { redirect_to: string }).redirect_to;
}

/** The clients connected to the account, the most recently used first. */
export async function fetchConnectedClients(): Promise<ConnectedClient[]> {
  const response = await call("/api/oauth/grants");
  if (!response.ok) throw await failure(response);
  return (await response.json()) as ConnectedClient[];
}

/** Disconnects a client: its tokens stop working at once. */
export async function revokeConnectedClient(grantId: string): Promise<void> {
  const response = await post(`/api/oauth/grants/${encodeURIComponent(grantId)}/revoke`, {});
  if (!response.ok && response.status !== 404) throw await failure(response);
}

/** The name to show for a client: its declared name, else the site of its client_id. */
export function clientLabel(client: { client_name: string | null; client_id: string }): string {
  if (client.client_name) return client.client_name;
  try {
    return new URL(client.client_id).host;
  } catch {
    return say("Unnamed client", "Client senza nome");
  }
}

/** The site a metadata document client is identified by; null for a dynamic registration. */
export function clientSite(client: { registration: string; client_id: string }): string | null {
  if (client.registration !== "metadata_document") return null;
  try {
    return new URL(client.client_id).host;
  } catch {
    return null;
  }
}

/** Why /authorize could not even reach the consent screen, from its error code. */
export function authorizeErrorMessage(code: string): string {
  switch (code) {
    case "invalid_client":
      return say(
        "The client is not recognized: its registration document is missing or not valid.",
        "Il client non è riconosciuto: il suo documento di registrazione manca o non è valido.",
      );
    case "invalid_redirect_uri":
      return say(
        "The client's return address is not among the ones it registered.",
        "L'indirizzo di ritorno del client non è fra quelli che ha registrato.",
      );
    default:
      return say(
        "The access request is not valid. Try again from the client.",
        "La richiesta di accesso non è valida. Riprova dal client.",
      );
  }
}
