// JSON calls to the backend under /api, same origin through Vite's proxy: the session is the
// cookie, and every failure becomes an ApiError with a message the user can read.
import { say } from "@engine/locale";
import { languageHeaders } from "./locale";

/** A failed call to the API, with a message for the user and the HTTP status (0: no answer). */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Calls the API and returns its JSON (undefined for 204); throws ApiError on failure. */
export async function apiCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    // Unsafe requests must declare a JSON body: the backend refuses anything else (CSRF check).
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...languageHeaders(), ...init.headers },
    });
  } catch {
    throw new ApiError(say("the server does not answer", "il server non risponde"), 0);
  }
  if (response.status === 204) return undefined as T;
  if (response.ok) return (await response.json()) as T;
  if (response.status === 401)
    throw new ApiError(
      say("your login has expired, log in again", "accesso scaduto, rientra"),
      401,
    );
  let detail: unknown = null;
  try {
    detail = ((await response.json()) as { detail?: unknown }).detail;
  } catch {
    // Not JSON (a proxy error page): the status says enough.
  }
  const message =
    typeof detail === "string"
      ? detail
      : say(`server error ${response.status}`, `errore ${response.status} del server`);
  throw new ApiError(message, response.status);
}

/** The message of an error, for the user. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
