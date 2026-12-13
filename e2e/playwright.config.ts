import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:4173", ...devices["Desktop Chrome"] },
  webServer: { command: "node e2e/server.mjs", cwd: "..", url: "http://127.0.0.1:4173/health", reuseExistingServer: false, timeout: 20_000 },
});
