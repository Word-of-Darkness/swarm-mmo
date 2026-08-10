// The game and the website publish the same languages.
//
// They keep separate lists on purpose: src/ssr/i18n/locales.ts reaches into the wiki
// content, and the SPA has no business bundling that. The cost of the duplication is that
// they can drift, so it is a test rather than a comment.
//
// Drift is not loud. The website would advertise a German wiki whose Play button drops the
// reader into an English game, or the game would offer a language the site cannot serve.
import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE, LOCALES, bcp47 } from "./locale.js";
import {
  DEFAULT_LOCALE as SSR_DEFAULT_LOCALE,
  LOCALES as SSR_LOCALES,
  bcp47 as ssrBcp47,
} from "../ssr/i18n/locales.js";

describe("the game and the website agree on the language list", () => {
  it("publishes the same locales", () => {
    expect([...LOCALES].sort()).toEqual([...SSR_LOCALES].sort());
  });

  it("agrees on which one is the default", () => {
    // The website serves the default locale at the root with no ?lang= on its Play links,
    // so a disagreement here means every reader is handed the wrong language silently.
    expect(DEFAULT_LOCALE).toBe(SSR_DEFAULT_LOCALE);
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
