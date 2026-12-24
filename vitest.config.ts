import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@worker": path.resolve(__dirname, "./worker"),
      "@girnt/strategy-schema": path.resolve(__dirname, "./packages/strategy-schema/src/index.ts"),
      "@girnt/quant-engine": path.resolve(__dirname, "./packages/quant-engine/src/index.ts"),
      "@girnt/sdk": path.resolve(__dirname, "./packages/sdk/src/index.ts"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
