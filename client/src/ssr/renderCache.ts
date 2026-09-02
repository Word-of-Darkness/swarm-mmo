// Process-lifetime memo for the server-rendered pages.
//
// These pages are built from content checked into the repo, so a given key renders the same
// bytes until a deploy replaces the process. That is why there is no TTL and nothing to
// invalidate: `HTML_CACHE_CONTROL` in http.ts governs what caches downstream do, while this
// only stops the same string being rebuilt for every reader. `/patch-notes` was the worst of
// them, laying out 92 entries of prose on every hit, in each of six locales.
//
// The leaderboard deliberately does NOT use this: its body depends on live rows, so it keeps
// its own TTL'd cache and single-flight in leaderboard.ts.

/**
 * A memo for one router's pages.
 *
 * Only ever call it with keys from a fixed set — a locale, a slug that has already been
 * resolved against the content. Every router here rejects an unknown slug with `next()`
 * before it renders, so nothing a reader types can reach this and grow the map.
 *
 * The CSP nonce is deliberately not part of what is stored. `sendHtml` injects it per
 * request, after this has returned, so two readers of the same cached page still get
 * different nonces.
 */
export function createRenderCache(): (key: string, render: () => string) => string {
  const cache = new Map<string, string>();
  return (key, render) => {
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const html = render();
    cache.set(key, html);
    return html;
  };
}
