// The E2E user's songs live on the server and outlive every test: the tests that write songs
// start without any, through the same API as the page.
import { BASE_URL } from "./account.ts";
import { sessionCookie } from "./live-patch.ts";

const BACKEND = "http://127.0.0.1:4691";

function headers(): Record<string, string> {
  return { Origin: BASE_URL, Cookie: sessionCookie(), "Content-Type": "application/json" };
}

/** Deletes (soft) every song of the E2E user. */
export async function clearSongs(): Promise<void> {
  const list = await fetch(`${BACKEND}/api/songs`, { headers: headers() });
  if (!list.ok) throw new Error(`songs not listed: ${list.status}`);
  for (const { id } of (await list.json()) as { id: string }[]) {
    const deleted = await fetch(`${BACKEND}/api/songs/${id}`, {
      method: "DELETE",
      headers: headers(),
      body: "{}",
    });
    if (!deleted.ok) throw new Error(`song ${id} not deleted: ${deleted.status}`);
  }
}
