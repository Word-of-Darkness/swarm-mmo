import { test as base } from "@playwright/test";

/**
 * Extended test fixture. We avoid navigating away between tests to prevent
 * excessive WebSocket reconnections that can overwhelm the in-memory SpacetimeDB.
 */
export const test = base;

export { expect, type Page } from "@playwright/test";
