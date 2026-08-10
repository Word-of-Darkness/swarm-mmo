// Reusable blocks for the server-rendered pages. Every page that needs a Play
// button, a card grid, a live scene or an FAQ builds it from here rather than
// hand-writing the markup, so the look and the hrefs stay in one place.
//
// COMPONENT_STYLE is appended to the shared stylesheet in layout.ts, which means
// these are available to any page rendered through renderPage() without the page
// shipping CSS of its own.
import { PLAY_PATH, escapeHtml } from "./site.js";

export const COMPONENT_STYLE = `
  /* Play buttons. .cta is the outlined one that already existed; .play is the
     filled, oversized one the landing page leads with. Same cyan, same radius. */
  .play{display:inline-flex;align-items:center;gap:14px;margin:8px 0 4px;padding:1.1rem 3.4rem;border:1px solid #00e5ff;border-radius:4px;background:#00e5ff;color:#04040a;font-size:clamp(1.3rem,3.4vw,1.8rem);font-weight:900;letter-spacing:.2em;box-shadow:0 12px 44px -14px rgba(0,229,255,.85)}
  .play:hover,.play:focus-visible{background:#5cf0ff;text-decoration:none}
  .play .tri{width:0;height:0;border-left:16px solid #04040a;border-top:10px solid transparent;border-bottom:10px solid transparent}
  /* Facts row under a hero. Same 1px rules as the tables. */
  .facts{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid #1a1a30;border-bottom:1px solid #1a1a30;background:rgba(10,10,20,.85)}
  .facts>div{padding:14px 20px;border-left:1px solid #1a1a30}
  .facts>div:first-child{border-left:0}
  .facts dt{color:#667;font-size:.72rem;text-transform:uppercase;letter-spacing:.06em}
  .facts dd{color:#dfe;font-weight:600;margin-top:2px;font-size:.95rem}
  /* Live scene tiles, framed like .card. */
  .tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:16px 0 24px}
  .tile{border:1px solid #1a1a30;border-radius:6px;overflow:hidden}
  .tile canvas{display:block;width:100%;height:132px;border-bottom:1px solid #1a1a30}
  .tile .t{color:#fff;font-weight:600;padding:12px 14px 0}
  .tile .d{color:#778;font-size:.85rem;padding:2px 14px 14px}
  /* FAQ rows. */
  details{border-bottom:1px solid #1a1a30;padding:12px 0}
  summary{cursor:pointer;color:#dfe;font-weight:600;list-style:none}
  summary::-webkit-details-marker{display:none}
  summary::after{content:" +";color:#00e5ff}
  details[open] summary::after{content:" \\2212"}
  details p{margin:8px 0 0;color:#99a}
  @media(max-width:640px){
    .facts{grid-template-columns:1fr 1fr}
    .facts>div:nth-child(3){border-left:0}
    .facts>div:nth-child(n+3){border-top:1px solid #1a1a30}
    .tiles{grid-template-columns:1fr}
    .tile canvas{height:170px}
  }
`;

/** Loads the landing-page canvas scenes. Deferred, and it attaches itself. */
export const SCENE_SCRIPT = `<script src="/scene.js" defer></script>`;

/**
 * A link into the game.
 *
 * `variant: "big"` is the filled hero button, `"cta"` the outlined inline one the
 * wiki and leaderboard already use. `query` carries params that have to survive the
 * hop into the SPA, which today means a referral code.
 */
export function playLink(opts: {
  label?: string;
  variant?: "big" | "cta";
  query?: string;
} = {}): string {
  const { label = "PLAY", variant = "big", query = "" } = opts;
  const href = `${PLAY_PATH}${query}`;
  if (variant === "cta") {
    return `<a class="cta" href="${href}">${escapeHtml(label)}</a>`;
  }
  return `<a class="play" href="${href}"><span class="tri" aria-hidden="true"></span>${escapeHtml(label)}</a>`;
}

export interface Fact {
  label: string;
  value: string;
}

/** The four-up strip of plain facts (price, platform, account, world). */
export function factStrip(facts: Fact[]): string {
  const items = facts
    .map((f) => `<div><dt>${escapeHtml(f.label)}</dt><dd>${escapeHtml(f.value)}</dd></div>`)
    .join("");
  return `<dl class="facts">${items}</dl>`;
}

/**
 * A canvas driven by public/scene.js. `preset` is one of its scenes (frontline,
 * expand, sun, blackhole, clan, meteorite); `label` describes what it shows for
 * anyone who cannot see it. Decorative canvases pass no label.
 */
export function sceneCanvas(preset: string, label?: string): string {
  const attrs = label ? `aria-label="${escapeHtml(label)}"` : `aria-hidden="true"`;
  return `<canvas data-scene="${escapeHtml(preset)}" ${attrs}></canvas>`;
}

export interface SceneTile {
  preset: string;
  /** Alt text for the canvas. */
  label: string;
  title: string;
  description: string;
}

/** A row of live scenes with a caption each. */
export function sceneTiles(tiles: SceneTile[]): string {
  const items = tiles
    .map(
      (t) =>
        `<div class="tile">${sceneCanvas(t.preset, t.label)}<div class="t">${escapeHtml(t.title)}</div><div class="d">${escapeHtml(t.description)}</div></div>`,
    )
    .join("\n");
  return `<div class="tiles">\n${items}\n</div>`;
}

export interface Card {
  href: string;
  title: string;
  description: string;
}

/** The auto-filling grid of links used by the wiki hub and the landing page. */
export function cardGrid(cards: Card[]): string {
  const items = cards
    .map(
      (c) =>
        `<a class="card" href="${c.href}"><div class="t">${c.title}</div><div class="d">${c.description}</div></a>`,
    )
    .join("\n");
  return `<div class="cards">\n${items}\n</div>`;
}

export interface QuestionAnswer {
  question: string;
  /** Plain text, optionally with <a> links. Tags are stripped for the JSON-LD. */
  answer: string;
}

/** Collapsible FAQ rows. Pair with faqPageJsonLd() over the same array. */
export function faqList(items: QuestionAnswer[]): string {
  return items
    .map(
      (qa, i) =>
        `<details${i === 0 ? " open" : ""}><summary>${escapeHtml(qa.question)}</summary><p>${qa.answer}</p></details>`,
    )
    .join("\n");
}
