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
  test("returns nothing new for a since at the latest note", async ({ request }) => {
    const probe = await (await request.get(`${EXPRESS}/api/patch-notes?lang=en`)).json();
    const res = await request.get(
      `${EXPRESS}/api/patch-notes?since=${encodeURIComponent(probe.latest)}&lang=en`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.notes).toEqual([]);
    expect(typeof body.latest).toBe("string");
  });

  test("returns a note written moments after the since cutoff", async ({ request }) => {
    // Cutoffs are moments, not days: a note that shipped while the reader's marker already
    // sat on the same day must still show, so one second before the latest note is enough.
    const probe = await (await request.get(`${EXPRESS}/api/patch-notes?lang=en`)).json();
    const justBefore = new Date(Date.parse(probe.latest) - 1000).toISOString();
    const res = await request.get(
      `${EXPRESS}/api/patch-notes?since=${encodeURIComponent(justBefore)}&lang=en`,
    );
    const body = await res.json();
    expect(body.notes.length).toBe(1);
    expect(body.notes[0].entries.length).toBe(1);
  });

  test("returns day groups for an old since, localised", async ({ request }) => {
    const res = await request.get(
      `${EXPRESS}/api/patch-notes?since=2000-01-01T00:00:00Z&lang=de`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.notes.length).toBeGreaterThan(0);
    expect(typeof body.notes[0].date).toBe("string");
    expect(typeof body.notes[0].label).toBe("string");
    expect(Array.isArray(body.notes[0].entries)).toBe(true);
    expect(body.notes[0].entries.length).toBeGreaterThan(0);
  });

  test("falls back to English for an unknown language", async ({ request }) => {
    const enRes = await request.get(
      `${EXPRESS}/api/patch-notes?since=2000-01-01T00:00:00Z&lang=en`,
    );
    const xxRes = await request.get(
      `${EXPRESS}/api/patch-notes?since=2000-01-01T00:00:00Z&lang=xx`,
    );
    const en = await enRes.json();
    const xx = await xxRes.json();
    expect(xx.notes[0].entries).toEqual(en.notes[0].entries);
  });
});

test.describe("Patch notes modal", () => {
  test("a fresh guest sees nothing and is stamped up to date", async ({ page, request }) => {
    await enterGame(page, { freshIdentity: true, showPatchNotes: true });
    await expect(page.getByTestId("patch-notes-panel")).toBeHidden();

    // A brand-new account's last_active is now, newer than every note, so nothing shows and
    // the marker lands on the latest note: the first modal this player ever sees is the
    // next real release.
    const probe = await (await request.get(`${EXPRESS}/api/patch-notes?lang=en`)).json();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("swarm_patch_notes_seen")))
      .toBe(probe.latest);
  });

  test("shows unseen notes once, then stays dismissed", async ({ page }) => {
    // The literal, not an import of PATCH_NOTES_SEEN_KEY: addInitScript serialises its
    // argument into the page, and pulling in src/constants.ts here would drag the client
    // bundle's imports into the Playwright process. Same reasoning as suppressTips.
    //
    // Seeded only while absent: an init script re-runs on every navigation, so seeding
    // unconditionally would clobber the marker the dismissal writes and the reload below
    // would re-show the modal.
    await page.addInitScript(() => {
      if (!localStorage.getItem("swarm_patch_notes_seen")) {
        localStorage.setItem("swarm_patch_notes_seen", "2000-01-01T00:00:00.000Z");
      }
    });
    await enterGame(page, { freshIdentity: true, showPatchNotes: true });

    const panel = page.getByTestId("patch-notes-panel");
    await expect(panel).toBeVisible({ timeout: 10000 });
    const body = page.getByTestId("patch-notes-body");
    expect((await body.textContent())?.trim().length).toBeGreaterThan(20);

    await page.getByTestId("patch-notes-close").click();
    await expect(panel).toBeHidden();

    await page.reload();
    await expect(panel).toBeHidden();
  });

  test("a note written after the marker still shows, even on the same day", async ({
    page,
    request,
  }) => {
    // The state a player is left in when a note ships later on a day they already read:
    // their marker sits one second before the newest note.
    const probe = await (await request.get(`${EXPRESS}/api/patch-notes?lang=en`)).json();
    // Seeded only while absent, for the same reason as above: the reload must see the
    // dismissal's marker, not this one again.
    await page.addInitScript((marker) => {
      if (!localStorage.getItem("swarm_patch_notes_seen")) {
        localStorage.setItem("swarm_patch_notes_seen", marker);
      }
    }, new Date(Date.parse(probe.latest) - 1000).toISOString());
    await enterGame(page, { freshIdentity: true, showPatchNotes: true });

    const panel = page.getByTestId("patch-notes-panel");
    await expect(panel).toBeVisible({ timeout: 10000 });

    await page.getByTestId("patch-notes-close").click();
    await expect(panel).toBeHidden();
    await page.reload();
    await expect(panel).toBeHidden();
  });
});
