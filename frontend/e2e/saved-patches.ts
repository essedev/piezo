// The E2E user's saved patches and folders live on the server and outlive every test: the
// tests that look at "Le mie patch" start from an empty library, through the same API as the
// page.
import { BASE_URL } from "./account.ts";
import { firstTemplate, sessionCookie } from "./live-patch.ts";

const BACKEND = "http://127.0.0.1:4691";

// The backend checks the Origin and the JSON content type on every unsafe request.
function headers(): Record<string, string> {
  return { Origin: BASE_URL, Cookie: sessionCookie(), "Content-Type": "application/json" };
}

/** Deletes (soft) every saved patch and every folder of the E2E user. */
export async function clearSavedPatches(): Promise<void> {
  const folders = await fetch(`${BACKEND}/api/folders`, { headers: headers() });
  if (!folders.ok) throw new Error(`folders not listed: ${folders.status}`);
  for (const { id } of (await folders.json()) as { id: string }[]) {
    const deleted = await fetch(`${BACKEND}/api/folders/${id}`, {
      method: "DELETE",
      headers: headers(),
    });
    if (!deleted.ok) throw new Error(`folder ${id} not deleted: ${deleted.status}`);
  }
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

/** Saves the first demo in the E2E user's library under a name; returns its id. */
export async function savePatch(name: string): Promise<string> {
  const saved = await fetch(`${BACKEND}/api/patches`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ name, graph: firstTemplate() }),
  });
  if (!saved.ok) throw new Error(`patch ${name} not saved: ${saved.status}`);
  return ((await saved.json()) as { id: string }).id;
}
