import { test, expect } from "./helpers/base-test";
import { PLAY_PATH } from "../src/ssr/site";
import { ANALYTICS_HOST_PATTERN, GA_MEASUREMENT_ID } from "../src/ssr/analytics";

/**
 * That the Google tag is wired into both shells, and that a run of this suite reports
 * nothing to it. The gate itself is unit-tested in src/analytics.test.ts; what can break
 * here is the wiring, either shell losing the snippet or gaining an unconditional
 * gtag.js tag next to it.
 *
 * The SSR pages come from Express at its fixed port; the SPA shell comes through Vite at
 * baseURL, since only Vite applies the plugin that injects the tag.
 */
const EXPRESS = "http://127.0.0.1:8081";
const ANALYTICS_HOSTS = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com/;

test.describe("Google Analytics", () => {
  test("both shells carry the gated tag and nothing else", async ({ request }) => {
    for (const [name, url] of [
      ["the SSR shell", `${EXPRESS}/wiki`],
      ["the SPA shell", PLAY_PATH],
    ] as const) {
      const html = await (await request.get(url)).text();
      expect(html, `${name} lost the Google tag`).toContain(GA_MEASUREMENT_ID);
      expect(html, `${name} no longer gates the tag on the hostname`).toContain(
        ANALYTICS_HOST_PATTERN,
      );
      // A src= tag in the markup fires regardless of the gate, which is the bug this
      // whole arrangement exists to prevent.
      expect(html, `${name} loads gtag.js unconditionally`).not.toMatch(
        /<script[^>]*googletagmanager\.com/,
      );
    }
  });

  test("a local page load sends no hits", async ({ page }) => {
    const hits: string[] = [];
    page.on("request", (req) => {
      if (ANALYTICS_HOSTS.test(req.url())) hits.push(req.url());
    });

    await page.goto("/wiki");
    await expect(page.locator("h1")).toBeVisible();

    expect(hits, "analytics traffic left a localhost page load").toEqual([]);
  });
});
