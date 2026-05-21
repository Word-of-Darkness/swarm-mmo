import { test as base } from "@playwright/test";

/**
 * Extended test fixture that ensures WebSocket connections are properly
 * cleaned up between tests to prevent connection exhaustion.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await use(page);
    // Explicitly disconnect SpacetimeDB and cancel reconnect timers before
    // the page/context closes. This ensures a clean WebSocket close handshake
    // and prevents TIME_WAIT accumulation from abrupt termination.
    await page.evaluate(() => {
      const cleanup = (window as unknown as { __cleanupSpacetimeDb?: () => void }).__cleanupSpacetimeDb;
      if (cleanup) cleanup();
    }).catch(() => {});
  },
});

export { expect, type Page } from "@playwright/test";
