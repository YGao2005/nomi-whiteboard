import { defineConfig } from "@playwright/test";
import { loadDotEnv } from "./e2e/support/env";

loadDotEnv(import.meta.dirname);

const base = process.env["S6_BASE"] ?? "https://ygao2005.github.io/nomi-whiteboard/";

export default defineConfig({
  testDir: "e2e/s6",
  outputDir: "test-results/s6-hosted",
  timeout: 300_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: base.endsWith("/") ? base : `${base}/`, viewport: { width: 1280, height: 800 } },
});
