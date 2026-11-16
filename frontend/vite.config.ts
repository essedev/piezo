import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// SharedArrayBuffer (UI to audio thread) needs a cross-origin isolated page.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

const engineBindings = fileURLToPath(new URL("../engine/bindings/js", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@engine": engineBindings },
  },
  server: {
    port: 4690,
    strictPort: true,
    headers: isolation,
    fs: { allow: [".", engineBindings] },
  },
  preview: {
    port: 4690,
    strictPort: true,
    headers: isolation,
  },
});
