// Generates the app icon (public/icon-512.png, public/icon-192.png).
//
// Like the OG card, the artwork is a frozen frame of the real renderer: the
// scenes below are described in game terms and drawn by the ported draw calls
// in og-scene.mjs, so the icon uses the same planet rings, production arcs,
// swarm paths and skins players see in game.
//
// Icons are square and get cropped: Android maskable icons keep only the inner
// 80% (a circle of radius 0.4 * size), so every scene keeps its subject inside
// SAFE_R and lets only glow and path tails run to the edge.
//
// Three proposals are kept here; variant "a" (Garrison) is the one we ship.
//
// Usage:
//   node scripts/generate-icon.mjs                          # variant a → public/icon-{192,512}.png
//   node scripts/generate-icon.mjs --variant b               # render a different variant
//   node scripts/generate-icon.mjs --all --out-dir /tmp      # every variant + a legibility sheet

import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import {
  renderScene,
  drawVignette,
  getAnimation,
  hueToColor,
  GRID_UNIT,
  BG_COLOR,
  FONT_FAMILY,
} from "./og-scene.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

const SIZE = 512;
const SAFE_R = SIZE * 0.4; // maskable safe zone: keep the subject inside this radius
const SHIP_SIZES = [512, 192];

// Same roster as the OG card, so promo surfaces stay consistent.
const PLAYERS = {
  me: { hue: 190, animation: 2 }, // cyan, V-Formation
  crimson: { hue: 350, animation: 1 }, // Firefly
  green: { hue: 140, animation: 3 }, // Electric Scatter
};

// ---------------------------------------------------------------------------
// Variant A — "Garrison": one level-10 planet, its production arc, its flock.
// The quietest of the three and the only one that still resolves at 32px.
// ---------------------------------------------------------------------------

function variantA(ctx) {
  // On the half-grid, so the grid lines miss the planet instead of crossing it.
  const P = { x: 0.5, y: 0.5 };
  renderScene(ctx, SIZE, SIZE, {
    camera: { x: P.x * GRID_UNIT, y: P.y * GRID_UNIT, zoom: 2.6 },
    now: 8420,
    players: PLAYERS,
    halos: [{ ...P, r: 40, color: hueToColor(190) }],
    planets: [{ ...P, level: 10, owner: "me", probes: 168, arc: 0.68 }],
  });
  drawVignette(ctx, SIZE, SIZE, 0.65);
}

// ---------------------------------------------------------------------------
// Variant B — "Swarm": a V-Formation crossing the frame, no planet at all.
// The strongest silhouette; drops the garrison number the other two carry.
// ---------------------------------------------------------------------------

