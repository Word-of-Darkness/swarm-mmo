// Express router for the wiki. The content lives in content/<locale>/wiki.ts; this module
// maps URLs onto it and renders. Imported only by the Express server, never bundled into
// the client.
import express from "express";
import { CONTENT } from "./content/index.js";
import { renderWikiArticle } from "./pages/WikiArticle.js";
import { renderWikiHub } from "./pages/WikiHub.js";
import { DEFAULT_LOCALE, type Locale } from "./i18n/locales.js";
import { pathFor } from "./routes.js";
import type { Card, WikiPage } from "./types.js";
import { sendHtml } from "./http.js";
import { createRenderCache } from "./renderCache.js";

/** All wiki URL paths in the default locale, hub first. */
export const WIKI_PATHS: string[] = [
  pathFor(DEFAULT_LOCALE, { kind: "wiki-hub" }),
  ...CONTENT[DEFAULT_LOCALE].wiki.map((p) =>
    pathFor(DEFAULT_LOCALE, { kind: "wiki-article", page: p.page }),
  ),
];

/**
 * Card data for every wiki sub-page. Consumed by the hub and by the landing page, so a page
 * added to the content module appears in both link grids at once.
 */
export function wikiCards(locale: Locale): Card[] {
  return CONTENT[locale].wiki.map((p) => ({
    href: pathFor(locale, { kind: "wiki-article", page: p.page }),
    title: p.nav,
    description: p.description,
  }));
}

/** Express router serving the wiki hub and sub-pages for one locale. */
export function createWikiRouter(locale: Locale): express.Router {
  const router = express.Router();
  const pages = CONTENT[locale].wiki;
  const bySlug = new Map<string, WikiPage>(pages.map((p) => [p.slug, p]));
  // `related` names stable page ids, not slugs, so a locale that translates its slugs keeps
  // its cross-links pointing at the right pages.
  const byPage = new Map<string, WikiPage>(pages.map((p) => [p.page, p]));
  // Keyed by slug, and only ever reached with one `bySlug` already resolved below.
  const cached = createRenderCache();

  router.get("/wiki", (_req, res) => {
    sendHtml(res, cached("hub", () => renderWikiHub(locale, wikiCards(locale))));
  });

  router.get("/wiki/:slug", (req, res, next) => {
    const page = bySlug.get(req.params.slug);
    if (!page) return next(); // unknown slug → falls through to the 404 handler
    sendHtml(res, cached(`article:${page.slug}`, () => {
      const related = (page.related ?? [])
        .map((id) => byPage.get(id))
        .filter((p): p is WikiPage => Boolean(p));
      return renderWikiArticle(locale, page, related);
    }));
  });

  return router;
}
