import { test, expect } from "./helpers/base-test";
import { CANONICAL_ORIGIN } from "../src/ssr/site";
import { alternatesFor, pathFor, sitemapPages, playHref, urlFor } from "../src/ssr/routes";
import { DEFAULT_LOCALE, LOCALES, htmlLang, localePath, ogLocale } from "../src/ssr/i18n/locales";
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

  test("the language switcher lists every locale, preselects the current one, and points at the same page", async ({
    request,
  }) => {
    for (const { locale, id } of ALL.slice(0, 4)) {
      const path = pathFor(locale, id);
      const html = await (await request.get(`${EXPRESS}${path}`)).text();
      const picker = html.match(/<select id="lang-select"[^>]*>(.*?)<\/select>/s)?.[1] ?? "";
      expect(picker, `${path} has no language picker`).not.toBe("");

      const options = [...picker.matchAll(/<option value="([^"]+)"[^>]*data-href="([^"]+)"([^>]*)>/g)];
      expect(options.length, `${path} does not list every locale`).toBe(LOCALES.length);

      for (const [, value, href, rest] of options) {
        // Each option carries its destination, so the markup works without the script.
        expect(href, `${path}: the ${value} option points at the wrong page`).toBe(
          pathFor(value as (typeof LOCALES)[number], id),
        );
        expect(rest.includes("selected"), `${path}: wrong option preselected`).toBe(
          value === locale,
        );
      }

      // Without the script the reader still gets a link to every other language.
      const fallback = html.match(/<noscript>(.*?)<\/noscript>/s)?.[1] ?? "";
      expect([...fallback.matchAll(/<a\b/g)].length, `${path} has no no-script fallback`).toBe(
        LOCALES.length - 1,
      );
    }
  });

  test("a browser's language decides which version an undecided reader gets", async ({
    request,
  }) => {
    // Only default-locale paths: a prefixed URL is already an explicit statement.
    for (const path of ["/", "/wiki", "/wiki/planets", "/leaderboard"]) {
      const res = await request.get(`${EXPRESS}${path}`, {
        headers: { "Accept-Language": "de-DE,de;q=0.9,en;q=0.8" },
        maxRedirects: 0,
      });
      expect(res.status(), `${path} should offer German to a German browser`).toBe(302);
      expect(res.headers()["location"]).toBe(localePath("de", path));
      // Both inputs, so no shared cache hands one reader's language to another.
      expect(res.headers()["vary"] ?? "").toContain("Accept-Language");
      expect(res.headers()["vary"] ?? "").toContain("Cookie");
    }
  });

  test("an explicit choice outranks the browser, in both directions", async ({ request }) => {
    // The switcher writes this cookie. Without it being honoured the switcher cannot work:
    // picking English with a German browser would be undone by the next request.
    const english = await request.get(`${EXPRESS}/wiki`, {
      headers: { "Accept-Language": "de-DE,de;q=0.9", Cookie: "swarm_lang=en" },
      maxRedirects: 0,
    });
    expect(english.status(), "a chosen English should not be redirected away").toBe(200);

    // And a reader who chose German is not sent back by an English browser, because a
    // German URL is never redirected at all.
    const german = await request.get(`${EXPRESS}/de/wiki`, {
      headers: { "Accept-Language": "en-US,en;q=0.9" },
      maxRedirects: 0,
    });
    expect(german.status(), "a German URL is an explicit request").toBe(200);
  });

  test("a redirected reader keeps their referral code", async ({ request }) => {
    // Invite links are shared as "/?ref=CODE". A language redirect that dropped the query
    // would cost the referrer their payout, silently and only for readers whose browser
    // asked for another language.
    const res = await request.get(`${EXPRESS}/?ref=K7QMX2`, {
      headers: { "Accept-Language": "de-DE,de;q=0.9" },
      maxRedirects: 0,
    });
    expect(res.status()).toBe(302);
    expect(res.headers()["location"]).toBe("/de/?ref=K7QMX2");

    // And it still reaches the play link on the page it lands on.
    const html = await (await request.get(`${EXPRESS}/de/?ref=K7QMX2`)).text();
    // "&amp;" because this is an attribute value: the separator between two query
    // parameters is escaped in HTML, and the browser unescapes it back to "&".
    expect(html, "the German landing page dropped the referral code").toContain(
      'class="play" href="/play?ref=K7QMX2&amp;lang=de"',
    );
  });

  test("a crawler is never redirected by language", async ({ request }) => {
    // Googlebot sends no Accept-Language. Redirecting it would put half the site behind a
    // header it does not send; the German pages are reached through hreflang instead.
    for (const path of ["/", "/wiki", "/wiki/planets", "/leaderboard"]) {
      const res = await request.get(`${EXPRESS}${path}`, { maxRedirects: 0 });
      expect(res.status(), `${path} redirected a request with no Accept-Language`).toBe(200);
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
