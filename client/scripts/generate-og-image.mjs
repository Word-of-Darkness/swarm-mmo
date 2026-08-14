// Generates the Open Graph / Twitter card image (public/og-image.jpg).
//
// The artwork is a frozen frame of the real renderer: scenes are described in
// game terms (planets, suns, swarms, skins, player hues) and drawn by the ported
// draw calls in og-scene.mjs, so the card always matches what players see.
//
// Three scenes are kept here; variant "a" (Sun Siege) is the one we ship. The
// others stay available for A/B tests and other promo surfaces (itch.io, etc.).
//
// Usage:
//   node scripts/generate-og-image.mjs                     # variant a → public/og-image.jpg
//   node scripts/generate-og-image.mjs --variant b          # render a different variant
//   node scripts/generate-og-image.mjs --all --out-dir /tmp # render every variant for comparison

import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import {
  renderScene,
  drawTitle,
  drawScrim,
  drawVignette,
  drawTracked,
  FONT_FAMILY,
  CYAN,
} from "./og-scene.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

const WIDTH = 1200;
const HEIGHT = 630;
const TAGLINE = "Free Online Space Strategy Game";

// Player roster shared by the scenes: distinct hues + distinct cosmetic skins so
// the card shows off both customization axes at once.
const PLAYERS = {
  me: { hue: 190, animation: 2 }, // cyan, V-Formation
  crimson: { hue: 350, animation: 1 }, // Firefly
  green: { hue: 140, animation: 3 }, // Electric Scatter
  amber: { hue: 40, animation: 1 }, // Firefly
  violet: { hue: 275, animation: 2 }, // V-Formation
};

// ---------------------------------------------------------------------------
// Variant A — "Sun Siege": three players converge on a defended sun.
// ---------------------------------------------------------------------------

