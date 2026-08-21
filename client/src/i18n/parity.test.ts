// The game and the website publish the same languages.
//
// They keep separate lists on purpose: src/ssr/i18n/locales.ts reaches into the wiki
// content, and the SPA has no business bundling that. The cost of the duplication is that
// they can drift, so it is a test rather than a comment.
//
// Drift is not loud. The website would advertise a German wiki whose Play button drops the
// reader into an English game, or the game would offer a language the site cannot serve.
import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE, LOCALES, bcp47, sitePath } from "./locale.js";
import {
  DEFAULT_LOCALE as SSR_DEFAULT_LOCALE,
  LOCALES as SSR_LOCALES,
  bcp47 as ssrBcp47,
  localePath,
} from "../ssr/i18n/locales.js";
import { PSEUDO_LOCALE } from "./pseudo.js";

describe("the game and the website agree on the language list", () => {
  it("publishes the same locales", () => {
    expect([...LOCALES].sort()).toEqual([...SSR_LOCALES].sort());
  });

  it("agrees on which one is the default", () => {
    // The website serves the default locale at the root with no ?lang= on its Play links,
    // so a disagreement here means every reader is handed the wrong language silently.
    expect(DEFAULT_LOCALE).toBe(SSR_DEFAULT_LOCALE);
  });

  it("links into the site at the paths the site serves", () => {
    // The game's help button, its footer nav and its log-out all leave the SPA for a page
    // Express renders. sitePath() decides where, mountSsrRoutes() decides what exists, and
    // both read localePath() - one of them by copy.
    for (const locale of LOCALES) {
      for (const path of ["/", "/wiki", "/wiki/strategy", "/leaderboard", "/patch-notes"]) {
        expect(sitePath(locale, path), `${locale} ${path}`).toBe(
          localePath(locale as (typeof SSR_LOCALES)[number], path),
        );
      }
    }
  });

  it("sends the pseudo-locale to the default locale's pages", () => {
    // The pseudo-locale exists only inside the SPA: /xx/wiki is a 404, so a link built from
    // it has to fall back rather than trust the tag.
    expect(sitePath(PSEUDO_LOCALE, "/wiki")).toBe("/wiki");
    expect(sitePath(PSEUDO_LOCALE, "/")).toBe("/");
  });

  it("formats numbers the same way on both sides", () => {
    // A wiki page saying a planet costs 1'000 probes next to a game showing 1,000 is the
    // kind of mismatch nobody reports and everybody notices.
    for (const locale of LOCALES) {
      expect(bcp47(locale), `${locale} formats differently in the game and on the site`).toBe(
        ssrBcp47(locale as (typeof SSR_LOCALES)[number]),
      );
    }
  });
});
