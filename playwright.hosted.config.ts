import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e/hosted",
  outputDir: "test-results/hosted",
  timeout: 300_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [["list"]],
  use: { viewport: { width: 1280, height: 800 } },
});
