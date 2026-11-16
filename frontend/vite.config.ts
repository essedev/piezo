import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// SharedArrayBuffer (UI to audio thread) needs a cross-origin isolated page.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// The backend sits behind Vite, so the page, the API and the session cookie share one origin.
// 127.0.0.1, not localhost: Node may resolve localhost to ::1, where uvicorn does not listen.
const backend = {
  "/api": "http://127.0.0.1:4691",
  "/ws": { target: "ws://127.0.0.1:4691", ws: true },
};

const engineBindings = fileURLToPath(new URL("../engine/bindings/js", import.meta.url));
const moduleDocs = fileURLToPath(new URL("../engine/modules/docs", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@engine": engineBindings, "@module-docs": moduleDocs },
  },
  server: {
    port: 4690,
    strictPort: true,
    headers: isolation,
    proxy: backend,
    fs: { allow: [".", engineBindings, moduleDocs] },
  },
  preview: {
    port: 4690,
    strictPort: true,
    headers: isolation,
    proxy: backend,
  },
});
