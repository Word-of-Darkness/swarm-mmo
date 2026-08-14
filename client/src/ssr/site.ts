// Site-wide constants for the server-rendered pages. Kept separate from the document
// shell so the shared components can reach them without importing the layout that renders
// them, which would be a cycle. Imported only by the Express server.
//
// No escaping helper lives here any more: the pages are Preact components and escape
// their text by construction. The few places that inject trusted markup go through
// components/Raw.tsx, which is greppable in a way a bypassed escapeHtml() was not.

/** Canonical origin. The apex 301s here, so every canonical signal points at www. */
export const CANONICAL_ORIGIN = "https://www.swarm-mmo.com";

/**
 * The hosts a crawler is allowed to index: the canonical one and the apex that redirects
 * to it. Derived from CANONICAL_ORIGIN so the two cannot disagree.
 *
 * Every other host runs the same image from the same commit -- the staging deploy on
 * railway.app, a Railway preview URL, localhost -- and an indexed copy of one of them is a
 * second site competing with the real pages for their own queries. server.ts turns a
 * non-match into `X-Robots-Tag: noindex, nofollow` and a robots.txt that disallows
 * everything.
 */
const CANONICAL_HOST = new URL(CANONICAL_ORIGIN).host;
export const INDEXABLE_HOSTS: ReadonlySet<string> = new Set([
  CANONICAL_HOST,
  CANONICAL_HOST.replace(/^www\./, ""),
]);

/**
 * Whether responses for this Host header may be indexed.
 *
 * Reads the Host header rather than an environment variable: staging and production differ
 * only in their env, and the one thing an env flag cannot cover is a host nobody
 * configured, which is exactly what a preview deploy is. A missing Host is not indexable.
 */
export function isIndexableHost(host: string | undefined): boolean {
  if (!host) return false;
  return INDEXABLE_HOSTS.has(host.toLowerCase().replace(/:\d+$/, ""));
}

// Where the game itself lives. Defined with the other shared constants because the
// SPA needs it too (it reads the path to decide whether to enter the game directly).
export { PLAY_PATH } from "../constants.js";

export const DISCORD_URL = "https://discord.gg/82mEuFVGdN";

/**
 * Share card. The ?v= suffix is a cache-buster: link-preview platforms cache by
 * image URL, so new art at the same path would keep showing the old card. Bump it
 * whenever public/og-image.jpg is regenerated, and keep it in sync with the
 * og:image tags in index.html.
 */
export const OG_IMAGE = `${CANONICAL_ORIGIN}/og-image.jpg?v=3`;
export const OG_IMAGE_ALT =
  "Swarm MMO battle: probe swarms from three players converging on a defended sun.";
