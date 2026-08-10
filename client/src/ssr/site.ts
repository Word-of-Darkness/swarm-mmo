// Site-wide constants and helpers for the server-rendered pages. Split out of
// layout.ts so the shared components can reach them without importing the layout
// that renders them (which would be a cycle). Imported only by the Express server,
// so this must avoid Node globals to keep typechecking under the app tsconfig.

/** Canonical origin. The apex 301s here, so every canonical signal points at www. */
export const CANONICAL_ORIGIN = "https://www.swarm-mmo.com";

// Where the game itself lives. Defined with the other shared constants because the
// SPA needs it too (it reads the path to decide whether to enter the game directly).
export { PLAY_PATH } from "../constants.js";

export const DISCORD_URL = "https://discord.gg/82mEuFVGdN";

/**
 * Share card. The ?v= suffix is a cache-buster: link-preview platforms cache by
 * image URL, so new art at the same path would keep showing the old card. Bump it
 * whenever public/og-image.png is regenerated, and keep it in sync with the
 * og:image tags in index.html.
 */
export const OG_IMAGE = `${CANONICAL_ORIGIN}/og-image.png?v=2`;
export const OG_IMAGE_ALT =
  "Swarm MMO battle: probe swarms from three players converging on a defended sun.";

/** Escape untrusted text (e.g. player/clan names) for safe HTML interpolation. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
