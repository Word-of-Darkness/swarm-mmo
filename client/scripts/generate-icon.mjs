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
// Four proposals are kept here; variant "b" (Swarm) is the one we ship, because
// it is the only one that still resolves as a shape at 32px. The others stay
// available for other promo surfaces.
//
// Usage:
//   node scripts/generate-icon.mjs                          # variant b → public/icon-{192,512}.png
//   node scripts/generate-icon.mjs --variant b               # render a different variant
//   node scripts/generate-icon.mjs --favicon                 # favicon → public/favicon.svg
//   node scripts/generate-icon.mjs --all --out-dir /tmp      # every variant + legibility sheets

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
    halos: [{ ...P, r: 38, color: hueToColor(190) }],
    planets: [{ ...P, level: 10, owner: "me", probes: 168, arc: 0.68 }],
  });
  drawVignette(ctx, SIZE, SIZE, 0.65);
}

// ---------------------------------------------------------------------------
// Variants B and D — "Swarm": one megaprobe swarm crossing the frame, no planet
// and no garrison number. Same composition, different cosmetic skin, so the two
// show what the skin alone does to the mark.
// ---------------------------------------------------------------------------

/**
 * A swarm in transit, flying straight up so the mark stays symmetric: its wake,
 * its glow, and the probes drawn by the real skin at icon scale.
 *
 * headY is the swarm head; the skin trails behind it, so the value differs per
 * skin to keep the drawn probes centred in the frame. `trail` adds smaller
 * groups strung out behind the head, for skins whose cloud has no direction of
 * its own.
 */
function swarmIcon(ctx, {
  animation,
  headY,
  zoom,
  count = 2400,
  now = 11600,
  headR = 13,
  groups = 1,
  wakeWidth = 30,
  wakeAlpha = 1,
  trail = [],
}) {
  const color = hueToColor(190);
  const cx = SIZE / 2;

  // Empty scene: background and grid only, then the swarm in screen space.
  renderScene(ctx, SIZE, SIZE, {
    camera: { x: GRID_UNIT / 2, y: GRID_UNIT / 2, zoom: 2.2 },
    now,
    players: PLAYERS,
  });

  // The wake the swarm came out of: the flight path, softened so it reads as
  // motion rather than as a line through the middle of the probes.
  const wake = ctx.createLinearGradient(0, headY, 0, SIZE);
  wake.addColorStop(0, `rgba(0,229,255,${0.34 * wakeAlpha})`);
  wake.addColorStop(0.35, `rgba(0,229,255,${0.12 * wakeAlpha})`);
  wake.addColorStop(1, "rgba(0,229,255,0)");
  ctx.save();
  ctx.fillStyle = wake;
  ctx.beginPath();
  ctx.moveTo(cx - wakeWidth * 0.23, headY);
  ctx.lineTo(cx + wakeWidth * 0.23, headY);
  ctx.lineTo(cx + wakeWidth, SIZE);
  ctx.lineTo(cx - wakeWidth, SIZE);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Glow under the swarm so it holds up against the dark background.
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

  // Skins lay their probes out from a fixed sequence and drift it with the
  // clock, so drawing several groups a third of a turn apart fills the cloud
  // evenly instead of leaving the bare side the single group has.
  const TURN = (Math.PI * 2) / 0.002 / 3; // clock offset worth a third of a turn
  const skin = getAnimation(animation);
  const drawGroups = (y, scale, alpha, n, probes) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, y);
    ctx.scale(scale, scale);
    ctx.shadowColor = "rgba(0,229,255,0.5)";
    ctx.shadowBlur = 6;
    for (let g = 0; g < n; g++) {
      skin.drawTransit(ctx, 0, 0, probes, color, now + g * TURN, true, -Math.PI / 2);
    }
    ctx.restore();
  };
  for (const t of trail) drawGroups(headY + t.dy, t.zoom, t.alpha, t.groups ?? groups, t.count ?? count);
  drawGroups(headY, zoom, 1, groups, count);

  ctx.save();
  ctx.fillStyle = color;
  ctx.shadowColor = "rgba(0,229,255,0.7)";
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(cx, headY, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawVignette(ctx, SIZE, SIZE, 0.6);
}

