import { fileURLToPath } from "node:url";
import process from "node:process";
import { defineConfig } from "vite";

const mainHtml = fileURLToPath(new URL("./index.html", import.meta.url));
const companionHtml = fileURLToPath(new URL("./companion.html", import.meta.url));

// Tauri provides the device-reachable host during mobile development.
const devHost = process.env.TAURI_DEV_HOST;

export default defineConfig({
  clearScreen: false,
  server: {
    host: devHost || "127.0.0.1",
    port: 1420,
    strictPort: true,
    hmr: devHost
      ? {
          protocol: "ws",
          host: devHost,
          port: 1421,
        }
      : undefined,
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rollupOptions: { input: { main: mainHtml, companion: companionHtml } }
  }
});
