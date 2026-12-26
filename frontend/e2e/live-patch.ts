// The E2E user's live patch lives on the server and outlives every test: each test starts from
// the first demo as an untitled patch without unsaved changes, as a new user would.
import { readFileSync } from "node:fs";
import { ENGINE_IMPORTS, PiezoEngine } from "../../engine/bindings/js/piezo_engine.ts";
import { parsePatch, type Patch } from "../../engine/bindings/js/patch.ts";
import { AUTH_STATE, BASE_URL } from "./account.ts";

const BACKEND_WS = "ws://127.0.0.1:4691/ws/live";
const TIMEOUT_MS = 10_000;

/** A patch with every parameter, as the page builds it from the engine's catalog. */
export function completePatch(raw: unknown): Patch {
  const wasm = readFileSync(new URL("../../engine/build/engine.wasm", import.meta.url));
  const catalog = new PiezoEngine(
    new WebAssembly.Instance(new WebAssembly.Module(wasm), ENGINE_IMPORTS),
    48000,
  ).catalog;
  const parsed = parsePatch(raw, catalog);
  if (!parsed.ok) throw new Error(`patch invalid: ${parsed.errors.join("; ")}`);
  return parsed.patch;
}

/** The first template with every parameter. */
export function firstTemplate(): Patch {
  const file = new URL("../../patches/demos/primo-giro.json", import.meta.url);
  return completePatch(JSON.parse(readFileSync(file, "utf8")));
}

/** The Cookie header of the logged-in E2E user. */
export function sessionCookie(): string {
  const state = JSON.parse(readFileSync(AUTH_STATE, "utf8")) as {
    cookies: { name: string; value: string }[];
  };
  const cookie = state.cookies.find((c) => c.name === "piezo_session");
  if (!cookie) throw new Error("the E2E setup did not log in");
  return `${cookie.name}=${cookie.value}`;
}

const BACKEND = "http://127.0.0.1:4691";

/**
 * Makes the E2E user's live patch the first demo again, untitled and saved (or creates it),
 * with every optional feature back on and no language chosen.
 */
export async function resetLivePatch(): Promise<void> {
  await resetPreferences();
  await putLivePatch(firstTemplate());
  // A new patch from the demo drops the document the previous test left open.
  const started = await fetch(`${BACKEND}/api/live/new`, {
    method: "POST",
    headers: {
      Origin: BASE_URL,
      Cookie: sessionCookie(),
      "Content-Type": "application/json",
      // The demo names the patch in the language of the page that opens it.
      "X-Piezo-Language": "it",
    },
    body: JSON.stringify({ demo_id: "primo-giro", discard_unsaved: true }),
  });
  if (!started.ok) throw new Error(`live patch not reset: ${started.status}`);
}

/** The E2E user's preferences as a new user's: every optional feature on, the browser's
 * language. */
export async function resetPreferences(): Promise<void> {
  const reset = await fetch(`${BACKEND}/api/me/preferences`, {
    method: "PUT",
    headers: { Origin: BASE_URL, Cookie: sessionCookie(), "Content-Type": "application/json" },
    body: JSON.stringify({ features: {} }),
  });
  if (!reset.ok) throw new Error(`preferences not reset: ${reset.status}`);
}

/** The live patch through the socket, as the page would: created with init on a fresh
 * database, else replaced. */
export async function putLivePatch(patch: unknown): Promise<void> {
  const id = crypto.randomUUID();
  // Node's WebSocket takes headers: the backend checks the Origin and reads the cookie.
  const socket = new WebSocket(BACKEND_WS, {
    headers: { Origin: BASE_URL, Cookie: sessionCookie() },
  } as unknown as string[]);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("live patch reset timed out")), TIMEOUT_MS);
      const done = (error?: Error) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };
      socket.onclose = (event) => done(new Error(`live socket closed (${event.code})`));
      socket.onmessage = (event: MessageEvent<string>) => {
        const message = JSON.parse(event.data) as Record<string, unknown>;
        if (message.type === "snapshot" && message.patch === null) {
          socket.send(JSON.stringify({ type: "init", patch }));
        } else if (message.type === "snapshot") {
          const ops = [{ op: "replace_patch", patch }];
          const version = message.version as number;
          socket.send(JSON.stringify({ type: "apply", id, base_version: version, ops }));
        } else if (message.type === "change" && message.id === id) {
          done();
        } else if (message.type === "reject") {
          done(new Error(`live patch reset refused: ${String(message.error)}`));
        }
      };
    });
  } finally {
    socket.onclose = null;
    socket.close();
  }
}
