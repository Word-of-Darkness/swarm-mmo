// Shared response helpers for the server-rendered pages.
import type express from "express";

/**
 * Cache policy for a server-rendered page.
 *
 * These pages are built from content checked into the repo, so between two deploys the
 * bytes for a given URL do not change. They were being sent with no `Cache-Control` at
 * all, which leaves every cache guessing and most of them refetching.
 *
 * Five minutes is short enough that a deploy is picked up promptly without a purge, and
 * `stale-while-revalidate` lets a shared cache keep answering from the stale copy while it
 * refreshes in the background, so the TTL expiring is never something a reader waits for.
 *
 * Note this buys the most on the locale-prefixed URLs. `preferBrowserLanguage` puts
 * `Vary: Accept-Language, Cookie` on the unprefixed default-locale paths, which a shared
 * cache can honour but rarely gets a hit on.
 */
export const HTML_CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=3600";

/** Send a rendered page with the standard cache policy. */
export function sendHtml(res: express.Response, html: string): void {
  res.setHeader("Cache-Control", HTML_CACHE_CONTROL);
  res.type("html").send(html);
}
