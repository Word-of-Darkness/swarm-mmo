// Mounts the crawlable pages, once per published locale.
//
// The default locale mounts at the root, so English URLs are exactly what they were before
// locales existed. Every other locale mounts under its own prefix. An unpublished prefix
// needs no code: it matches no router, falls past express.static and reaches the catch-all
// 404, which is what stops /de/wiki quietly serving English while German is unfinished.
import express from "express";

import { createLandingRouter } from "./landing.js";
import { createLeaderboardRouter, type LeaderboardConfig } from "./leaderboard.js";
import { createWikiRouter } from "./wiki.js";
import { DEFAULT_LOCALE, LOCALES, mountPrefix } from "./i18n/locales.js";

/**
 * Registration order matters and is the caller's responsibility for one route only: the
 * SPA at PLAY_PATH must already be registered, so a locale prefix can never shadow it.
 * Everything here must come before express.static, because the landing router owns "/".
 */
export function mountSsrRoutes(app: express.Application, leaderboard: LeaderboardConfig): void {
  // The default locale has no prefix, so /en/... would otherwise be a second URL for the
  // same content. Redirect rather than 404: a hand-typed /en/wiki is a reasonable guess,
  // and a 301 keeps any link that picks it up pointing somewhere real.
  app.get(`/${DEFAULT_LOCALE}{/*splat}`, (req, res) => {
    const rest = req.path.slice(`/${DEFAULT_LOCALE}`.length);
    res.redirect(301, rest || "/");
  });

  for (const locale of LOCALES) {
    const prefix = mountPrefix(locale);
    if (prefix) {
      // `app.use(prefix, ...)` answers both /de and /de/, which would be two URLs for one
      // page. The canonical is /de/, so send /de there.
      //
      // The path is compared exactly. Express does not run in strict-routing mode, so a
      // route registered for "/de" also matches "/de/" - redirecting on both would send
      // the canonical URL to itself.
      app.get(prefix, (req, res, next) => {
        if (req.path !== prefix) return next();
        res.redirect(301, `${prefix}/`);
      });
    }
    app.use(prefix, createLandingRouter(locale));
    app.use(prefix, createWikiRouter(locale));
    app.use(prefix, createLeaderboardRouter(locale, leaderboard));
  }
}
