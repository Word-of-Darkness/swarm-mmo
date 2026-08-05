import { test, expect } from "@playwright/test";

// The crawlable pages (/wiki, /leaderboard, /sitemap.xml) and the 404 handler are
// served by the Express server, not Vite. Hit Express directly so we exercise the
// real production path. The e2e harness runs Express on this fixed port.
const EXPRESS = "http://127.0.0.1:8081";

test.describe("SEO pages", () => {
  test("wiki hub renders and links sub-pages", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/wiki`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain("Swarm MMO Wiki");
    expect(html).toContain('href="/wiki/planets"');
    expect(html).toContain('rel="canonical" href="https://www.swarm-mmo.com/wiki"');
  });

  test("wiki sub-page renders with a www canonical", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/wiki/planets`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain("<h1>Planets</h1>");
    expect(html).toContain('rel="canonical" href="https://www.swarm-mmo.com/wiki/planets"');
  });

  test("unknown wiki slug returns 404", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/wiki/does-not-exist`, { maxRedirects: 0 });
    expect(res.status()).toBe(404);
  });

  test("leaderboard renders tables", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/leaderboard`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain("Swarm MMO Leaderboard");
    expect(html).toContain("Top Players");
    expect(html).toContain("Top Clans");
  });

  test("sitemap lists homepage, leaderboard, and wiki URLs on the www host", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/sitemap.xml`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("xml");
    const xml = await res.text();
    expect(xml).toContain("<loc>https://www.swarm-mmo.com/</loc>");
    expect(xml).toContain("<loc>https://www.swarm-mmo.com/leaderboard</loc>");
    expect(xml).toContain("<loc>https://www.swarm-mmo.com/wiki</loc>");
    expect(xml).toContain("<loc>https://www.swarm-mmo.com/wiki/controls</loc>");
    // The stale apex host must be gone.
    expect(xml).not.toContain("<loc>https://swarm-mmo.com");
  });

  test("unknown path returns a real 404 (no soft-404)", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/this-path-does-not-exist-xyz`, { maxRedirects: 0 });
    expect(res.status()).toBe(404);
    const html = await res.text();
    expect(html).toContain("Lost in deep space");
  });
});
