// JSON calls to the backend under /api, same origin through Vite's proxy: the session is the
// cookie, and every failure becomes an ApiError with a message the user can read.

/** A failed call to the API, with a message for the user and the HTTP status (0: no answer). */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const UNREACHABLE = "il server non risponde";

/** Calls the API and returns its JSON (undefined for 204); throws ApiError on failure. */
export async function apiCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    // Unsafe requests must declare a JSON body: the backend refuses anything else (CSRF check).
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...init.headers },
    });
  } catch {
    throw new ApiError(UNREACHABLE, 0);
  }
  if (response.status === 204) return undefined as T;
  if (response.ok) return (await response.json()) as T;
  if (response.status === 401) throw new ApiError("accesso scaduto, rientra", 401);
  let detail: unknown = null;
  try {
    detail = ((await response.json()) as { detail?: unknown }).detail;
  } catch {
    // Not JSON (a proxy error page): the status says enough.
  }
  const message = typeof detail === "string" ? detail : `errore ${response.status} del server`;
  throw new ApiError(message, response.status);
}

/** The message of an error, for the user. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
