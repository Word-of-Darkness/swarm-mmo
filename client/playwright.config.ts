import { defineConfig, devices } from "@playwright/test";

const TEST_VITE_PORT = 5174;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 1,
  workers: 1,
  reporter: "html",
  timeout: 60000,
  use: {
    baseURL: `http://localhost:${TEST_VITE_PORT}`,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    actionTimeout: 15000,
  },
  // The two projects do not overlap: `mobile-*.spec.ts` needs a touchscreen and a narrow
  // viewport, and everything else assumes a mouse and room for the whole top bar. Running
  // either set under the other project's device would only assert the wrong layout.
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      // `repro/` holds standalone reproductions of specific bugs, run by path while one is
      // being chased. They are not part of the suite: a reproduction is written to fail
      // until its bug is fixed, and one of them failing to even import took the whole run
      // down at collection time. The mobile project needs no equivalent, since its
      // `testMatch` already admits only `mobile-*.spec.ts`.
      testIgnore: [/mobile-.*\.spec\.ts/, "repro/**"],
    },
    {
      // A phone with `hasTouch`, so `page.touchscreen` fires real touch events. Without a
      // project like this the touch path had no coverage at all: Desktop Chrome never
      // dispatches a `touchstart`, so every gesture in GameCanvas went untested.
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: /mobile-.*\.spec\.ts/,
    },
  ],
  globalSetup: "./tests/global-setup.ts",
  globalTeardown: "./tests/global-teardown.ts",
});
