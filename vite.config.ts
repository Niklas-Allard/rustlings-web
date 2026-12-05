import { defineConfig } from "vite";

const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  base: "./",
  // unkernel finds unkernel.wasm with new URL("./unkernel.wasm", import.meta.url):
  // keep it out of dependency pre-bundling so that the URL stays valid in dev.
  optimizeDeps: { exclude: ["unkernel"] },
  build: { target: "es2023", chunkSizeWarningLimit: 4000 },
  server: { headers: isolation },
  preview: { headers: isolation },
});
