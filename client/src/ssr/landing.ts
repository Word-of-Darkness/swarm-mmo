// Express router for the landing page at "/". The copy lives in content/<locale>/landing.ts.
//
// The game moved to PLAY_PATH so this URL can be crawlable HTML: the SPA rendered nothing
// a crawler could read, which left the site's most-linked page with no content on it.
import express from "express";
import { CONTENT } from "./content/index.js";
import { renderLanding } from "./pages/Landing.js";
import { wikiCards } from "./wiki.js";
import { DEFAULT_LOCALE, type Locale } from "./i18n/locales.js";
import { isValidReferralCode } from "../constants.js";
import { sendHtml } from "./http.js";

/**
 * Referral links are `swarm-mmo.com/?ref=CODE` and the code is read by the SPA, which now
 * lives one hop away. Carry a valid code over on the Play links so an invite that lands
 * here still pays out; anything that is not a code is dropped rather than reflected back
 * into the page.
 */
function referralCode(ref: unknown): string | undefined {
  if (typeof ref !== "string" || !isValidReferralCode(ref)) return undefined;
  return ref.trim().toUpperCase();
}

/** Express router serving the landing page at "/" for one locale. */
export function createLandingRouter(locale: Locale): express.Router {
  const router = express.Router();

  router.get("/", (req, res) => {
    // Rendered per request only because of the referral code; there is nothing else
    // dynamic on the page, so it is cheap either way.
    sendHtml(res, renderLanding(locale, wikiCards(locale), referralCode(req.query.ref)));
  });

  return router;
}

/** Exposed for tests: the page HTML with no referral code attached. */
export function renderLandingPage(locale: Locale = DEFAULT_LOCALE): string {
  return renderLanding(locale, wikiCards(locale));
}

/** Exposed for tests: the questions the page and its rich result share. */
export const LANDING_FAQ = CONTENT[DEFAULT_LOCALE].landing.faq;
