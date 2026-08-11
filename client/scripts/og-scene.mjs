// Shared scene renderer for the OG image generator.
//
// This is a faithful port of the in-game draw calls (GameCanvas.tsx) and the
// cosmetic skin registry (animations.ts) onto a node canvas, so promotional
// images look exactly like the real renderer: same grid, planet rings,
// production arcs, swarm paths, sun influence fields, and skins.
//
// Entity positions in a scene are in GRID coordinates (as stored server-side);
// the renderer multiplies by GRID_UNIT and applies the camera, just like the game.

// --- constants (mirror client/src/constants.ts) ---
export const GRID_UNIT = 120;
export const BG_COLOR = "#08080f";
export const GRID_COLOR = "#1a1a30";
export const CYAN = "#00e5ff";
export const PINK = "#ff2d78";
export const NEUTRAL_COLOR = "#33334e";
export const NEUTRAL_RING = "#5c5c8c";
export const NEUTRAL_TEXT = "#7878b8";
export const FONT_FAMILY = "'Helvetica Neue', Helvetica, Arial, sans-serif";

const MAX_LEVEL = 10;
// Mirrors PLANET_RADIUS and SUN_BODY_RADIUS_PX in client/src/constants.ts. Both are pinned
// there rather than derived, so both are literals here.
const PLANET_RADIUS = 38;
const SUN_RADIUS_GU = 8; // sun influence radius, grid units
const SUN_BODY_RADIUS_PX = 48;

export function hueToColor(hue) {
  return `hsl(${hue}, 80%, 60%)`;
}

const PROBE_PX = (r) => Math.max(12, r * 0.55);
const PROBE_FONT = (r) => `${PROBE_PX(r)}px ${FONT_FAMILY}`;

// The level gauge inside a planet's rim, mirroring client/src/planetGauge.ts: MAX_LEVEL
// slots, lit clockwise from the top, the rest half as long and nearly transparent. This
// card writes no level digit, so the gauge is the only place a planet's level shows.
const GAUGE_OUTER = PLANET_RADIUS - 1.5;
const GAUGE_LEN = Math.max(4, PLANET_RADIUS * 0.24);
const GAUGE_WIDTH = Math.max(1.8, PLANET_RADIUS * 0.085);
const GAUGE_UNLIT_ALPHA = 0.16;
const GAUGE_DIRS = Array.from({ length: MAX_LEVEL }, (_, i) => {
  const a = -Math.PI / 2 + (i / MAX_LEVEL) * Math.PI * 2;
  return { c: Math.cos(a), s: Math.sin(a) };
});

