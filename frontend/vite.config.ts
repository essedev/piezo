import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// SharedArrayBuffer (UI to audio thread) needs a cross-origin isolated page.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// The backend sits behind Vite, so the page, the API and the session cookie share one origin,
// and so do OAuth and MCP: the issuer is this origin (PUBLIC_URL), as Caddy makes it in
// production. 127.0.0.1, not localhost: Node may resolve localhost to ::1, where uvicorn does
// not listen. /consent is not here: it is a page.
const api = "http://127.0.0.1:4691";
const backend = {
  "/api": api,
  "/ws": { target: "ws://127.0.0.1:4691", ws: true },
  // The Host header goes through as the client sent it, as Caddy does in production: the MCP
  // server checks it against PUBLIC_URL (DNS rebinding). The string shorthand would rewrite it.
  "/mcp": { target: api, changeOrigin: false },
  "/authorize": api,
  "/token": api,
  "/register": api,
  "/revoke": api,
  "/.well-known": api,
};

const engineBindings = fileURLToPath(new URL("../engine/bindings/js", import.meta.url));
const moduleDocs = fileURLToPath(new URL("../engine/modules/docs", import.meta.url));
// The English names of the modules, a file beside the docs.
const moduleLabels = fileURLToPath(new URL("../engine/modules/labels.en.json", import.meta.url));
// The demos are shared with the backend, at the repo root.
const demos = fileURLToPath(new URL("../patches/demos", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@engine": engineBindings, "@module-docs": moduleDocs },
  },
  // The notices of the packages in the bundle, next to piezo's own (THIRD_PARTY_NOTICES.md).
  build: { license: { fileName: "licenses/packages.md" } },
  server: {
    port: 4690,
    strictPort: true,
    headers: isolation,
    proxy: backend,
    fs: { allow: [".", engineBindings, moduleDocs, moduleLabels, demos] },
  },
  preview: {
    port: 4690,
    strictPort: true,
    headers: isolation,
    proxy: backend,
  },
});
