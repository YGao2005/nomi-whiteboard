import { createHash } from "node:crypto";
import { defineConfig } from "@playwright/test";
import { loadDotEnv } from "./e2e/support/env";

loadDotEnv(import.meta.dirname);

const checkoutPort = (path: string): number =>
  4200 + (createHash("sha256").update(path).digest().readUInt16BE(0) % 800);

const port = Number(process.env.E2E_PORT ?? checkoutPort(import.meta.dirname));

const moduleSpecs = [
  "board-share",
  "lesson-camera",
  "lesson-controller",
  "lesson-facade",
  "lesson-gateway",
  "lesson-host",
  "lesson-input",
  "lesson-prompt",
  "lesson-slides",
  "lesson-speech",
  "lesson-stream",
  "lesson-wasm",
  "runtime",
  "tavus",
  "tavus-notice",
  "tavus-relay",
  "tavus-v2",
  "tavus-words",
  "ui-bind",
  "voice-barge",
  "voice-gate",
  "voice-prefetch",
  "voice-retry",
].map((name) => `${name}.spec.ts`);

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${port.toString()}`,
    viewport: { width: 1280, height: 800 },
    video: { mode: "on", size: { width: 1280, height: 800 } },
    trace: "retain-on-failure",
    launchOptions: {
      args: [
        "--enable-unsafe-swiftshader",
        "--use-angle=swiftshader",
        "--hide-scrollbars",
        "--mute-audio",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
        "--disable-backgrounding-occluded-windows",
      ],
    },
  },
  projects: [
    { name: "unit", testMatch: moduleSpecs, use: { video: "off" } },
    { name: "e2e", testIgnore: [...moduleSpecs, "hosted/**"] },
  ],
  webServer: {
    command: `pnpm exec vite --host 127.0.0.1 --port ${port.toString()} --strictPort`,
    url: `http://127.0.0.1:${port.toString()}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