function variantB(ctx) {
  const now = 11600;
  const color = hueToColor(190);
  const angle = -Math.PI / 2; // straight up, so the formation stays symmetric
  const headY = 169; // apex high enough that the trailing arms sit centred
  const cx = SIZE / 2;

  // Empty scene: background and grid only, then the flock in screen space.
  renderScene(ctx, SIZE, SIZE, {
    camera: { x: GRID_UNIT / 2, y: GRID_UNIT / 2, zoom: 2.2 },
    now,
    players: PLAYERS,
  });

  // The wake the flock came out of: the flight path, softened so it reads as
  // motion rather than as a line through the middle of the formation.
  const wake = ctx.createLinearGradient(0, headY, 0, SIZE);
  wake.addColorStop(0, "rgba(0,229,255,0.34)");
  wake.addColorStop(0.35, "rgba(0,229,255,0.12)");
  wake.addColorStop(1, "rgba(0,229,255,0)");
  ctx.save();
  ctx.fillStyle = wake;
  ctx.beginPath();
  ctx.moveTo(cx - 7, headY);
  ctx.lineTo(cx + 7, headY);
  ctx.lineTo(cx + 30, SIZE);
  ctx.lineTo(cx - 30, SIZE);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Glow under the flock so it holds up against the dark background.
  const glow = ctx.createRadialGradient(cx, headY + 30, 0, cx, headY + 30, SAFE_R * 1.2);
  glow.addColorStop(0, "rgba(0,229,255,0.26)");
  glow.addColorStop(0.5, "rgba(0,229,255,0.07)");
  glow.addColorStop(1, "rgba(0,229,255,0)");
  ctx.save();
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, headY + 30, SAFE_R * 1.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // The formation itself, drawn by the real V-Formation skin at icon scale.
  ctx.save();
  ctx.translate(cx, headY);
  ctx.scale(5, 5);
  ctx.shadowColor = "rgba(0,229,255,0.5)";
  ctx.shadowBlur = 6;
  getAnimation(2).drawTransit(ctx, 0, 0, 2400, color, now, true, angle);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = color;
  ctx.shadowColor = "rgba(0,229,255,0.7)";
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(cx, headY, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawVignette(ctx, SIZE, SIZE, 0.6);
}

// ---------------------------------------------------------------------------
// Variant C — "Siege": a held sun taking a hit from two players at once.
// Carries the most game in it and the most detail to lose when it shrinks.
// ---------------------------------------------------------------------------

function variantC(ctx) {
  const SUN = { x: 0.5, y: 0.5 };
  renderScene(ctx, SIZE, SIZE, {
    camera: { x: SUN.x * GRID_UNIT, y: SUN.y * GRID_UNIT, zoom: 2.05 },
    now: 15230,
    players: PLAYERS,
    suns: [{ ...SUN, owner: "me", probes: 42 }],
    halos: [{ ...SUN, r: 48, color: hueToColor(350) }],
    // Labels off: at 48px a probe count next to the head is just noise.
    swarms: [
      { sx: -1.2, sy: -0.9, tx: SUN.x, ty: SUN.y, t: 0.72, probes: 1450, owner: "crimson", hideLabel: true },
      { sx: 2.2, sy: 1.7, tx: SUN.x, ty: SUN.y, t: 0.68, probes: 820, owner: "green", hideLabel: true },
    ],
    impacts: [{ ...SUN, r: 48, t: 0.18, color: hueToColor(350) }],
  });
  drawVignette(ctx, SIZE, SIZE, 0.62);
}

// ---------------------------------------------------------------------------

const VARIANTS = { a: variantA, b: variantB, c: variantC };

function renderVariant(key) {
  const draw = VARIANTS[key];
  if (!draw) throw new Error(`Unknown variant "${key}" (expected one of ${Object.keys(VARIANTS).join(", ")})`);
  const canvas = createCanvas(SIZE, SIZE);
  draw(canvas.getContext("2d"));
  return canvas;
}

/** Downscale to a target edge length in one step (the source is already square). */
function resize(source, size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0, size, size);
  return canvas;
}

/**
 * Legibility sheet: every variant at every size we ship, plus a circular crop
 * standing in for the iOS/Android mask, so the three can be compared small.
 */
function contactSheet(keys) {
  const previews = [160, 96, 64, 48, 32];
  const gutter = 28;
  const labelW = 96;
  const rowH = 160 + gutter * 2;
  const width = labelW + previews.reduce((a, s) => a + s + gutter, 0) + 160 + gutter;
  const height = rowH * keys.length + 40;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#5a5a66"; // mid grey: shows both dark edges and bright glow
  ctx.fillRect(0, 0, width, height);

  keys.forEach((key, row) => {
    const source = renderVariant(key);
    const cy = 40 + row * rowH + 80;

    ctx.fillStyle = "#f0f0f4";
    ctx.font = `600 20px ${FONT_FAMILY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(key.toUpperCase(), 24, cy);

    let x = labelW;
    for (const size of previews) {
      ctx.drawImage(resize(source, size), x, cy - size / 2, size, size);
      ctx.fillStyle = "#d8d8e0";
      ctx.font = `400 12px ${FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.fillText(String(size), x + size / 2, cy + 92);
      x += size + gutter;
    }

    // Masked: what survives the 80% maskable crop.
    const masked = 160;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + masked / 2, cy, masked / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(resize(source, masked), x, cy - masked / 2, masked, masked);
    ctx.restore();
    ctx.fillStyle = "#d8d8e0";
    ctx.font = `400 12px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.fillText("maskable", x + masked / 2, cy + 92);
  });

  return canvas;
}

const argv = process.argv.slice(2);
const getArg = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};

const write = (canvas, outPath) => {
  const buffer = canvas.toBuffer("image/png");
  writeFileSync(outPath, buffer);
  console.log(`${outPath} (${buffer.length} bytes)`);
};

if (argv.includes("--all")) {
  const outDir = getArg("out-dir", resolve(__dirname, "../../icon-proposals"));
  const keys = Object.keys(VARIANTS);
  for (const key of keys) write(renderVariant(key), resolve(outDir, `icon-${key}.png`));
  write(contactSheet(keys), resolve(outDir, "icon-sizes.png"));
} else {
  const key = getArg("variant", "a");
  const outDir = getArg("out-dir", resolve(__dirname, "../public"));
  const source = renderVariant(key);
  for (const size of SHIP_SIZES) write(resize(source, size), resolve(outDir, `icon-${size}.png`));
}

export { VARIANTS, SIZE };
