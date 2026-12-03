// The E2E user's rounds and songs live on the server and outlive every test: the drafts test
// starts from none, through the same API as the page.
import { BASE_URL } from "./account.ts";
import { sessionCookie } from "./live-patch.ts";

const BACKEND = "http://127.0.0.1:4691";

function headers(): Record<string, string> {
  return { Origin: BASE_URL, Cookie: sessionCookie(), "Content-Type": "application/json" };
}

async function deleteAll(path: string): Promise<void> {
  const list = await fetch(`${BACKEND}${path}`, { headers: headers() });
  if (!list.ok) throw new Error(`${path} not listed: ${list.status}`);
  for (const { id } of (await list.json()) as { id: string }[]) {
    const deleted = await fetch(`${BACKEND}${path}/${id}`, {
      method: "DELETE",
      headers: headers(),
      body: "{}",
    });
    if (!deleted.ok) throw new Error(`${path}/${id} not deleted: ${deleted.status}`);
  }
}

/** Deletes (soft) every round and every song of the E2E user. */
export async function clearDrafts(): Promise<void> {
  await deleteAll("/api/rounds");
  await deleteAll("/api/songs");
}
