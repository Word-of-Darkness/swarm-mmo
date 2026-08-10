// Server-rendered landing page at "/". The game moved to PLAY_PATH so this URL can
// be crawlable HTML: the SPA rendered nothing a crawler could read, which left the
// site's most-linked page with no content on it.
//
// It is a pitch, not a reference. The mechanics live on the wiki, and every number
// quoted here is interpolated from src/constants.ts so it cannot drift from the code.
import express from "express";
import { DISCORD_URL } from "./site.js";
import { renderLanding, type LandingContent } from "./pages/Landing.js";
import { wikiCards } from "./wiki.js";
import { isValidReferralCode } from "../constants.js";
import type { QuestionAnswer } from "./types.js";

const TITLE = "Swarm MMO — Free Online Space Strategy Game";
const DESCRIPTION =
  "Swarm MMO is a free browser-based space strategy game. Own planets, launch swarms of probes, capture suns and black holes, form clans, and collapse a galaxy for permanent prestige. No download, no account.";

const FACTS = [
  { label: "Price", value: "Free to play" },
  { label: "Install", value: "None, runs in a tab" },
  { label: "Account", value: "Optional" },
  { label: "World", value: "Persistent" },
];

const TILES = [
  {
    preset: "expand",
    label: "A home planet capturing the neutral planets around it",
    title: "Take the neutrals",
    description: "Capture neutral or enemy planets to increase your territory",
  },
  {
    preset: "sun",
    label: "Two players sending probes at a contested sun",
    title: "Hold a sun",
    description: "Capture suns to collect energy and upgrade your technology",
  },
  {
    preset: "blackhole",
    label: "Suns relaying super-probes into a black hole until it collapses",
    title: "Collapse the galaxy",
    description: "Collapse a black hole and destroy entire galaxies",
  },
];

/**
 * Questions a player asks before pressing play, not mechanics questions. Rendered as
 * the FAQ and as the FAQPage rich result from this one array.
 */
const FAQ: QuestionAnswer[] = [
  {
    question: "Is Swarm MMO free?",
    answer:
      'Yes, and there is nothing to install. Credits are an optional currency for skins, colours and the Command Center panel; they never grant probes, production or combat strength, and meteorites and quests hand them out for free. See <a href="/wiki/cosmetics">Credits &amp; Cosmetics</a>.',
  },
  {
    question: "Do I need an account?",
    answer:
      "No. Press play and you spawn as a guest. Linking an email with a magic link keeps your progress across devices and is required before you can spend credits; credits earned as a guest follow you into the account you sign into.",
  },
  {
    question: "What happens while I am offline?",
    answer:
      'Planets keep producing, automations keep firing, and other players keep attacking. Coming back to a smaller empire than you left is a normal outcome. See <a href="/wiki/automation">Automation</a>.',
  },
  {
    question: "How long does a galaxy last?",
    answer:
      "There are no rounds. Galaxies spawn as the existing ones fill up, and a collapsed galaxy frees its space. Prestige, energy, tech levels, credits and skins live on your account and survive every collapse.",
  },
  {
    question: "Does it work on a phone?",
    answer:
      "Yes. It runs in any modern mobile browser, and dragging, box-select and the radial menus all work on a touchscreen. Adding it to your home screen installs it as a Progressive Web App.",
  },
  {
    question: "Where do I learn the rest?",
    answer: `The <a href="/wiki">wiki</a> covers every mechanic with the actual numbers, and the <a href="${DISCORD_URL}" rel="noopener">Discord</a> is where clans recruit.`,
  },
];

/**
 * Referral links are `swarm-mmo.com/?ref=CODE` and the code is read by the SPA, which
 * now lives one hop away. Carry a valid code over on the Play links so an invite that
 * lands here still pays out; anything that is not a code is dropped rather than
 * reflected back into the page.
 */
function playQuery(ref: unknown): string {
  if (typeof ref !== "string" || !isValidReferralCode(ref)) return "";
  return `?ref=${encodeURIComponent(ref.trim().toUpperCase())}`;
}

const CONTENT: LandingContent = {
  title: TITLE,
  description: DESCRIPTION,
  facts: FACTS,
  tiles: TILES,
  faq: FAQ,
};

/** Express router serving the landing page at "/". */
export function createLandingRouter(): express.Router {
  const router = express.Router();

  router.get("/", (req, res) => {
    // Rendered per request only because of the referral code; there is nothing else
    // dynamic on the page, so it is cheap either way.
    res.type("html").send(renderLanding(CONTENT, wikiCards(), playQuery(req.query.ref)));
  });

  return router;
}

/** Exposed for tests: the page HTML with no referral code attached. */
export function renderLandingPage(): string {
  return renderLanding(CONTENT, wikiCards(), "");
}

/** Exposed for tests: the questions the page and its rich result share. */
export const LANDING_FAQ = FAQ;
