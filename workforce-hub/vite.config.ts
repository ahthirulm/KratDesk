/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import pkg from "./package.json" with { type: "json" };

export default defineConfig({
  base: "./", // relative asset paths: works from any S3 bucket prefix
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      // Self-hosted build: the UI talks to the server instead of IndexedDB.
      ...(process.env.VITE_BACKEND === "remote" ? [{ find: /^@\/data\/service$/, replacement: path.resolve(__dirname, "src/data/remote.ts") }] : []),
      { find: "@", replacement: path.resolve(__dirname, "src") },
    ],
  },
  test: { environment: "node", include: ["src/**/*.test.ts", "server/**/*.test.ts"] },
});
