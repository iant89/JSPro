/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages serves the site from https://<user>.github.io/JSPro/ (case-sensitive).
const PAGES_BASE = "/JSPro/";

export default defineConfig(({ command, isPreview }) => ({
  // Dev server uses "/"; production builds and `vite preview` use the Pages base.
  base: command === "build" || isPreview === true ? PAGES_BASE : "/",
  plugins: [react()],
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/unit/**/*.test.{ts,tsx}", "tests/integration/**/*.test.{ts,tsx}"],
    css: { modules: { classNameStrategy: "non-scoped" } },
    restoreMocks: true,
  },
}));