// V-Formation: the strongest silhouette of the set, a clean chevron.
function variantB(ctx) {
  swarmIcon(ctx, { animation: 2, headY: 169, zoom: 5 });
}

// Firefly: the same swarm as B with the blinking cluster skin. No hard outline,
// so it stays a glowing cloud instead of a shape.
function variantD(ctx) {
  swarmIcon(ctx, {
    animation: 1,
    headY: 215,
    zoom: 5,
    headR: 11,
    groups: 3,
    wakeWidth: 40,
    wakeAlpha: 0.5,
    // The cluster is round, so the direction comes from stragglers falling
    // behind it rather than from the shape.
    trail: [{ dy: 112, zoom: 2.6, alpha: 0.5, groups: 2 }],
  });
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
// Favicon — variant B cut down to what survives in a 16px tab strip.
//
// The app icons are frozen renderer output; a favicon can't be. At 16px a probe
// is a quarter of a pixel, so this keeps the V-Formation's geometry (the same
// 0.5 rad half-angle between the arms) and throws away everything else: seven
// probes instead of seventeen, no flap, no grid, no vignette.
//
// It ships as SVG, so the geometry lives here once and both the SVG writer and
// the raster preview read it from the same place.
// ---------------------------------------------------------------------------

const FAVICON_BOX = 64; // viewBox edge; all coordinates below are in these units
const FAVICON_SPREAD = 0.6; // half-angle between the arms; the skin uses 0.5,
// opened up here because at 16px a narrow V reads as a round blob
const FAVICON_APEX = { x: 32, y: 18 }; // apex sits high; the arms trail below

// Spacing is just under the probe diameter, so each arm blurs into one tapered
// stroke at small sizes instead of a row of separate dots.
function faviconProbes() {
  const dots = [{ ...FAVICON_APEX, r: 6, o: 1 }];
  const arm = [
    { d: 9.5, r: 5.4, o: 0.95 },
    { d: 19, r: 4.6, o: 0.85 },
    { d: 28.5, r: 3.8, o: 0.72 },
    { d: 38, r: 3, o: 0.58 },
  ];
  for (const dir of [-1, 1]) {
    for (const { d, r, o } of arm) {
      dots.push({
        x: FAVICON_APEX.x + dir * Math.sin(FAVICON_SPREAD) * d,
        y: FAVICON_APEX.y + Math.cos(FAVICON_SPREAD) * d,
        r,
        o,
      });
    }
  }
  return dots;
}

function faviconSvg() {
  const dots = faviconProbes()
    .map((p) => `    <circle cx="${round(p.x)}" cy="${round(p.y)}" r="${p.r}" opacity="${p.o}"/>`)
    .join("\n");
  const { x, y } = FAVICON_APEX;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FAVICON_BOX} ${FAVICON_BOX}" width="${FAVICON_BOX}" height="${FAVICON_BOX}">
  <defs>
    <radialGradient id="glow">
      <stop offset="0" stop-color="#00e5ff" stop-opacity="0.22"/>
      <stop offset="0.5" stop-color="#00e5ff" stop-opacity="0.06"/>
      <stop offset="1" stop-color="#00e5ff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="wake" x1="0" y1="${y}" x2="0" y2="${FAVICON_BOX}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#00e5ff" stop-opacity="0.34"/>
      <stop offset="0.35" stop-color="#00e5ff" stop-opacity="0.12"/>
      <stop offset="1" stop-color="#00e5ff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <circle cx="${x}" cy="${y + 14}" r="30" fill="url(#glow)"/>
  <path d="M${x - 3} ${y} H${x + 3} L${x + 9} ${FAVICON_BOX} H${x - 9} Z" fill="url(#wake)"/>
  <g fill="#00e5ff">
${dots}
  </g>
</svg>
`;
}

const round = (n) => Math.round(n * 100) / 100;

/** The same favicon on canvas, for the size preview. */
function drawFavicon(ctx, size) {
  const s = size / FAVICON_BOX;
  const { x, y } = FAVICON_APEX;
  ctx.save();
  ctx.scale(s, s);

  const glow = ctx.createRadialGradient(x, y + 14, 0, x, y + 14, 30);
  glow.addColorStop(0, "rgba(0,229,255,0.22)");
  glow.addColorStop(0.5, "rgba(0,229,255,0.06)");
  glow.addColorStop(1, "rgba(0,229,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, FAVICON_BOX, FAVICON_BOX);

  const wake = ctx.createLinearGradient(0, y, 0, FAVICON_BOX);
  wake.addColorStop(0, "rgba(0,229,255,0.34)");
  wake.addColorStop(0.35, "rgba(0,229,255,0.12)");
  wake.addColorStop(1, "rgba(0,229,255,0)");
  ctx.fillStyle = wake;
  ctx.beginPath();
  ctx.moveTo(x - 3, y);
  ctx.lineTo(x + 3, y);
  ctx.lineTo(x + 9, FAVICON_BOX);
  ctx.lineTo(x - 9, FAVICON_BOX);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#00e5ff";
  for (const p of faviconProbes()) {
    ctx.globalAlpha = p.o;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Favicon preview at the sizes browsers actually ask for, on light and dark
 * chrome, plus a 4x blow-up of the 16px raster so the pixel result is visible.
 */
function faviconSheet() {
  const sizes = [16, 24, 32, 48, 64];
  const gutter = 26;
  const rowH = 110;
  const width = 48 + sizes.reduce((a, s) => a + s + gutter, 0) + 128 + gutter;
  const canvas = createCanvas(width, rowH * 2 + 30);
  const ctx = canvas.getContext("2d");

  ["#f4f4f6", "#1c1c22"].forEach((chrome, row) => {
    ctx.fillStyle = chrome;
    ctx.fillRect(0, row * rowH + 15, width, rowH);
    const cy = row * rowH + 15 + rowH / 2 - 8;

    let x = 48;
    for (const size of sizes) {
      const tile = createCanvas(size, size);
      drawFavicon(tile.getContext("2d"), size);
      ctx.drawImage(tile, x, cy - size / 2, size, size);
      ctx.fillStyle = row === 0 ? "#55555f" : "#b0b0bc";
      ctx.font = `400 11px ${FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.fillText(String(size), x + size / 2, cy + 40);
      x += size + gutter;
    }

    // 16px rasterised, then blown up: what the tab strip actually shows.
    const px = createCanvas(16, 16);
    drawFavicon(px.getContext("2d"), 16);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(px, x, cy - 64, 128, 128);
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = row === 0 ? "#55555f" : "#b0b0bc";
    ctx.font = `400 11px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.fillText("16px, 8x", x + 64, cy + 76);
  });

  return canvas;
}

// ---------------------------------------------------------------------------

const VARIANTS = { a: variantA, b: variantB, c: variantC, d: variantD };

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

const writeText = (text, outPath) => {
  writeFileSync(outPath, text);
  console.log(`${outPath} (${Buffer.byteLength(text)} bytes)`);
};

if (argv.includes("--all")) {
  const outDir = getArg("out-dir", resolve(__dirname, "../../icon-proposals"));
  const keys = Object.keys(VARIANTS);
  for (const key of keys) write(renderVariant(key), resolve(outDir, `icon-${key}.png`));
  write(contactSheet(keys), resolve(outDir, "icon-sizes.png"));
  writeText(faviconSvg(), resolve(outDir, "favicon-b.svg"));
  write(faviconSheet(), resolve(outDir, "favicon-b-sizes.png"));
} else if (argv.includes("--favicon")) {
  const outDir = getArg("out-dir", resolve(__dirname, "../public"));
  writeText(faviconSvg(), resolve(outDir, "favicon.svg"));
} else {
  const key = getArg("variant", "b");
  const outDir = getArg("out-dir", resolve(__dirname, "../public"));
  const source = renderVariant(key);
  for (const size of SHIP_SIZES) write(resize(source, size), resolve(outDir, `icon-${size}.png`));
}

export { VARIANTS, SIZE };