function variantA(ctx) {
  const SUN = { x: 1.6, y: 0.05 };
  renderScene(ctx, WIDTH, HEIGHT, {
    camera: { x: 0, y: 0, zoom: 1.25 },
    now: 8420,
    players: PLAYERS,
    suns: [{ ...SUN, owner: "me", probes: 168 }],
    halos: [{ ...SUN, r: 48, color: "hsl(190, 80%, 60%)" }],
    planets: [
      // defenders
      { x: 0.1, y: -1.25, level: 8, owner: "me", probes: 1180, arc: 0.35 },
      { x: 2.95, y: 1.3, level: 6, owner: "me", probes: 420, arc: 0.72 },
      { x: -0.95, y: 1.45, level: 5, owner: "me", probes: 260, arc: 0.15 },
      // attackers, each a different player color and skin
      { x: 3.65, y: -1.5, level: 9, owner: "crimson", probes: 2310, arc: 0.55 },
      { x: 3.5, y: 1.62, level: 8, owner: "green", probes: 1480, arc: 0.2 },
      { x: -1.95, y: -1.72, level: 7, owner: "amber", probes: 760, arc: 0.85 },
      // neutrals for texture
      { x: -3.15, y: -0.5, level: 2, owner: null, probes: 40 },
      { x: -2.35, y: 0.72, level: 3, owner: null, probes: 65 },
      { x: 0.75, y: 1.78, level: 1, owner: null, probes: 20 },
      { x: -3.55, y: 1.05, level: 2, owner: null, probes: 35 },
    ],
    swarms: [
      { sx: 3.65, sy: -1.5, tx: SUN.x, ty: SUN.y, t: 0.72, probes: 2260, owner: "crimson" },
      { sx: 3.5, sy: 1.62, tx: SUN.x, ty: SUN.y, t: 0.68, probes: 1450, owner: "green" },
      { sx: -1.95, sy: -1.72, tx: SUN.x, ty: SUN.y, t: 0.84, probes: 720, owner: "amber" },
      { sx: 3.65, sy: -1.5, tx: 0.1, ty: -1.25, t: 0.8, probes: 480, owner: "crimson" },
      { sx: 2.95, sy: 1.3, tx: SUN.x, ty: SUN.y, t: 0.38, probes: 400, owner: "me" },
    ],
    impacts: [
      { ...SUN, r: 48, t: 0.34, color: "hsl(350, 80%, 60%)" },
      { x: 0.1, y: -1.25, r: 30, t: 0.6, color: "hsl(350, 80%, 60%)" },
    ],
  });

  drawVignette(ctx, WIDTH, HEIGHT, 0.5);
  drawScrim(ctx, WIDTH, HEIGHT, {
    x0: 0,
    y0: 0,
    x1: WIDTH * 0.62,
    y1: 0,
    stops: [
      [0, "rgba(8,8,15,0.94)"],
      [0.45, "rgba(8,8,15,0.72)"],
      [1, "rgba(8,8,15,0)"],
    ],
  });

  drawTitle(ctx, "SWARM", 68, 268, 120);

  ctx.save();
  ctx.font = `500 30px ${FONT_FAMILY}`;
  ctx.fillStyle = "rgba(220,225,240,0.88)";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(TAGLINE, 72, 322);
  ctx.font = `600 21px ${FONT_FAMILY}`;
  ctx.fillStyle = "rgba(0,229,255,0.75)";
  drawTracked(ctx, "SWARM-MMO.COM", 72, 372, 3.2);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Variant B — "Overrun": close-up of one planet being torn apart.
// ---------------------------------------------------------------------------

function variantB(ctx) {
  const VICTIM = { x: 0.6, y: -0.15 };
  renderScene(ctx, WIDTH, HEIGHT, {
    camera: { x: VICTIM.x * 120, y: VICTIM.y * 120 - 50, zoom: 1.45 },
    now: 15230,
    players: PLAYERS,
    // the defender's planet, lit up as a contested target
    halos: [{ ...VICTIM, r: 38, color: "hsl(350, 80%, 60%)" }],
    planets: [
      // the planet under attack — garrison nearly spent
      { x: VICTIM.x, y: VICTIM.y, level: 9, owner: "crimson", probes: 214, arc: 0.06 },
      // attackers, converging from three sides
      { x: -2.1, y: -1.55, level: 10, owner: "me", probes: 3120, arc: 0.62, pulse: true },
      { x: 3.2, y: -1.5, level: 7, owner: "me", probes: 880, arc: 0.3 },
      { x: 3.3, y: 0.45, level: 8, owner: "green", probes: 1640, arc: 0.45 },
      // the defender's nearest neighbour, feeding the fight
      { x: 2.0, y: -0.7, level: 6, owner: "crimson", probes: 320, arc: 0.5 },
      { x: -1.5, y: -0.55, level: 3, owner: null, probes: 55 },
    ],
    swarms: [
      { sx: -2.1, sy: -1.55, tx: VICTIM.x, ty: VICTIM.y, t: 0.85, probes: 1800, owner: "me" },
      { sx: 3.2, sy: -1.5, tx: VICTIM.x, ty: VICTIM.y, t: 0.68, probes: 900, owner: "me" },
      { sx: 3.3, sy: 0.45, tx: VICTIM.x, ty: VICTIM.y, t: 0.72, probes: 1200, owner: "green" },
      { sx: 2.0, sy: -0.7, tx: VICTIM.x, ty: VICTIM.y, t: 0.45, probes: 180, owner: "crimson" },
      // the defender strikes back
      { sx: VICTIM.x, sy: VICTIM.y, tx: -2.1, ty: -1.55, t: 0.34, probes: 300, owner: "crimson" },
    ],
    impacts: [
      { ...VICTIM, r: 38, t: 0.42, color: "hsl(190, 80%, 60%)" },
      { x: VICTIM.x + 0.3, y: VICTIM.y + 0.22, r: 20, t: 0.78, color: "hsl(140, 80%, 60%)" },
    ],
  });

  drawVignette(ctx, WIDTH, HEIGHT, 0.62);
  drawScrim(ctx, WIDTH, HEIGHT, {
    x0: 0,
    y0: HEIGHT,
    x1: 0,
    y1: HEIGHT * 0.46,
    stops: [
      [0, "rgba(8,8,15,0.95)"],
      [0.5, "rgba(8,8,15,0.62)"],
      [1, "rgba(8,8,15,0)"],
    ],
  });

  drawTitle(ctx, "SWARM", 62, HEIGHT - 92, 104);

  ctx.save();
  ctx.font = `500 28px ${FONT_FAMILY}`;
  ctx.fillStyle = "rgba(220,225,240,0.86)";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(TAGLINE, 66, HEIGHT - 46);
  ctx.font = `600 20px ${FONT_FAMILY}`;
  ctx.fillStyle = "rgba(0,229,255,0.72)";
  drawTracked(ctx, "SWARM-MMO.COM", WIDTH - 66, HEIGHT - 46, 3, "right");
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Variant C — "Front Line": a whole contested border, four players deep.
// ---------------------------------------------------------------------------

function variantC(ctx) {
  const MY_SUN = { x: -6.5, y: -3.4 };
  const ENEMY_SUN = { x: 7.2, y: 2.6 };
  const BLACK_HOLE = { x: 0.2, y: -2.6 };
  renderScene(ctx, WIDTH, HEIGHT, {
    camera: { x: 0, y: 100, zoom: 0.5 },
    now: 21870,
    players: PLAYERS,
    suns: [
      { ...MY_SUN, owner: "me", probes: 96 },
      { ...ENEMY_SUN, owner: "crimson", probes: 133 },
    ],
    blackHoles: [{ ...BLACK_HOLE, owner: "crimson", probes: 42 }],
    halos: [
      { ...BLACK_HOLE, r: 48, color: "hsl(350, 80%, 60%)" },
      { x: 2.1, y: -0.9, r: 24, color: "hsl(190, 80%, 60%)" },
    ],
    planets: [
      // my territory (left)
      { x: -9.4, y: -3.6, level: 7, owner: "me", probes: 940, arc: 0.3 },
      { x: -8.6, y: -1.1, level: 9, owner: "me", probes: 2260, arc: 0.65 },
      { x: -7.4, y: -2.9, level: 6, owner: "me", probes: 610, arc: 0.12 },
      { x: -6.5, y: 2.0, level: 8, owner: "me", probes: 1490, arc: 0.48 },
      { x: -5.9, y: -2.0, level: 10, owner: "me", probes: 3410, arc: 0.8, pulse: true },
      { x: -5.0, y: 0.6, level: 7, owner: "me", probes: 870, arc: 0.22 },
      { x: -3.9, y: -3.5, level: 5, owner: "me", probes: 330, arc: 0.55 },
      { x: -9.1, y: 2.4, level: 4, owner: "me", probes: 210, arc: 0.4 },
      // allied clan (green)
      { x: -2.8, y: 2.2, level: 6, owner: "green", probes: 520, arc: 0.6 },
      { x: -5.4, y: 2.55, level: 5, owner: "green", probes: 360, arc: 0.18 },
      { x: -1.5, y: -4.0, level: 7, owner: "green", probes: 780, arc: 0.72 },
      // enemy territory (right)
      { x: 4.9, y: -2.3, level: 9, owner: "crimson", probes: 2140, arc: 0.35 },
      { x: 6.6, y: 0.35, level: 8, owner: "crimson", probes: 1320, arc: 0.7 },
      { x: 8.2, y: -3.2, level: 7, owner: "crimson", probes: 900, arc: 0.25 },
      { x: 9.2, y: 1.5, level: 6, owner: "crimson", probes: 540, arc: 0.5 },
      { x: 3.8, y: 1.4, level: 8, owner: "crimson", probes: 1610, arc: 0.15 },
      { x: 5.9, y: 2.5, level: 5, owner: "crimson", probes: 300, arc: 0.62 },
      { x: 9.6, y: -1.0, level: 7, owner: "violet", probes: 820, arc: 0.44 },
      { x: 9.0, y: 2.5, level: 6, owner: "violet", probes: 470, arc: 0.28 },
      { x: 2.5, y: -3.7, level: 6, owner: "violet", probes: 640, arc: 0.68 },
      // contested no-man's-land
      { x: 0.6, y: 0.85, level: 2, owner: null, probes: 45 },
      { x: -1.1, y: -1.9, level: 3, owner: null, probes: 80 },
      { x: 1.8, y: 2.1, level: 1, owner: null, probes: 20 },
      { x: -2.2, y: 1.05, level: 2, owner: null, probes: 38 },
      { x: 2.1, y: -0.9, level: 3, owner: null, probes: 72 },
    ],
    swarms: [
      // planet swarms across the front
      { sx: -5.9, sy: -2.0, tx: 2.1, ty: -0.9, t: 0.55, probes: 1900, owner: "me" },
      { sx: -5.0, sy: 0.6, tx: 0.6, ty: 0.85, t: 0.7, probes: 820, owner: "me" },
      { sx: -8.6, sy: -1.1, tx: -5.9, ty: -2.0, t: 0.5, probes: 300, owner: "me" },
      { sx: 4.9, sy: -2.3, tx: -1.1, ty: -1.9, t: 0.48, probes: 1450, owner: "crimson" },
      { sx: 3.8, sy: 1.4, tx: -2.2, ty: 1.05, t: 0.62, probes: 1120, owner: "crimson" },
      { sx: 8.2, sy: -3.2, tx: -5.9, ty: -2.0, t: 0.28, probes: 2050, owner: "crimson" },
      { sx: 2.5, sy: -3.7, tx: -1.5, ty: -4.0, t: 0.8, probes: 640, owner: "violet" },
      { sx: -2.8, sy: 2.2, tx: 1.8, ty: 2.1, t: 0.36, probes: 480, owner: "green" },
      // sun swarms racing for the black hole (megaprobes)
      { sx: ENEMY_SUN.x, sy: ENEMY_SUN.y, tx: BLACK_HOLE.x, ty: BLACK_HOLE.y, t: 0.58, probes: 12, owner: "crimson", isSuper: true },
      { sx: MY_SUN.x, sy: MY_SUN.y, tx: BLACK_HOLE.x, ty: BLACK_HOLE.y, t: 0.42, probes: 9, owner: "me", isSuper: true },
    ],
    impacts: [
      { x: 2.1, y: -0.9, r: 24, t: 0.45, color: "hsl(190, 80%, 60%)" },
      { x: -2.2, y: 1.05, r: 20, t: 0.62, color: "hsl(350, 80%, 60%)" },
      { ...BLACK_HOLE, r: 48, t: 0.8, color: "hsl(350, 80%, 60%)" },
    ],
  });

  drawVignette(ctx, WIDTH, HEIGHT, 0.6);
  drawScrim(ctx, WIDTH, HEIGHT, {
    x0: 0,
    y0: HEIGHT,
    x1: 0,
    y1: HEIGHT * 0.5,
    stops: [
      [0, "rgba(8,8,15,0.96)"],
      [0.55, "rgba(8,8,15,0.6)"],
      [1, "rgba(8,8,15,0)"],
    ],
  });

  drawTitle(ctx, "SWARM", WIDTH / 2, HEIGHT - 96, 122, { align: "center" });

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `500 30px ${FONT_FAMILY}`;
  ctx.fillStyle = "rgba(220,225,240,0.88)";
  ctx.fillText(TAGLINE, WIDTH / 2, HEIGHT - 48);
  ctx.restore();

  ctx.save();
  ctx.font = `600 20px ${FONT_FAMILY}`;
  ctx.fillStyle = "rgba(0,229,255,0.7)";
  drawTracked(ctx, "SWARM-MMO.COM", WIDTH - 64, 52, 3, "right");
  ctx.restore();
}

// ---------------------------------------------------------------------------

const VARIANTS = { a: variantA, b: variantB, c: variantC };

const argv = process.argv.slice(2);
const getArg = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};

// JPEG, not PNG. The card is a dark space scene with a handful of flat text runs, which
// is what JPEG is good at: the PNG of this same frame is 287 KB and the JPEG is 74 KB,
// for a file every crawler and link-preview scraper fetches. 82 is the lowest quality at
// which the cyan title stays free of visible ringing against the near-black background;
// check that first if you retune it.
const JPEG_QUALITY = 82;

const renderOne = (key, outPath) => {
  const draw = VARIANTS[key];
  if (!draw) throw new Error(`Unknown variant "${key}" (expected one of ${Object.keys(VARIANTS).join(", ")})`);
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");
  draw(ctx);
  const buffer = canvas.toBuffer("image/jpeg", JPEG_QUALITY);
  writeFileSync(outPath, buffer);
  console.log(`OG image (variant ${key}) generated: ${outPath} (${buffer.length} bytes)`);
};

if (argv.includes("--all")) {
  const outDir = getArg("out-dir", resolve(__dirname, "../public"));
  for (const key of Object.keys(VARIANTS)) renderOne(key, resolve(outDir, `og-image-${key}.jpg`));
} else {
  const key = getArg("variant", "a");
  renderOne(key, getArg("out", resolve(__dirname, "../public/og-image.jpg")));
}

// Keep the exported hook so `npm run generate:og` stays a one-liner.
export { VARIANTS, CYAN };
