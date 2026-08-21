import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

// The crawlable page is served by Express, not Vite - same reasoning as seo-pages.spec.ts.
const EXPRESS = "http://127.0.0.1:8081";

test.describe("Patch notes page", () => {
  test("renders at /patch-notes with one h1 and links from the footer", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/patch-notes`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html.match(/<h1>/g)?.length).toBe(1);
    expect(html).toContain('rel="canonical" href="https://www.swarm-mmo.com/patch-notes"');
    expect(html).toContain("<h2>");

    const home = await (await request.get(`${EXPRESS}/`)).text();
    expect(home).toContain('href="/patch-notes"');
  });

  test("renders localised at /de/patch-notes", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/de/patch-notes`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html.match(/<h1>/g)?.length).toBe(1);
    expect(html).toContain(
      'rel="canonical" href="https://www.swarm-mmo.com/de/patch-notes"',
    );
  });
});

test.describe("/api/patch-notes", () => {
  test("returns nothing new for a since at today", async ({ request }) => {
    const today = new Date().toISOString().slice(0, 10);
    const res = await request.get(`${EXPRESS}/api/patch-notes?since=${today}&lang=en`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.notes).toEqual([]);
    expect(typeof body.latest).toBe("string");
  });

  test("returns groups for an old since, localised", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/api/patch-notes?since=2000-01-01&lang=de`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.notes.length).toBeGreaterThan(0);
    expect(typeof body.notes[0].date).toBe("string");
    expect(typeof body.notes[0].label).toBe("string");
    expect(Array.isArray(body.notes[0].entries)).toBe(true);
    expect(body.notes[0].entries.length).toBeGreaterThan(0);
  });

  test("falls back to English for an unknown language", async ({ request }) => {
    const enRes = await request.get(`${EXPRESS}/api/patch-notes?since=2000-01-01&lang=en`);
    const xxRes = await request.get(`${EXPRESS}/api/patch-notes?since=2000-01-01&lang=xx`);
    const en = await enRes.json();
    const xx = await xxRes.json();
    expect(xx.notes[0].entries).toEqual(en.notes[0].entries);
  });
});

test.describe("Patch notes modal", () => {
  test("a fresh guest sees nothing", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    await expect(page.getByTestId("patch-notes-panel")).toBeHidden();
  });

  test("shows unseen notes once, then stays dismissed", async ({ page }) => {
    // The literal, not an import of PATCH_NOTES_SEEN_KEY: addInitScript serialises its
    // argument into the page, and pulling in src/constants.ts here would drag the client
    // bundle's imports into the Playwright process. Same reasoning as suppressTips.
    await page.addInitScript(() => localStorage.setItem("swarm_patch_notes_seen", "2000-01-01"));
    await enterGame(page, { freshIdentity: true });

    const panel = page.getByTestId("patch-notes-panel");
    await expect(panel).toBeVisible({ timeout: 10000 });
    const body = page.getByTestId("patch-notes-body");
    expect((await body.textContent())?.trim().length).toBeGreaterThan(20);

    await page.getByTestId("patch-notes-close").click();
    await expect(panel).toBeHidden();

    await page.reload();
    await expect(panel).toBeHidden();
  });
});
