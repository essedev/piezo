// The E2E user's moments live on the server and outlive every test: the tests that record one
// start from an empty "My moments", through the same API as the page.
import { BASE_URL } from "./account.ts";
import { sessionCookie } from "./live-patch.ts";

const BACKEND = "http://127.0.0.1:4691";

function headers(): Record<string, string> {
  return { Origin: BASE_URL, Cookie: sessionCookie(), "Content-Type": "application/json" };
}

/** Deletes (soft) every moment of the E2E user. */
export async function clearMoments(): Promise<void> {
  for (;;) {
    const list = await fetch(`${BACKEND}/api/moments?limit=200`, { headers: headers() });
    if (!list.ok) throw new Error(`moments not listed: ${list.status}`);
    const { moments } = (await list.json()) as { moments: { id: string }[] };
    if (moments.length === 0) return;
    for (const { id } of moments) {
      const deleted = await fetch(`${BACKEND}/api/moments/${id}`, {
        method: "DELETE",
        headers: headers(),
        body: "{}",
      });
      if (!deleted.ok) throw new Error(`moment ${id} not deleted: ${deleted.status}`);
    }
  }
}

/** Opens a demo on the E2E user's live patch, untitled, dropping what was there; the patch gets
 * the demo's name in a language. */
export async function openDemo(id: string, language: "it" | "en" = "it"): Promise<void> {
  const opened = await fetch(`${BACKEND}/api/live/open`, {
    method: "POST",
    headers: { ...headers(), "X-Piezo-Language": language },
    body: JSON.stringify({ demo_id: id, discard_unsaved: true }),
  });
  if (!opened.ok) throw new Error(`demo ${id} not opened: ${opened.status}`);
}
