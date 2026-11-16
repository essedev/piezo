// The page login against the backend (/api, same origin through Vite's proxy): the session
// lives in an HttpOnly cookie the page never reads, so every call is a plain fetch.

/** The logged-in user, as GET /api/me returns it. */
export interface User {
  id: string;
  email: string;
  display_name: string;
}

/** The outcome of a login: the user, or a message for the login screen. */
export type LoginResult = { ok: true; user: User } | { ok: false; message: string };

const UNREACHABLE = "Il server non risponde. Riprova fra poco.";

// Unsafe requests must declare a JSON body: the backend refuses anything else (CSRF check).
function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** The logged-in user, null when nobody is; throws with a message when the server fails. */
export async function fetchMe(): Promise<User | null> {
  let response: Response;
  try {
    response = await fetch("/api/me", { credentials: "same-origin" });
  } catch {
    throw new Error(UNREACHABLE);
  }
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`${UNREACHABLE} (errore ${response.status})`);
  return (await response.json()) as User;
}

/** Logs in with email and password; the server sets the session cookie. */
export async function login(email: string, password: string): Promise<LoginResult> {
  let response: Response;
  try {
    response = await post("/api/auth/login", { email, password });
  } catch {
    return { ok: false, message: UNREACHABLE };
  }
  if (response.ok) return { ok: true, user: (await response.json()) as User };
  if (response.status === 401) return { ok: false, message: "Email o password non corretti." };
  if (response.status === 429) {
    return { ok: false, message: throttledMessage(response.headers.get("Retry-After")) };
  }
  return { ok: false, message: `${UNREACHABLE} (errore ${response.status})` };
}

/** Message for a throttled login, from the Retry-After header in seconds. */
export function throttledMessage(retryAfter: string | null): string {
  const minutes = Math.max(1, Math.ceil(Number(retryAfter) / 60) || 1);
  return `Troppi tentativi. Riprova fra ${minutes === 1 ? "un minuto" : `${minutes} minuti`}.`;
}

/** Ends the session on the server; throws with a message when it could not. */
export async function logout(): Promise<void> {
  let response: Response;
  try {
    response = await post("/api/auth/logout", {});
  } catch {
    throw new Error("Uscita non riuscita: il server non risponde.");
  }
  if (!response.ok) throw new Error(`Uscita non riuscita (errore ${response.status}).`);
}
