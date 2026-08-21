// Guards on the locale data itself, the things the type system cannot state.
//
// Most of "a locale is complete" is enforced by Record<Locale, ...> and by typing each
// catalogue as Messages, which are compile errors. What is left is structural: that the
// Records really have an entry per locale at runtime, that every locale describes the same
// set of pages (hreflang pairs on that, so a missing page means an alternate pointing at a
// 404), and that slugs are usable in a URL.
import { describe, expect, it } from "vitest";

import { CONTENT } from "../content/index.js";
import { MESSAGES } from "./messages.js";
import { LOCALES, DEFAULT_LOCALE, LOCALE_NAME, bcp47, htmlLang, ogLocale } from "./locales.js";
import { render404 } from "../pages/NotFound.js";

/** Every leaf path in an object, as "a.b.c", so a diff names the missing key. */
function keyPaths(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([k, v]) => keyPaths(v, prefix ? `${prefix}.${k}` : k));
}

describe("every published locale is actually published", () => {
  it.each(LOCALES)("%s has a message catalogue and page content", (locale) => {
    // Runtime, not just the type: a Record can be satisfied by a cast, and this is the
    // assertion that a locale added to LOCALES was wired up rather than declared.
    expect(Object.keys(MESSAGES)).toContain(locale);
    expect(Object.keys(CONTENT)).toContain(locale);
    expect(LOCALE_NAME[locale]).toBeTruthy();
    expect(htmlLang(locale)).toBeTruthy();
    expect(ogLocale(locale)).toBeTruthy();
    // Throws on an unknown tag, which is the cheapest check that BCP47 maps to something real.
    expect(() => new Intl.NumberFormat(bcp47(locale))).not.toThrow();
  });

  it.each(LOCALES)("%s's catalogue has exactly the English key set", (locale) => {
    const expected = keyPaths(MESSAGES[DEFAULT_LOCALE]).sort();
    const actual = keyPaths(MESSAGES[locale]).sort();
    expect(actual.filter((k) => !expected.includes(k)), "keys this locale invented").toEqual([]);
    expect(expected.filter((k) => !actual.includes(k)), "keys this locale is missing").toEqual([]);
  });

  it.each(LOCALES)("%s describes the same wiki pages as English", (locale) => {
    // hreflang alternates pair on the page id, so a locale missing one would advertise an
    // alternate URL that resolves to a 404.
    const expected = CONTENT[DEFAULT_LOCALE].wiki.map((p) => p.page).sort();
    const actual = CONTENT[locale].wiki.map((p) => p.page).sort();
    expect(actual).toEqual(expected);
  });

  it.each(LOCALES)("%s has slugs that can be put in a URL", (locale) => {
    const slugs = CONTENT[locale].wiki.map((p) => p.slug);
    expect(new Set(slugs).size, "duplicate slug").toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9-]+$/);
  });

  it.each(LOCALES)("%s describes the same genre pages as English", (locale) => {
    // Same reason as the wiki above: hreflang alternates pair on the page id, so a locale
    // missing one advertises an alternate URL that resolves to a 404.
    const expected = CONTENT[DEFAULT_LOCALE].genre.map((p) => p.page).sort();
    const actual = CONTENT[locale].genre.map((p) => p.page).sort();
    expect(actual).toEqual(expected);
  });

  it.each(LOCALES)("%s has a genre segment and slugs that can be put in a URL", (locale) => {
    // The genre pages translate their first URL segment as well as their slugs, so the
    // segment needs the same check the slugs get. A segment with a slash or a space in it
    // would build routes that never match.
    expect(CONTENT[locale].genreHub.segment).toMatch(/^[a-z0-9-]+$/);

    const slugs = CONTENT[locale].genre.map((p) => p.slug);
    expect(new Set(slugs).size, "duplicate slug").toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9-]+$/);
  });

  it.each(LOCALES)("%s has patch notes content", (locale) => {
    const { title, description, heading, lead } = CONTENT[locale].patchNotes;
    expect(title).toBeTruthy();
    expect(description).toBeTruthy();
    expect(heading).toBeTruthy();
    expect(lead).toBeTruthy();
  });

  it.each(LOCALES)("%s points its genre pages at wiki pages that exist", (locale) => {
    // wikiLinks name page ids, and a typo would render as nothing rather than as a broken
    // link, so it would never be noticed.
    const pages = new Set(CONTENT[locale].wiki.map((p) => p.page));
    for (const article of CONTENT[locale].genre) {
      for (const id of article.wikiLinks) {
        expect(pages, `${article.page} links to the wiki page "${id}", which does not exist`).toContain(id);
      }
    }
  });
});

describe("the inline stylesheet survives rendering", () => {
  it("keeps CSS that would break if it were escaped", () => {
    // <style> content is injected, not passed as a child. As a child Preact escapes quotes,
    // which turns `content:" \2212"` into `content:&quot; \2212&quot;`: the rule stops
    // applying, the open/closed marker on the FAQ disappears, and nothing else fails.
    const html = render404();
    expect(html).toContain('content:" \\2212"');
    expect(html).toContain(".facts>div");
  });
});
