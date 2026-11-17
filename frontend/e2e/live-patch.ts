// The E2E user's live patch lives on the server and outlives every test: each test starts from
// the first demo as an untitled patch without unsaved changes, as a new user would.
import { readFileSync } from "node:fs";
import { ENGINE_IMPORTS, PiezoEngine } from "../../engine/bindings/js/piezo_engine.ts";
import { parsePatch, type Patch } from "../../engine/bindings/js/patch.ts";
import { AUTH_STATE, BASE_URL } from "./account.ts";

const BACKEND_WS = "ws://127.0.0.1:4691/ws/live";
const TIMEOUT_MS = 10_000;

/** The first template with every parameter, as the page builds it from the engine's catalog. */
export function firstTemplate(): Patch {
  const wasm = readFileSync(new URL("../../engine/build/engine.wasm", import.meta.url));
  const catalog = new PiezoEngine(
    new WebAssembly.Instance(new WebAssembly.Module(wasm), ENGINE_IMPORTS),
    48000,
  ).catalog;
  const file = new URL("../../patches/demos/primo-giro.json", import.meta.url);
  const template: unknown = JSON.parse(readFileSync(file, "utf8"));
  const parsed = parsePatch(template, catalog);
  if (!parsed.ok) throw new Error(`first template invalid: ${parsed.errors.join("; ")}`);
  return parsed.patch;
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

/** Makes the E2E user's live patch the first demo again, untitled and saved (or creates it). */
export async function resetLivePatch(): Promise<void> {
  await putFirstTemplate();
  // A new patch from the demo drops the document the previous test left open.
  const started = await fetch(`${BACKEND}/api/live/new`, {
    method: "POST",
    headers: { Origin: BASE_URL, Cookie: sessionCookie(), "Content-Type": "application/json" },
    body: JSON.stringify({ demo_id: "primo-giro", discard_unsaved: true }),
  });
  if (!started.ok) throw new Error(`live patch not reset: ${started.status}`);
}

// The live patch through the socket: created with init on a fresh database, else replaced.
async function putFirstTemplate(): Promise<void> {
  const patch = firstTemplate();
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
