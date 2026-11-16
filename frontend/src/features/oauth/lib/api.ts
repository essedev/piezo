// The page's side of OAuth (/api/oauth, cookie session): the consent screen of an MCP client
// and the list of connected clients. The OAuth protocol itself (/authorize, /token) is between
// the client and the backend; the page only asks the user.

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
export const SCOPE_LABELS: Record<string, string> = {
  "patch:read": "Leggere: catalogo, patch dal vivo, schede Studio e cronologia.",
  "patch:write": "Modificare: aggiungere e collegare moduli, annullare, ripetere, suonare note.",
};

const UNREACHABLE = "Il server non risponde. Riprova fra poco.";

async function call(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    throw new Error(UNREACHABLE);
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
  if (response.status === 401) return new Error("Sessione scaduta: ricarica la pagina.");
  const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
  const detail = typeof body?.detail === "string" ? body.detail : null;
  if (detail) return new Error(detail.charAt(0).toUpperCase() + detail.slice(1) + ".");
  return new Error(`${UNREACHABLE} (errore ${response.status})`);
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
    return "Client senza nome";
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
      return "Il client non è riconosciuto: il suo documento di registrazione manca o non è valido.";
    case "invalid_redirect_uri":
      return "L'indirizzo di ritorno del client non è fra quelli che ha registrato.";
    default:
      return "La richiesta di accesso non è valida. Riprova dal client.";
  }
}
