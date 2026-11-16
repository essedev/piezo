// The E2E user's saved patches live on the server and outlive every test: the tests that look
// at "Le mie patch" start from an empty library, through the same API as the page.
import { BASE_URL } from "./account.ts";
import { sessionCookie } from "./live-patch.ts";

const BACKEND = "http://127.0.0.1:4691";

// The backend checks the Origin and the JSON content type on every unsafe request.
function headers(): Record<string, string> {
  return { Origin: BASE_URL, Cookie: sessionCookie(), "Content-Type": "application/json" };
}

/** Deletes (soft) every saved patch of the E2E user. */
export async function clearSavedPatches(): Promise<void> {
  const list = await fetch(`${BACKEND}/api/patches`, { headers: headers() });
  if (!list.ok) throw new Error(`saved patches not listed: ${list.status}`);
  for (const { id } of (await list.json()) as { id: string }[]) {
    const deleted = await fetch(`${BACKEND}/api/patches/${id}`, {
      method: "DELETE",
      headers: headers(),
    });
    if (!deleted.ok) throw new Error(`saved patch ${id} not deleted: ${deleted.status}`);
  }
}
