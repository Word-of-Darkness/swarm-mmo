import { test, expect } from "@playwright/test";

// The crawlable pages (/wiki, /leaderboard, /sitemap.xml) and the 404 handler are
// served by the Express server, not Vite. Hit Express directly so we exercise the
// real production path. The e2e harness runs Express on this fixed port.
const EXPRESS = "http://127.0.0.1:8081";

test.describe("SEO pages", () => {
  test("the landing page renders crawlable HTML with a route into the game", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/`);
    expect(res.status()).toBe(200);
    const html = await res.text();

    // The page the SPA used to occupy: a heading, prose, and the internal links that
    // point at the rest of the site.
    expect(html.match(/<h1>/g)?.length, "the landing page should have exactly one h1").toBe(1);
    expect(html).toContain('rel="canonical" href="https://www.swarm-mmo.com/"');
    expect(html).toContain("Free online space strategy game");
    expect(html).toContain('href="/wiki/getting-started"');
    expect(html).toContain('href="/leaderboard"');

    // Play goes to the app shell, never back to this page.
    expect(html).toContain('class="play" href="/play"');
    // And the scenes are wired to the shipped asset.
    expect(html).toContain('data-scene="frontline"');
    expect(html).toContain('<script src="/scene.js" defer></script>');
  });

  test("a referral code survives the hop from the landing page into the game", async ({ request }) => {
    // Invite links are shared as "/?ref=CODE" and the code is read by the SPA, which is
    // now one navigation away. Dropped codes mean unpaid referrals.
    const ok = await (await request.get(`${EXPRESS}/?ref=K7QMX2`)).text();
    expect(ok).toContain('href="/play?ref=K7QMX2"');

    // Junk is dropped rather than reflected into the markup. ("ref=" alone would match
    // every href= on the page.)
    const junk = await (await request.get(`${EXPRESS}/?ref=<script>`)).text();
    expect(junk).not.toContain("?ref=");
    expect(junk).not.toContain("<script>Play");
    expect(junk).toContain('class="play" href="/play"');
  });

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
