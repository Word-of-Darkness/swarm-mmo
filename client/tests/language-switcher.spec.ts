import { test, expect } from "./helpers/base-test";
import { LOCALES, DEFAULT_LOCALE } from "../src/ssr/i18n/locales";

/**
 * The switcher driven the way a reader drives it.
 *
 * i18n-routes.spec.ts asserts the markup and the server's negotiation over raw requests.
 * This drives the script: picking a language has to navigate *and* record the choice, and
 * the recording is what stops the Accept-Language redirect from undoing it on the next
 * request.
 *
 * The browser's language is set with Playwright's `locale`, which sets Accept-Language on
 * the context. setExtraHTTPHeaders is not equivalent - Chromium sends its own header and
 * the two do not reliably compose.
 */
const EXPRESS = "http://127.0.0.1:8081";

/** The second published locale, or nothing to test if there is only one. */
const OTHER = LOCALES.find((l) => l !== DEFAULT_LOCALE);

test.describe("the language switcher", () => {
  test.skip(!OTHER, "needs a second published locale");

  test("picking a language navigates and remembers the choice", async ({ page }) => {
    await page.goto(`${EXPRESS}/wiki`);
    await page.selectOption("#lang-select", OTHER!);
    await page.waitForURL(`${EXPRESS}/${OTHER}/wiki`);

    expect(await page.evaluate(() => document.documentElement.lang)).toBe(OTHER);
    const cookie = (await page.context().cookies()).find((c) => c.name === "swarm_lang");
    expect(cookie?.value, "the choice was not recorded").toBe(OTHER);
  });

  test("switching back returns to the same page, not to the front page", async ({ page }) => {
    await page.goto(`${EXPRESS}/${OTHER}/wiki/planets`);
    await page.selectOption("#lang-select", DEFAULT_LOCALE);
    await page.waitForURL(`${EXPRESS}/wiki/planets`);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe(DEFAULT_LOCALE);
  });
});

test.describe("a browser that asks for the second language", () => {
  test.skip(!OTHER, "needs a second published locale");
  // Set on the context, which is what puts it in Accept-Language.
  test.use({ locale: `${OTHER ?? "de"}-DE` });

  test("an undecided reader is sent there, and prefixed URLs are then left alone", async ({
    page,
  }) => {
    await page.goto(`${EXPRESS}/wiki`);
    await expect(page).toHaveURL(`${EXPRESS}/${OTHER}/wiki`);

    // No second hop: a prefixed URL is already an explicit statement.
    await page.goto(`${EXPRESS}/${OTHER}/wiki/planets`);
    await expect(page).toHaveURL(`${EXPRESS}/${OTHER}/wiki/planets`);
  });

  test("a reader who chose the default language keeps it", async ({ page, context }) => {
    // The conflict that matters: an explicit choice against a browser that wants the
    // other language. It has to fall the same way every time, or the site changes
    // language under the reader as they navigate.
    await context.addCookies([{ name: "swarm_lang", value: DEFAULT_LOCALE, url: EXPRESS }]);

    await page.goto(`${EXPRESS}/wiki`);
    await expect(page).toHaveURL(`${EXPRESS}/wiki`);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe(DEFAULT_LOCALE);
  });
});

test.describe("the choice carries into the game", () => {
  test.skip(!OTHER, "needs a second published locale");

  test("the game starts in the language chosen on the site", async ({ page, baseURL }) => {
    // The site links to /play with no ?lang= for the default locale, so the cookie is the
    // only thing carrying an explicit choice across.
    //
    // Set on the SPA's own origin. In production the site and the game share one, but the
    // harness runs Vite and Express on different ports, so a cookie written for Express is
    // invisible here.
    await page.context().addCookies([{ name: "swarm_lang", value: OTHER!, url: baseURL! }]);
    await page.goto("/");
    expect(await page.evaluate(() => document.documentElement.lang)).toBe(OTHER);
  });
});
