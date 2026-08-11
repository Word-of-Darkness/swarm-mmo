import { describe, it, expect } from "vitest";
import { ANALYTICS_INLINE, GA_MEASUREMENT_ID } from "./ssr/analytics";

/**
 * The host gate on the Google tag. An e2e run walks the whole site on localhost, and
 * before the gate existed those pageviews landed in the live property; the point of these
 * tests is that a rewrite of the snippet cannot quietly re-open that.
 *
 * The snippet is browser source, not a module, so it runs here inside a fake window. The
 * `with` block is what makes bare `dataLayer` and `location` resolve to that fake, exactly
 * as they resolve to the real global object in a page.
 */
function runSnippet(hostname: string) {
  const loaded: string[] = [];
  const win: Record<string, unknown> = {
    location: { hostname },
    document: {
      createElement: () => ({ async: false, src: "" }),
      head: { appendChild: (el: { src: string }) => loaded.push(el.src) },
    },
  };
  win.window = win;
  new Function("window", `with (window) {\n${ANALYTICS_INLINE}\n}`)(win);
  return { loaded, dataLayer: (win.dataLayer as unknown[]) ?? [] };
}

describe("the Google tag host gate", () => {
  for (const hostname of ["www.swarm-mmo.com", "swarm-mmo.com"]) {
    it(`loads gtag.js and configures the property on ${hostname}`, () => {
      const { loaded, dataLayer } = runSnippet(hostname);
      expect(loaded).toEqual([
        `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`,
      ]);
      expect(dataLayer.length).toBe(2);
    });
  }

  for (const hostname of [
    "localhost",
    "127.0.0.1",
    // A domain that merely ends in the same letters, and one that merely contains it.
    "notswarm-mmo.com",
    "swarm-mmo.com.evil.test",
    "preview.vercel.app",
  ]) {
    it(`stays off on ${hostname}`, () => {
      const { loaded, dataLayer } = runSnippet(hostname);
      expect(loaded).toEqual([]);
      expect(dataLayer).toEqual([]);
    });
  }

  it("still defines gtag when off, so call sites do not throw", () => {
    const win: Record<string, unknown> = {
      location: { hostname: "localhost" },
      document: { createElement: () => ({}), head: { appendChild: () => {} } },
    };
    win.window = win;
    new Function("window", `with (window) {\n${ANALYTICS_INLINE}\n}`)(win);
    expect(typeof win.gtag).toBe("function");
    (win.gtag as (...a: unknown[]) => void)("event", "test");
    expect((win.dataLayer as unknown[]).length).toBe(1);
  });
});
