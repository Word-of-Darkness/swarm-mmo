// Server-rendered landing page at "/". The game moved to PLAY_PATH so this URL can
// be crawlable HTML: the SPA rendered nothing a crawler could read, which left the
// site's most-linked page with no content on it.
//
// It is a pitch, not a reference. The mechanics live on the wiki, and every number
// quoted here is interpolated from src/constants.ts so it cannot drift from the code.
import express from "express";
import { renderPage } from "./layout.js";
import { DISCORD_URL, PLAY_PATH } from "./site.js";
import {
  SCENE_SCRIPT,
  cardGrid,
  factStrip,
  faqList,
  playLink,
  sceneCanvas,
  sceneTiles,
  type QuestionAnswer,
} from "./components.js";
import { faqPageJsonLd, jsonLdScript, videoGameJsonLd, webSiteJsonLd } from "./structuredData.js";
import { wikiCards } from "./wiki.js";
import {
  BLACK_HOLE_COLLAPSE_THRESHOLD,
  MAX_LEVEL,
  MEGAPROBE_COST,
  SUPERPROBE_COST,
  isValidReferralCode,
  upgradeCost,
} from "../constants.js";

const TITLE = "Swarm MMO — Free Online Space Strategy Game";
const DESCRIPTION =
  "Swarm MMO is a free browser-based space strategy game. Own planets, launch swarms of probes, capture suns and black holes, form clans, and collapse a galaxy for permanent prestige. No download, no account.";

/** Hero band above the prose column: the live battle, a wordmark, the play button. */
const LANDING_STYLE = `
  .hero{position:relative;overflow:hidden;border-bottom:1px solid #1a1a30}
  .hero canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
  .hero .vignette,.hero .scrim{position:absolute;inset:0;pointer-events:none}
  .hero .vignette{background:radial-gradient(ellipse at 50% 45%,rgba(8,8,15,0) 32%,rgba(8,8,15,.66) 100%)}
  .hero .scrim{background:linear-gradient(to top,rgba(8,8,15,.97) 0%,rgba(8,8,15,.88) 24%,rgba(8,8,15,.52) 56%,rgba(8,8,15,.08) 84%)}
  .hero .inner{position:relative;z-index:2;max-width:760px;margin:0 auto;padding:clamp(56px,11vh,104px) 20px clamp(30px,6vh,46px);text-align:center}
  .hero h1{font-size:clamp(2.6rem,9vw,4.6rem);font-weight:900;letter-spacing:.18em;text-indent:.18em;color:#00e5ff;margin-bottom:10px;text-shadow:0 0 .3em rgba(0,229,255,.45),0 0 .9em rgba(0,229,255,.2)}
  .hero h1 .sub{display:block;margin-top:.34em;font-size:clamp(.95rem,2.4vw,1.15rem);font-weight:500;letter-spacing:.02em;text-indent:0;color:#c0c0d0;text-shadow:none}
  .hero h1 .sub b{color:#fff;font-weight:600}
  .play-note{color:#889;font-size:.85rem}
  .play-note a{color:#778}
  .closer{text-align:center;margin-top:40px;padding-top:28px;border-top:1px solid #1a1a30}
  .closer h2{margin-top:0}
`;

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
    description: "Drag, release, pick a number. Inside your galaxy nothing is lost in transit.",
  },
  {
    preset: "sun",
    label: "Two players sending probes at a contested sun",
    title: "Hold a sun",
    description: `Every ${SUPERPROBE_COST} probes that arrive become 1 super-probe. A sun pays 1 energy per minute.`,
  },
  {
    preset: "blackhole",
    label: "Suns relaying super-probes into a black hole until it collapses",
    title: "Collapse the galaxy",
    description: `${BLACK_HOLE_COLLAPSE_THRESHOLD.toLocaleString("en-US")} megaprobes and every sun in the galaxy, then the whole thing goes.`,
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

function renderLanding(query: string): string {
  const hero = `
<div class="hero">
${sceneCanvas("frontline")}
<div class="vignette"></div>
<div class="scrim"></div>
<div class="inner">
<h1>SWARM<span class="sub"><b>Free online space strategy game.</b> Own planets, launch swarms of probes, and fight other players for a galaxy that keeps running while you are offline.</span></h1>
<p>${playLink({ query })}</p>
<p class="play-note">No download, no sign-up. You spawn as a guest. <a href="${PLAY_PATH}?login=1">Log in instead</a></p>
</div>
</div>
${factStrip(FACTS)}`;

  const body = `
<h2>What the game is</h2>
<p>Swarm MMO is a browser-based space strategy game with one resource and one gesture. Planets you own produce <b>probes</b>, and you drag probes at whatever you want to take. There is no build queue and no capacity limit: a planet can sit on a stockpile indefinitely, and nothing decays.</p>
<p>You spawn on a home planet surrounded by neutral ones, in a galaxy that also holds suns and a black hole at its core. Suns pay energy, energy pays for tech, and the black hole is the only win condition. Collapsing one destroys the whole galaxy, your own holdings included, and pays a permanent bonus in return.</p>

<h2>The first ten minutes</h2>
${sceneTiles(TILES)}
<ol>
<li><b>Expand while it is cheap.</b> A neutral planet is the cheapest production you will ever buy, and every one you take compounds.</li>
<li><b>Watch your borders.</b> Other players spawn near you. Planets changing colour at the edge of your territory are the only warning you get.</li>
<li><b>Upgrade what you can hold.</b> A planet produces its level in probes every minute, up to level ${MAX_LEVEL}, and an upgrade costs ${upgradeCost(1)} &times; level&sup2; probes.</li>
</ol>
<p>Everything after that is a question of where you point the swarms: at a neutral planet, at the player on your border, at a sun for energy, or at the black hole that ends the galaxy. Every ${SUPERPROBE_COST} probes sent at a sun arrive as 1 super-probe, and every ${MEGAPROBE_COST} super-probes sent at a black hole arrive as 1 megaprobe.</p>
<p>${playLink({ label: "PLAY NOW", variant: "cta", query })} <span class="muted">or read <a href="/wiki/getting-started">Getting started</a> first.</span></p>

<h2>Questions</h2>
${faqList(FAQ)}

<h2>Guides</h2>
<p>The wiki documents every mechanic with the numbers the code uses.</p>
${cardGrid(wikiCards())}

<div class="closer">
<h2>Somebody is taking planets right now</h2>
<p>${playLink({ query })}</p>
<p class="muted">Free, in your browser, no sign-up. Or see who is ahead on the <a href="/leaderboard">leaderboard</a>.</p>
</div>`;

  return renderPage({
    title: TITLE,
    description: DESCRIPTION,
    canonicalPath: "/",
    aboveMainHtml: hero,
    bodyHtml: body,
    styleHtml: LANDING_STYLE,
    headHtml: [
      jsonLdScript(videoGameJsonLd()),
      jsonLdScript(webSiteJsonLd()),
      jsonLdScript(faqPageJsonLd(FAQ)),
    ].join("\n"),
    bodyEndHtml: SCENE_SCRIPT,
  });
}

/** Express router serving the landing page at "/". */
export function createLandingRouter(): express.Router {
  const router = express.Router();

  router.get("/", (req, res) => {
    // Rendered per request only because of the referral code; there is nothing else
    // dynamic on the page, so it is cheap either way.
    res.type("html").send(renderLanding(playQuery(req.query.ref)));
  });

  return router;
}

/** Exposed for tests: the page HTML with no referral code attached. */
export function renderLandingPage(): string {
  return renderLanding("");
}

/** Exposed for tests: the questions the page and its rich result share. */
export const LANDING_FAQ = FAQ;
