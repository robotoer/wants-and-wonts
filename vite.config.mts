/// <reference types="vitest/config" />
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The build, for "Report a problem" (src/feedback.ts): the commit's short hash in CI, "dev" locally.
  define: { __APP_VERSION__: JSON.stringify((process.env.GITHUB_SHA ?? "dev").slice(0, 7)) },
  input: {
    app: resolve(import.meta.dirname, "index.html"),
    worksheet: resolve(import.meta.dirname, "polyamory-agreements-worksheet/index.html"),
    therapists: resolve(import.meta.dirname, "for-therapists/index.html"),
    relationshipMenu: resolve(import.meta.dirname, "relationship-menu/index.html"),
    smorgasbord: resolve(import.meta.dirname, "relationship-anarchy-smorgasbord/index.html"),
    nonEscalator: resolve(import.meta.dirname, "non-escalator-relationship/index.html"),
    beyondEscalator: resolve(import.meta.dirname, "beyond-the-relationship-escalator/index.html"),
    defineTheRelationship: resolve(import.meta.dirname, "define-the-relationship/index.html"),
    boundaries: resolve(import.meta.dirname, "relationship-boundaries-list/index.html"),
    checkIn: resolve(import.meta.dirname, "relationship-check-in-questions/index.html"),
    printable: resolve(import.meta.dirname, "printable-relationship-menu/index.html"),
    friendship: resolve(import.meta.dirname, "friendship-menu/index.html"),
  },
  // The Worker serves this folder as static files (server/wrangler.toml, HO-1).
  build: { outDir: "build" },
  server: {
    // HO-2: the app calls the sync API on its own address. Locally that's this dev
    // server, passing /v1 on to the Worker (`cd server && yarn dev`, port 8787).
    proxy: { "/v1": "http://localhost:8787" },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/setupTests.ts"],
    include: ["src/**/*.test.{ts,tsx}", "shared/**/*.test.ts"],
  },
});
