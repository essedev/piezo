// The page login against the backend (/api, same origin through Vite's proxy): the session
// lives in an HttpOnly cookie the page never reads, so every call is a plain fetch.
import { say } from "@engine/locale";
import { languageHeaders } from "../../../lib/locale";

/** The logged-in user, as GET /api/me returns it. */
export interface User {
  id: string;
  email: string;
  display_name: string;
}

/** The outcome of a login: the user, or a message for the login screen. */
export type LoginResult = { ok: true; user: User } | { ok: false; message: string };

/** The outcome of creating the first account; closed: there is one already, or it is not allowed. */
export type FirstAccountResult =
  { ok: true; user: User } | { ok: false; closed: boolean; message: string };

/** The shortest password the server takes (MIN_PASSWORD_LENGTH in app/auth/passwords.py). */
export const MIN_PASSWORD_LENGTH = 12;

function unreachable(status?: number): string {
  const text = say(
    "The server does not answer. Try again shortly.",
    "Il server non risponde. Riprova fra poco.",
  );
  return status === undefined ? text : `${text} (${say("error", "errore")} ${status})`;
}

// Unsafe requests must declare a JSON body: the backend refuses anything else (CSRF check).
function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...languageHeaders() },
    body: JSON.stringify(body),
  });
}

/** The logged-in user, null when nobody is; throws with a message when the server fails. */
export async function fetchMe(): Promise<User | null> {
  let response: Response;
  try {
    response = await fetch("/api/me", { credentials: "same-origin" });
  } catch {
    throw new Error(unreachable());
  }
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(unreachable(response.status));
  return (await response.json()) as User;
}

/** Logs in with email and password; the server sets the session cookie. */
export async function login(email: string, password: string): Promise<LoginResult> {
  let response: Response;
  try {
    response = await post("/api/auth/login", { email, password });
  } catch {
    return { ok: false, message: unreachable() };
  }
  if (response.ok) return { ok: true, user: (await response.json()) as User };
  if (response.status === 401)
    return {
      ok: false,
      message: say("Wrong email or password.", "Email o password non corretti."),
    };
  if (response.status === 429) {
    return { ok: false, message: throttledMessage(response.headers.get("Retry-After")) };
  }
  return { ok: false, message: unreachable(response.status) };
}

/** Whether the server has no account yet and lets the page create the first one; throws with a
 * message when the server fails. */
export async function fetchFirstAccountOpen(): Promise<boolean> {
  let response: Response;
  try {
    response = await fetch("/api/auth/first-account", { credentials: "same-origin" });
  } catch {
    throw new Error(unreachable());
  }
  if (!response.ok) throw new Error(unreachable(response.status));
  return ((await response.json()) as { open: boolean }).open;
}

/** Creates the first account and logs it in; the server sets the session cookie. */
export async function createFirstAccount(account: {
  email: string;
  display_name: string;
  password: string;
}): Promise<FirstAccountResult> {
  let response: Response;
  try {
    response = await post("/api/auth/first-account", account);
  } catch {
    return { ok: false, closed: false, message: unreachable() };
  }
  if (response.ok) return { ok: true, user: (await response.json()) as User };
  if (response.status === 409) {
    return {
      ok: false,
      closed: true,
      message: say("The first account already exists.", "Il primo account esiste già."),
    };
  }
  if (response.status === 422) {
    // A refused email, name or password comes with its reason; a malformed body does not.
    const { detail } = (await response.json()) as { detail: unknown };
    const reason =
      typeof detail === "string" ? detail : say("check the fields", "controlla i campi");
    return {
      ok: false,
      closed: false,
      message: say(`Account not created: ${reason}.`, `Account non creato: ${reason}.`),
    };
  }
  return { ok: false, closed: false, message: unreachable(response.status) };
}

/** Message for a throttled login, from the Retry-After header in seconds. */
export function throttledMessage(retryAfter: string | null): string {
  const minutes = Math.max(1, Math.ceil(Number(retryAfter) / 60) || 1);
  return minutes === 1
    ? say("Too many tries. Try again in a minute.", "Troppi tentativi. Riprova fra un minuto.")
    : say(
        `Too many tries. Try again in ${minutes} minutes.`,
        `Troppi tentativi. Riprova fra ${minutes} minuti.`,
      );
}

/** Ends the session on the server; throws with a message when it could not. */
export async function logout(): Promise<void> {
  let response: Response;
  try {
    response = await post("/api/auth/logout", {});
  } catch {
    throw new Error(
      say(
        "Not logged out: the server does not answer.",
        "Uscita non riuscita: il server non risponde.",
      ),
    );
  }
  if (!response.ok)
    throw new Error(
      say(
        `Not logged out (error ${response.status}).`,
        `Uscita non riuscita (errore ${response.status}).`,
      ),
    );
}
