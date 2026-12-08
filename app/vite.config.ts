import { fileURLToPath } from "node:url";
import process from "node:process";
import { defineConfig } from "vite";

const mainHtml = fileURLToPath(new URL("./index.html", import.meta.url));
const companionHtml = fileURLToPath(new URL("./companion.html", import.meta.url));

// Keep desktop development loopback-only; expose the dev server only for an explicit mobile host.
const devHost = process.env.TAURI_DEV_HOST ? "0.0.0.0" : "127.0.0.1";

export default defineConfig({
  clearScreen: false,
  server: { host: devHost, port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rollupOptions: { input: { main: mainHtml, companion: companionHtml } }
  }
});
