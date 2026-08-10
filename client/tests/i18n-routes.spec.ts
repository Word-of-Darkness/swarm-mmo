import { test, expect } from "./helpers/base-test";
import { CANONICAL_ORIGIN } from "../src/ssr/site";
import { alternatesFor, pathFor, sitemapPages, playHref, urlFor } from "../src/ssr/routes";
import { DEFAULT_LOCALE, LOCALES, htmlLang, ogLocale } from "../src/ssr/i18n/locales";
import { CONTENT } from "../src/ssr/content/index";

/**
 * The locale plumbing, asserted while only English is published.
 *
 * Every assertion here is driven off LOCALES and the routing helpers rather than a
 * hand-written list, so publishing a locale widens the coverage instead of leaving these
 * tests quietly checking English only. That is the point: the infrastructure has to be
 * provably a parameter now, not the day somebody needs it.
 */
const EXPRESS = "http://127.0.0.1:8081";

/** Every page, in every published locale. */
const ALL = sitemapPages();

test.describe("locale routing", () => {
  test("every page in every locale declares its own language and canonical", async ({
    request,
  }) => {
    for (const { locale, id } of ALL) {
      const path = pathFor(locale, id);
      const res = await request.get(`${EXPRESS}${path}`, { maxRedirects: 0 });
      expect(res.status(), `${path} did not render`).toBe(200);
      const html = await res.text();

      expect(html, `${path} has the wrong <html lang>`).toContain(`<html lang="${htmlLang(locale)}">`);
      expect(html, `${path} has the wrong og:locale`).toContain(
        `<meta property="og:locale" content="${ogLocale(locale)}"`,
      );
      expect(html, `${path} has the wrong canonical`).toContain(
        `rel="canonical" href="${urlFor(locale, id)}"`,
      );
    }
  });

  test("every page advertises one alternate per locale plus x-default", async ({ request }) => {
    const expected = new Set([...LOCALES.map(htmlLang), "x-default"]);

    for (const { locale, id } of ALL) {
      const path = pathFor(locale, id);
      const html = await (await request.get(`${EXPRESS}${path}`)).text();
      const found = new Set(
        [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)"/g)].map((m) => m[1]),
      );
      expect(found, `${path} advertises the wrong set of languages`).toEqual(expected);
    }
  });

  test("every alternate URL a page advertises actually resolves", async ({ request }) => {
    // The failure this catches is a locale translating a slug without the routing table
    // following: the page still renders, and quietly tells crawlers about a 404.
    const hrefs = new Set(ALL.flatMap(({ id }) => alternatesFor(id).map((a) => a.href)));

    for (const href of hrefs) {
      expect(href.startsWith(CANONICAL_ORIGIN), `${href} is not on the canonical origin`).toBe(true);
      const path = href.slice(CANONICAL_ORIGIN.length);
      const res = await request.get(`${EXPRESS}${path}`, { maxRedirects: 0 });
      expect(res.status(), `an alternate points at ${path}, which does not resolve`).toBe(200);
    }
  });

  test("the sitemap carries the same alternates the pages do", async ({ request }) => {
    const xml = await (await request.get(`${EXPRESS}/sitemap.xml`)).text();
    for (const { locale, id } of ALL) {
      const url = urlFor(locale, id);
      expect(xml, `the sitemap is missing ${url}`).toContain(`<loc>${url}</loc>`);
    }
    for (const alt of alternatesFor({ kind: "wiki-hub" })) {
      expect(xml).toContain(`hreflang="${alt.hreflang}" href="${alt.href}"`);
    }
  });

  test("an unpublished locale prefix 404s rather than serving English", async ({ request }) => {
    // The important one. A prefix that silently fell through to the English page would put
    // duplicate content on two URLs, and would look like a working translation to a reader.
    for (const path of ["/zz", "/zz/", "/zz/wiki", "/zz/wiki/planets", "/zz/leaderboard"]) {
      const res = await request.get(`${EXPRESS}${path}`, { maxRedirects: 0 });
      expect(res.status(), `${path} should not resolve`).toBe(404);
    }

    // A locale that exists in neither LOCALES nor the content directory, spelled the way a
    // real one would be, so this keeps meaning something once a second locale ships.
    const unpublished = ["de", "fr"].filter((l) => !(LOCALES as readonly string[]).includes(l));
    for (const l of unpublished) {
      const res = await request.get(`${EXPRESS}/${l}/wiki`, { maxRedirects: 0 });
      expect(res.status(), `/${l}/wiki should not resolve while ${l} is unpublished`).toBe(404);
    }
  });

  test("the default locale has exactly one URL per page", async ({ request }) => {
    // English is served at the root, so /en/... would be a second URL for the same content.
    // 301 rather than 404: a hand-typed /en/wiki is a reasonable guess and should land.
    for (const [from, to] of [
      [`/${DEFAULT_LOCALE}`, "/"],
      [`/${DEFAULT_LOCALE}/`, "/"],
      [`/${DEFAULT_LOCALE}/wiki`, "/wiki"],
      [`/${DEFAULT_LOCALE}/wiki/planets`, "/wiki/planets"],
    ]) {
      const res = await request.get(`${EXPRESS}${from}`, { maxRedirects: 0 });
      expect(res.status(), `${from} should redirect`).toBe(301);
      expect(res.headers()["location"], `${from} redirects to the wrong place`).toBe(to);
    }
  });

  test("the language switcher lists every published locale and marks the current one", async ({
    request,
  }) => {
    for (const { locale, id } of ALL.slice(0, 4)) {
      const html = await (await request.get(`${EXPRESS}${pathFor(locale, id)}`)).text();
      const nav = html.match(/<nav class="lang"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
      expect(nav, "the switcher is missing").not.toBe("");

      // One entry per locale, and the current one is inert rather than a link to itself.
      const entries = [...nav.matchAll(/<(a|span)\b/g)].length;
      expect(entries, "the switcher does not list every locale").toBe(LOCALES.length);
      expect(nav, "the current locale should not link to itself").toContain(
        `<span class="cur" lang="${htmlLang(locale)}">`,
      );
    }
  });

  test("the Play link carries the reader's language into the game", async ({ request }) => {
    for (const locale of LOCALES) {
      const html = await (await request.get(`${EXPRESS}${pathFor(locale, { kind: "landing" })}`)).text();
      expect(html, `the landing page in ${locale} links into the game wrongly`).toContain(
        `class="play" href="${playHref(locale)}"`,
      );
    }

    // English adds no parameter, so the link is byte-identical to the one that shipped
    // before locales existed.
    expect(playHref(DEFAULT_LOCALE)).toBe("/play");
  });

  test("a referral code survives alongside the language", async ({ request }) => {
    const html = await (await request.get(`${EXPRESS}/?ref=K7QMX2`)).text();
    expect(html, "the referral code was dropped").toContain('class="play" href="/play?ref=K7QMX2"');
  });
});

test.describe("wiki structure", () => {
  test("the article layout keeps the lead adjacent to the heading", async ({ page }) => {
    // `h1+p.lead` is the only sibling-sensitive rule in the stylesheet, and the raw-HTML
    // wrapper the renderer puts around article bodies sits right next to it.
    for (const locale of LOCALES) {
      const withLead = CONTENT[locale].wiki.find((p) => p.lead);
      if (!withLead) continue;
      const path = pathFor(locale, { kind: "wiki-article", page: withLead.page });
      await page.goto(`${EXPRESS}${path}`);
      await expect(page.locator("main > h1 + p.lead")).toHaveCount(1);
    }
  });
});
