import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Emits sw.js with the list of built files, so a new deploy replaces the old cache. */
const serviceWorker = (): Plugin => ({
  name: "service-worker",
  apply: "build",
  generateBundle(_, bundle) {
    // The 3D scene is decoration; it isn't worth storing for offline use.
    const files = Object.keys(bundle).filter((f) => /\.(js|css|woff2)$/.test(f) && !/scene|latin-ext|vietnamese|extra/.test(f));
    const list = ["/index.html", "/icon.svg", "/manifest.webmanifest", ...files.map((f) => `/${f}`)];
    const version = createHash("sha1").update(list.join()).digest("hex").slice(0, 10);
    const source = readFileSync(new URL("./src/sw.js", import.meta.url), "utf8")
      .replace("__VERSION__", version)
      .replace('["__FILES__"]', JSON.stringify(list));
    this.emitFile({ type: "asset", fileName: "sw.js", source });
  },
});

export default defineConfig({
  plugins: [react(), serviceWorker()],
  build: { target: "es2022", chunkSizeWarningLimit: 800 },
});