function drawGauge(ctx, cx, cy, level, color) {
  ctx.save();
  ctx.lineWidth = GAUGE_WIDTH;
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  for (let i = 0; i < MAX_LEVEL; i++) {
    const lit = i < level;
    const inner = GAUGE_OUTER - (lit ? GAUGE_LEN : GAUGE_LEN / 2);
    const d = GAUGE_DIRS[i];
    ctx.globalAlpha = lit ? 1 : GAUGE_UNLIT_ALPHA;
    ctx.beginPath();
    ctx.moveTo(cx + d.c * inner, cy + d.s * inner);
    ctx.lineTo(cx + d.c * GAUGE_OUTER, cy + d.s * GAUGE_OUTER);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Cosmetic skins — ported verbatim from client/src/animations.ts
// ---------------------------------------------------------------------------

function fireflyBody(ctx, cx, cy, bodyR, count, color, now) {
  const t = now;
  const numF = Math.min(60, 3 + Math.floor(count / 6));
  const range = bodyR + 10 + Math.min(count / 500, 1) * 25;
  ctx.fillStyle = color;
  for (let i = 0; i < numF; i++) {
    const seed = i * 97.531;
    const baseAngle = seed % 6.28;
    const baseDist = bodyR + 4 + ((seed * 0.3) % (range - bodyR));
    const wanderX = Math.sin(t * 0.002 + seed) * 5;
    const wanderY = Math.cos(t * 0.0025 + seed * 1.3) * 5;
    const x = cx + Math.cos(baseAngle + t * 0.0008) * baseDist + wanderX;
    const y = cy + Math.sin(baseAngle + t * 0.0008) * baseDist + wanderY;
    const blink = Math.max(0, Math.sin(t * 0.005 + seed * 2));
    ctx.beginPath();
    ctx.arc(x, y, 1.5 + blink * 1.5, 0, Math.PI * 2);
    ctx.globalAlpha = 0.2 + blink * 0.8;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function fireflyTransit(ctx, headX, headY, count, color, now, isSuper) {
  const t = now;
  const numF = Math.min(25, 3 + Math.floor(count / 12));
  const range = isSuper ? 14 : 8;
  ctx.fillStyle = color;
  for (let i = 0; i < numF; i++) {
    const seed = i * 97.531;
    const baseAngle = seed % 6.28;
    const baseDist = 3 + ((seed * 0.3) % range);
    const wanderX = Math.sin(t * 0.003 + seed) * 3;
    const wanderY = Math.cos(t * 0.004 + seed * 1.3) * 3;
    const x = headX + Math.cos(baseAngle + t * 0.002) * baseDist + wanderX;
    const y = headY + Math.sin(baseAngle + t * 0.002) * baseDist + wanderY;
    const blink = Math.max(0, Math.sin(t * 0.006 + seed * 2));
    ctx.beginPath();
    ctx.arc(x, y, (isSuper ? 2.5 : 1.5) + blink * 1.5, 0, Math.PI * 2);
    ctx.globalAlpha = 0.2 + blink * 0.8;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawChevron(ctx, lx, ly, travel, perArm, spacing, dotR, flapAmp, now, seed, leadAlpha) {
  const back = travel + Math.PI;
  const spread = 0.5;
  ctx.globalAlpha = leadAlpha;
  ctx.beginPath();
  ctx.arc(lx, ly, dotR + 0.4, 0, Math.PI * 2);
  ctx.fill();
  for (let arm = 0; arm < 2; arm++) {
    const dir = back + (arm === 0 ? spread : -spread);
    const perpX = Math.cos(dir + Math.PI / 2);
    const perpY = Math.sin(dir + Math.PI / 2);
    for (let i = 1; i <= perArm; i++) {
      const d = i * spacing;
      const flap = Math.sin(now * 0.008 + i * 0.7 + seed) * flapAmp;
      const x = lx + Math.cos(dir) * d + perpX * flap;
      const y = ly + Math.sin(dir) * d + perpY * flap;
      ctx.globalAlpha = Math.max(0.25, leadAlpha - i / (perArm + 1));
      ctx.beginPath();
      ctx.arc(x, y, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function vFormationBody(ctx, cx, cy, bodyR, count, color, now) {
  const numFlocks = Math.min(4, 1 + Math.floor(count / 40));
  const perArm = Math.min(5, 1 + Math.floor(count / 30));
  const orbit = bodyR + 12 + Math.min(count / 500, 1) * 20;
  ctx.fillStyle = color;
  for (let f = 0; f < numFlocks; f++) {
    const seed = f * 2.399;
    const orbA = now * 0.0006 + (f / numFlocks) * Math.PI * 2;
    const lx = cx + Math.cos(orbA) * orbit;
    const ly = cy + Math.sin(orbA) * orbit;
    const travel = orbA + Math.PI / 2;
    drawChevron(ctx, lx, ly, travel, perArm, 4, 1.6, 1, now, seed, 0.9);
  }
  ctx.globalAlpha = 1;
}

function vFormationTransit(ctx, headX, headY, count, color, now, isSuper, angle) {
  const perArm = Math.min(8, 1 + Math.floor(count / 15));
  const spacing = isSuper ? 5 : 3.5;
  const dotR = isSuper ? 2.2 : 1.4;
  const flapAmp = isSuper ? 1.2 : 0.8;
  ctx.fillStyle = color;
  drawChevron(ctx, headX, headY, angle, perArm, spacing, dotR, flapAmp, now, 0, 1);
  ctx.globalAlpha = 1;
}

function electricScatterBody(ctx, cx, cy, bodyR, count, color, now) {
  const numDots = Math.min(50, 3 + Math.floor(count / 8));
  const range = bodyR + 8 + Math.min(count / 500, 1) * 28;
  ctx.fillStyle = color;
  for (let i = 0; i < numDots; i++) {
    const seed = i * 41.17;
    const baseAngle = ((seed * 2.618) % (Math.PI * 2)) + now * 0.0005;
    const baseDist = bodyR + 3 + ((seed * 0.4) % (range - bodyR));
    const jitterX = Math.sin(now * 0.01 + seed * 7) * 4;
    const jitterY = Math.cos(now * 0.012 + seed * 5) * 4;
    const x = cx + Math.cos(baseAngle) * baseDist + jitterX;
    const y = cy + Math.sin(baseAngle) * baseDist + jitterY;
    const flash = Math.abs(Math.sin(now * 0.006 + seed * 3));
    ctx.beginPath();
    ctx.arc(x, y, 1.3 + flash * 1.5, 0, Math.PI * 2);
    ctx.globalAlpha = 0.2 + flash * 0.7;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function electricScatterTransit(ctx, headX, headY, count, color, now, isSuper) {
  const numDots = Math.min(25, 3 + Math.floor(count / 12));
  const range = isSuper ? 14 : 8;
  ctx.fillStyle = color;
  for (let i = 0; i < numDots; i++) {
    const seed = i * 41.17;
    const baseAngle = seed % 6.28;
    const baseDist = 3 + ((seed * 0.3) % range);
    const jitterX = Math.sin(now * 0.01 + seed * 7) * (isSuper ? 6 : 3);
    const jitterY = Math.cos(now * 0.012 + seed * 5) * (isSuper ? 6 : 3);
    const x = headX + Math.cos(baseAngle) * baseDist + jitterX;
    const y = headY + Math.sin(baseAngle) * baseDist + jitterY;
    const flash = Math.abs(Math.sin(now * 0.008 + seed * 3));
    ctx.beginPath();
    ctx.arc(x, y, (isSuper ? 2.5 : 1.5) + flash, 0, Math.PI * 2);
    ctx.globalAlpha = 0.3 + flash * 0.6;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export const ANIMATIONS = [
  { id: 0, label: "None" },
  { id: 1, label: "Firefly", drawBody: fireflyBody, drawTransit: fireflyTransit },
  { id: 2, label: "V-Formation", drawBody: vFormationBody, drawTransit: vFormationTransit },
  { id: 3, label: "Electric Scatter", drawBody: electricScatterBody, drawTransit: electricScatterTransit },
];

export function getAnimation(id) {
  return ANIMATIONS[id] ?? ANIMATIONS[0];
}

// ---------------------------------------------------------------------------
// Scene rendering
// ---------------------------------------------------------------------------

/**
 * A scene describes one frozen frame of the game:
 *   camera:  { x, y, zoom }        world pixels (grid * GRID_UNIT) and zoom
 *   now:     fixed animation clock (ms) so output is deterministic
 *   players: { key: { hue, animation } }, key "me" is the viewer
 *   suns:    [{ x, y, owner, probes }]
 *   planets: [{ x, y, level, owner, probes, arc }]   arc = production fraction 0..1
 *   swarms:  [{ sx, sy, tx, ty, t, probes, owner, isSuper, hideLabel }]
 *                                     t = flight progress 0..1
 *                                     hideLabel drops the probe count (icons)
 *   blackHoles: [{ x, y, owner, probes }]
 *   impacts: [{ x, y, r, color, t }]  a swarm landing: t 0..1 through the shockwave
 *   halos:   [{ x, y, r, color }]     the "under attack" pulse halo (strategic map cue)
 */
export function renderScene(ctx, W, H, scene) {
  const { camera: cam, now, players } = scene;
  const colorOf = (owner) =>
    owner == null ? NEUTRAL_RING : hueToColor(players[owner].hue);
  const animOf = (owner) => getAnimation(owner == null ? 0 : players[owner].animation ?? 0);
  const fillOf = (owner) =>
    owner == null ? NEUTRAL_COLOR : owner === "me" ? "#0a1a2a" : "#1a0a1a";

  ctx.fillStyle = BG_COLOR;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  const left = cam.x - W / 2 / cam.zoom;
  const right = cam.x + W / 2 / cam.zoom;
  const top = cam.y - H / 2 / cam.zoom;
  const bottom = cam.y + H / 2 / cam.zoom;

  // --- grid (adaptive spacing, as in GameCanvas) ---
  let gridSize = GRID_UNIT;
  while (gridSize * cam.zoom < 6) gridSize *= 2;
  ctx.strokeStyle = GRID_COLOR;
  ctx.lineWidth = 1 / cam.zoom; // keep a crisp 1px line at any zoom
  const startX = Math.floor(left / gridSize) * gridSize;
  const startY = Math.floor(top / gridSize) * gridSize;
  ctx.beginPath();
  for (let x = startX; x <= right; x += gridSize) {
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
  }
  for (let y = startY; y <= bottom; y += gridSize) {
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
  }
  ctx.stroke();

  // --- sun influence fields (semi-transparent owner-colored disks) ---
  for (const sun of scene.suns ?? []) {
    ctx.save();
    ctx.globalAlpha = 0.11;
    ctx.fillStyle = sun.owner == null ? "#b0b0c0" : colorOf(sun.owner);
    ctx.beginPath();
    ctx.arc(sun.x * GRID_UNIT, sun.y * GRID_UNIT, SUN_RADIUS_GU * GRID_UNIT, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // --- "under attack" halo: the pulsing glow the strategic map puts on a
  // contested body, as a soft disk behind it. ---
  for (const h of scene.halos ?? []) {
    const px = h.x * GRID_UNIT;
    const py = h.y * GRID_UNIT;
    const g = ctx.createRadialGradient(px, py, h.r * 0.6, px, py, h.r * 3.2);
    g.addColorStop(0, hexAlpha(h.color, 0.42));
    g.addColorStop(0.45, hexAlpha(h.color, 0.14));
    g.addColorStop(1, hexAlpha(h.color, 0));
    ctx.save();
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, h.r * 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // --- impact shockwaves, behind the bodies so garrison counts stay legible ---
  for (const a of scene.impacts ?? []) drawImpactBehind(ctx, a);

  // --- black holes (event horizon + owner rim + megaprobe garrison) ---
  for (const bh of scene.blackHoles ?? []) {
    const px = bh.x * GRID_UNIT;
    const py = bh.y * GRID_UNIT;
    const r = SUN_BODY_RADIUS_PX;
    const ring = colorOf(bh.owner);
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = "#000000";
    ctx.fill();
    ctx.strokeStyle = ring;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = bh.owner == null ? NEUTRAL_TEXT : ring;
    ctx.font = PROBE_FONT(SUN_BODY_RADIUS_PX);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(bh.probes ?? 0), px, py);
  }

  // --- planets ---
  for (const p of scene.planets ?? []) {
    const px = p.x * GRID_UNIT;
    const py = p.y * GRID_UNIT;
    const r = PLANET_RADIUS;
    const ring = colorOf(p.owner);

    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = fillOf(p.owner);
    ctx.fill();
    ctx.strokeStyle = ring;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // level gauge, in the same colour as the garrison count
    drawGauge(ctx, px, py, p.level, p.owner == null ? NEUTRAL_TEXT : ring);

    // production clock arc (owned planets only)
    if (p.owner != null) {
      ctx.beginPath();
      ctx.arc(px, py, r + 4, -Math.PI / 2, -Math.PI / 2 + (p.arc ?? 0.4) * Math.PI * 2);
      ctx.strokeStyle = ring;
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.lineCap = "butt";
    }

    ctx.fillStyle = p.owner == null ? NEUTRAL_TEXT : ring;
    ctx.font = PROBE_FONT(r);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(p.probes), px, py);

    // upgrade-affordable pulse ring (frozen mid-pulse)
    if (p.pulse) {
      const pulse = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(now * 0.005));
      const pulseRadius = r + 4 + 3 * (0.5 + 0.5 * Math.sin(now * 0.004));
      ctx.beginPath();
      ctx.arc(px, py, pulseRadius, 0, Math.PI * 2);
      ctx.strokeStyle = ring;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (p.owner != null) {
      animOf(p.owner).drawBody?.(ctx, px, py, r, p.probes, ring, now);
    }
  }

  // --- swarms in flight ---
  const drawSwarm = (s) => {
    const sx = s.sx * GRID_UNIT;
    const sy = s.sy * GRID_UNIT;
    const tx = s.tx * GRID_UNIT;
    const ty = s.ty * GRID_UNIT;
    const color = colorOf(s.owner);
    const isSuper = Boolean(s.isSuper);
    const pathWidth = isSuper ? 3 : 1.75;
    const brightWidth = isSuper ? 4.5 : 2.75;
    const dotRadius = isSuper ? 4.5 : 2.5;

    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = color;
    ctx.lineWidth = pathWidth;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    const headX = sx + (tx - sx) * s.t;
    const headY = sy + (ty - sy) * s.t;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = brightWidth;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(headX, headY);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(headX, headY, dotRadius, 0, Math.PI * 2);
    ctx.fill();

    if (!s.hideLabel) {
      ctx.globalAlpha = 0.6;
      ctx.font = `${Math.max(10, isSuper ? 13 : 11)}px ${FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(String(s.probes), headX, headY - (isSuper ? 9 : 7));
      ctx.globalAlpha = 1;
    }

    const angle = Math.atan2(ty - sy, tx - sx);
    animOf(s.owner).drawTransit?.(ctx, headX, headY, s.probes, color, now, isSuper, angle);
  };
  for (const s of scene.swarms ?? []) if (!s.isSuper) drawSwarm(s);

  // --- suns (drawn over planets and planet swarms, as in game) ---
  for (const sun of scene.suns ?? []) {
    const px = sun.x * GRID_UNIT;
    const py = sun.y * GRID_UNIT;
    const r = SUN_BODY_RADIUS_PX;
    const ring = colorOf(sun.owner);

    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = fillOf(sun.owner);
    ctx.fill();
    ctx.strokeStyle = ring;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = sun.owner == null ? NEUTRAL_TEXT : ring;
    ctx.font = PROBE_FONT(SUN_BODY_RADIUS_PX);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(sun.probes), px, py);

    if (sun.owner != null) {
      animOf(sun.owner).drawBody?.(ctx, px, py, r, sun.probes, ring, now);
    }
  }

  for (const s of scene.swarms ?? []) if (s.isSuper) drawSwarm(s);

  // --- debris thrown off by each impact, on top of the bodies ---
  for (const a of scene.impacts ?? []) drawImpactFront(ctx, a);

  ctx.restore();
}

/**
 * Expanding shockwave in the attacker's color, drawn *behind* the struck body:
 * a rushing ring plus a hot inner flare. Derived from the black-hole collapse
 * animation, kept clear of the body center so the garrison count stays readable.
 */
function drawImpactBehind(ctx, a) {
  const x = a.x * GRID_UNIT;
  const y = a.y * GRID_UNIT;
  const r = a.r ?? SUN_BODY_RADIUS_PX;
  const ease = 1 - (1 - a.t) * (1 - a.t); // fast out, settling
  ctx.save();

  // Hot flare hugging the body.
  const flareR = r * (1.15 + 0.9 * ease);
  const g = ctx.createRadialGradient(x, y, r * 0.5, x, y, flareR);
  g.addColorStop(0, hexAlpha(a.color, 0.85 * (1 - a.t * 0.6)));
  g.addColorStop(0.55, hexAlpha(a.color, 0.3 * (1 - a.t * 0.6)));
  g.addColorStop(1, hexAlpha(a.color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, flareR, 0, Math.PI * 2);
  ctx.fill();

  // Shockwave ring rushing outward and thinning as it goes.
  ctx.globalAlpha = 0.95 * (1 - ease * 0.5);
  ctx.beginPath();
  ctx.arc(x, y, r * (1.05 + 2.1 * ease), 0, Math.PI * 2);
  ctx.strokeStyle = a.color;
  ctx.lineWidth = 2 + 7 * (1 - ease);
  ctx.stroke();

  // White-hot leading edge, just inside the ring.
  ctx.globalAlpha = 0.55 * (1 - ease);
  ctx.beginPath();
  ctx.arc(x, y, r * (1.05 + 2.1 * ease) - 2, 0, Math.PI * 2);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

/** Debris specks flung radially outward from an impact, in the attacker's color. */
function drawImpactFront(ctx, a) {
  const x = a.x * GRID_UNIT;
  const y = a.y * GRID_UNIT;
  const r = a.r ?? SUN_BODY_RADIUS_PX;
  const ease = 1 - (1 - a.t) * (1 - a.t);
  const n = 22;
  ctx.save();
  ctx.fillStyle = a.color;
  for (let i = 0; i < n; i++) {
    const seed = i * 73.13;
    const angle = (seed % (Math.PI * 2)) + i * 0.29;
    const spread = 0.55 + ((seed * 0.37) % 1); // per-speck velocity
    const d = r * (1.1 + 2.4 * ease * spread);
    const px = x + Math.cos(angle) * d;
    const py = y + Math.sin(angle) * d;
    ctx.globalAlpha = Math.max(0, (1 - ease * spread) * 0.9);
    ctx.beginPath();
    ctx.arc(px, py, 1 + 2.2 * (1 - ease), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** `hsl(h, s%, l%)` or `#rrggbb` → same color at the given alpha. */
function hexAlpha(color, alpha) {
  const hsl = color.match(/^hsl\(\s*([\d.]+)[,\s]+([\d.]+)%[,\s]+([\d.]+)%\s*\)$/);
  if (hsl) return `hsla(${hsl[1]}, ${hsl[2]}%, ${hsl[3]}%, ${alpha})`;
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  return color;
}

// ---------------------------------------------------------------------------
// Overlay helpers (title, tagline, scrims)
// ---------------------------------------------------------------------------

/** Draw text with letter tracking (canvas has no letter-spacing in all builds). */
export function drawTracked(ctx, text, x, y, tracking, align = "left") {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * (text.length - 1);
  let cursor = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, cursor, y);
    cursor += widths[i] + tracking;
  });
  ctx.textAlign = prevAlign;
  return total;
}

/** Cyan glow title in the landing-screen style (weight 900, wide tracking). */
export function drawTitle(ctx, text, x, y, size, { align = "left", tracking = null, color = CYAN } = {}) {
  const track = tracking ?? size * 0.2;
  ctx.save();
  ctx.font = `900 ${size}px ${FONT_FAMILY}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color;
  // Two glow passes ≈ the CSS text-shadow stack on the landing screen.
  ctx.shadowColor = "rgba(0,229,255,0.5)";
  ctx.shadowBlur = size * 0.55;
  drawTracked(ctx, text, x, y, track, align);
  ctx.shadowColor = "rgba(0,229,255,0.25)";
  ctx.shadowBlur = size * 1.1;
  drawTracked(ctx, text, x, y, track, align);
  ctx.shadowBlur = 0;
  drawTracked(ctx, text, x, y, track, align);
  ctx.restore();
}

/** Linear scrim so overlay text stays readable over busy artwork. */
export function drawScrim(ctx, W, H, { from, to, x0, y0, x1, y1, stops }) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  if (stops) for (const [o, c] of stops) g.addColorStop(o, c);
  else {
    g.addColorStop(0, from);
    g.addColorStop(1, to);
  }
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** Edge vignette — pulls the eye to the action and darkens busy corners. */
export function drawVignette(ctx, W, H, strength = 0.55) {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.72);
  g.addColorStop(0, "rgba(8,8,15,0)");
  g.addColorStop(1, `rgba(8,8,15,${strength})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}
