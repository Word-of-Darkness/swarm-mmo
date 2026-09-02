// Express router for the genre pages. The content lives in content/<locale>/genre.ts; this
// module maps URLs onto it and renders. Imported only by the Express server, never bundled
// into the client.
//
// The hub segment and the article slugs are both per-locale, so the routes are registered
// from the locale's own content rather than from a literal path.
import express from "express";
import { CONTENT } from "./content/index.js";
import { renderGenreArticle } from "./pages/GenreArticle.js";
import { renderGenreHub } from "./pages/GenreHub.js";
import { wikiCards } from "./wiki.js";
import { DEFAULT_LOCALE, type Locale } from "./i18n/locales.js";
import { pathFor } from "./routes.js";
import type { Card, GenrePage } from "./types.js";
import { sendHtml } from "./http.js";
import { createRenderCache } from "./renderCache.js";

/** All genre URL paths in the default locale, hub first. */
export const GENRE_PATHS: string[] = [
  pathFor(DEFAULT_LOCALE, { kind: "genre-hub" }),
  ...CONTENT[DEFAULT_LOCALE].genre.map((p) =>
    pathFor(DEFAULT_LOCALE, { kind: "genre-article", page: p.page }),
  ),
];

/** Card data for every genre article, for the hub's grid and for cross-links. */
export function genreCards(locale: Locale): Card[] {
  return CONTENT[locale].genre.map((p) => ({
    href: pathFor(locale, { kind: "genre-article", page: p.page }),
    title: p.nav,
    description: p.description,
  }));
}

/** Express router serving the genre hub and its articles for one locale. */
export function createGenreRouter(locale: Locale): express.Router {
  const router = express.Router();
  const pages = CONTENT[locale].genre;
  const { segment } = CONTENT[locale].genreHub;
  const bySlug = new Map<string, GenrePage>(pages.map((p) => [p.slug, p]));
  // Keyed by slug, and only ever reached with one `bySlug` already resolved below.
  const cached = createRenderCache();

  router.get(`/${segment}`, (_req, res) => {
    sendHtml(res, cached("hub", () => renderGenreHub(locale, genreCards(locale), wikiCards(locale))));
  });

  router.get(`/${segment}/:slug`, (req, res, next) => {
    const page = bySlug.get(req.params.slug);
    if (!page) return next(); // unknown slug → falls through to the 404 handler
    sendHtml(res, cached(`article:${page.slug}`, () => {
      const siblings = pages.filter((p) => p.page !== page.page);
      return renderGenreArticle(locale, page, siblings);
    }));
  });

  return router;
}
