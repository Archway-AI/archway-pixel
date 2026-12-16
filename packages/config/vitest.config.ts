import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@archwayai/cmp": resolve(import.meta.dirname, "../cmp/src/index.ts"),
      "@archwayai/pixel/shopify": resolve(import.meta.dirname, "../pixel/src/shopify/index.ts"),
      "@archwayai/pixel": resolve(import.meta.dirname, "../pixel/src/index.ts"),
    },
  },
  test: { environment: "jsdom", include: ["test/**/*.test.ts"] },
});
