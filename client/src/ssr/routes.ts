// Where every page lives, in every locale.
//
// One function builds the path, and the canonical URL, the hreflang alternates, the
// sitemap and the language switcher all call it. That is what stops a translated slug from
// making the switcher point somewhere the <head> does not.
//
// JSX-free on purpose: the Playwright specs drive their assertions off sitemapPages() and
// pathFor(), and they are transpiled by Playwright's own toolchain, which does not know
// about the Preact JSX runtime. Do not import a .tsx module here.
import { CONTENT } from "./content/index.js";
import { DEFAULT_LOCALE, LOCALES, htmlLang, localePath, type Locale } from "./i18n/locales.js";
import { CANONICAL_ORIGIN, PLAY_PATH } from "./site.js";

/**
 * A page, identified by what it is rather than by its URL. Two locales' versions of the
 * same page share a PageId even when their slugs differ, which is what hreflang pairs on.
 */
export type PageId =
  | { kind: "landing" }
  | { kind: "wiki-hub" }
  | { kind: "wiki-article"; page: string }
  | { kind: "genre-hub" }
  | { kind: "genre-article"; page: string }
  | { kind: "leaderboard" }
  | { kind: "patch-notes" }
  | { kind: "not-found" };

/** The path a page is served at in a locale. */
export function pathFor(locale: Locale, id: PageId): string {
  switch (id.kind) {
    case "landing":
      return localePath(locale, "/");
    case "wiki-hub":
      return localePath(locale, "/wiki");
    case "wiki-article": {
      const slug = CONTENT[locale].wiki.find((p) => p.page === id.page)?.slug;
      // A page id with no page behind it in this locale is a bug in the content module,
      // not a routing case: falling back to the id keeps the URL shape sane, and the
      // catalogue test asserts every locale carries the same set of page ids.
      return localePath(locale, `/wiki/${slug ?? id.page}`);
    }
    case "genre-hub":
      // Unlike /wiki, the first segment is translated: these pages exist to match a search
      // query, and the query is in the reader's language.
      return localePath(locale, `/${CONTENT[locale].genreHub.segment}`);
    case "genre-article": {
      const { genreHub, genre } = CONTENT[locale];
      const slug = genre.find((p) => p.page === id.page)?.slug;
      return localePath(locale, `/${genreHub.segment}/${slug ?? id.page}`);
    }
    case "leaderboard":
      return localePath(locale, "/leaderboard");
    case "patch-notes":
      // Untranslated, like the wiki slugs: a fixed segment rather than a per-locale one.
      return localePath(locale, "/patch-notes");
    case "not-found":
      // The 404 has no canonical URL of its own; it points at the locale's home.
      return localePath(locale, "/");
  }
}

/** The absolute URL a page is served at in a locale. */
export function urlFor(locale: Locale, id: PageId): string {
  return `${CANONICAL_ORIGIN}${pathFor(locale, id)}`;
}

export interface Alternate {
  hreflang: string;
  href: string;
}

/**
 * The hreflang set for a page: one entry per published locale, plus x-default pointing at
 * the default locale. Emitted on every page, and mirrored in the sitemap.
 */
export function alternatesFor(id: PageId): Alternate[] {
  const alternates = LOCALES.map((l) => ({ hreflang: htmlLang(l), href: urlFor(l, id) }));
  return [...alternates, { hreflang: "x-default", href: urlFor(DEFAULT_LOCALE, id) }];
}

/** Every indexable page, in every locale. Drives the sitemap. */
export function sitemapPages(): Array<{ locale: Locale; id: PageId }> {
  const ids: PageId[] = [
    { kind: "landing" },
    { kind: "leaderboard" },
    { kind: "patch-notes" },
    { kind: "wiki-hub" },
    ...CONTENT[DEFAULT_LOCALE].wiki.map((p): PageId => ({ kind: "wiki-article", page: p.page })),
    { kind: "genre-hub" },
    ...CONTENT[DEFAULT_LOCALE].genre.map((p): PageId => ({ kind: "genre-article", page: p.page })),
  ];
  return LOCALES.flatMap((locale) => ids.map((id) => ({ locale, id })));
}

/**
 * A link into the game, carrying the reader's language across the hop into the SPA.
 *
 * The default locale adds nothing, so an English Play link is byte-identical to the one
 * that shipped before locales existed, which is what the SEO tests assert.
 */
export function playHref(locale: Locale, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params);
  if (locale !== DEFAULT_LOCALE) query.set("lang", locale);
  const q = query.toString();
  return q ? `${PLAY_PATH}?${q}` : PLAY_PATH;
}
