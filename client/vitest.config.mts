import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@messages": path.resolve(import.meta.dirname, "messages"),
      "@devdigest/shared": path.resolve(import.meta.dirname, "src/vendor/shared"),
      "@devdigest/ui": path.resolve(import.meta.dirname, "src/vendor/ui"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
