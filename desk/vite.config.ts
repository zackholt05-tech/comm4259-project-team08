/// <reference types="vitest/config" />
/**
 * Vite build for KARG Alpha: a static single-page app. `npm run stage`
 * writes the whitelisted snapshot to public/data/ before dev or build, so the
 * production output is plain files (no server, no Python, no live calls).
 * Source maps stay off so the bundle never carries local source paths.
 */
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  preview: { port: 4173, strictPort: true },
  build: { outDir: "dist", sourcemap: false, target: "es2022", assetsInlineLimit: 0 },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
