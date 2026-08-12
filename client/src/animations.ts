// Entity animation registry.
//
// This is the single source of truth for cosmetic animation styles applied to a
// player's entities (planets, suns, probe/superprobe swarms). The UI selector
// (UserPanel) and the renderer (GameCanvas) both derive from `ANIMATIONS`, and
// the server only validates the chosen id against the registry length
// (`ANIMATION_COUNT` in server/spacetimedb/src/lib.rs).
//
// To add a new style: append one `{ id, label, drawBody?, drawTransit? }` entry
// here (id = next index) and bump `ANIMATION_COUNT` on the server. Nothing else
// needs to change — the selector and renderer pick it up automatically.

export interface Animation {
  /** Matches the stored `Player.animation` value (= index in `ANIMATIONS`). */
  id: number;
  /** Shown in the animation selector. */
  label: string;
  /**
   * Credit price to buy this skin (must mirror server `skin_price_credits`).
   * Omitted/0 for id 0 ("None"), which is free and never purchased.
   */
  price?: number;
  /**
   * Decorate a planet or sun, centered on its body. Omit for styles that draw
   * nothing on bodies (e.g. "None").
   */
  drawBody?: (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    bodyR: number,
    count: number,
    color: string,
    now: number,
  ) => void;
  /**
   * Decorate a probe/superprobe swarm at its current head position. Omit for
   * styles that draw nothing on swarms (e.g. "None"). `angle` is the swarm's
   * travel direction in radians (atan2 of target - source); styles that don't
   * care about heading can ignore it.
   */
  drawTransit?: (
    ctx: CanvasRenderingContext2D,
    headX: number,
    headY: number,
    count: number,
    color: string,
    now: number,
    isSuper: boolean,
    angle: number,
  ) => void;
}

// --- Firefly: blinking, wandering dots ---

function fireflyBody(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bodyR: number,
  count: number,
  color: string,
  now: number,
): void {
  const t = now;
  const numF = Math.min(60, 3 + Math.floor(count / 6));
  // Grow the halo with swarm size but plateau at the 500-probe size so large
  // counts don't enlarge the animation without bound.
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

function fireflyTransit(
  ctx: CanvasRenderingContext2D,
  headX: number,
  headY: number,
  count: number,
  color: string,
  now: number,
  isSuper: boolean,
): void {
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

// --- V-Formation Dots: flocks of dots flying in a chevron (like migrating birds) ---

/**
 * Draw one chevron of dots: a lead dot at (lx, ly) with two arms fanning
 * backward relative to `travel` (radians). Each dot gently "flaps" perpendicular
 * to its arm and fades toward the tail.
 */
function drawChevron(
  ctx: CanvasRenderingContext2D,
  lx: number,
  ly: number,
  travel: number,
  perArm: number,
  spacing: number,
  dotR: number,
  flapAmp: number,
  now: number,
  seed: number,
  leadAlpha: number,
): void {
  const back = travel + Math.PI;
  const spread = 0.5; // ~29° between each arm and the tail axis
  // Lead dot.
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

function vFormationBody(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bodyR: number,
  count: number,
  color: string,
  now: number,
): void {
  const numFlocks = Math.min(4, 1 + Math.floor(count / 40));
  const perArm = Math.min(5, 1 + Math.floor(count / 30));
  // Plateau the orbit radius at the 500-probe size (see fireflyBody).
  const orbit = bodyR + 12 + Math.min(count / 500, 1) * 20;
  ctx.fillStyle = color;
  for (let f = 0; f < numFlocks; f++) {
    const seed = f * 2.399;
    const orbA = now * 0.0006 + (f / numFlocks) * Math.PI * 2;
    const lx = cx + Math.cos(orbA) * orbit;
    const ly = cy + Math.sin(orbA) * orbit;
    // Flock travels along the orbit tangent (counter-clockwise).
    const travel = orbA + Math.PI / 2;
    drawChevron(ctx, lx, ly, travel, perArm, 4, 1.6, 1, now, seed, 0.9);
  }
  ctx.globalAlpha = 1;
}

function vFormationTransit(
  ctx: CanvasRenderingContext2D,
  headX: number,
  headY: number,
  count: number,
  color: string,
  now: number,
  isSuper: boolean,
  angle: number,
): void {
  const perArm = Math.min(8, 1 + Math.floor(count / 15));
  const spacing = isSuper ? 5 : 3.5;
  const dotR = isSuper ? 2.2 : 1.4;
  const flapAmp = isSuper ? 1.2 : 0.8;
  ctx.fillStyle = color;
  drawChevron(ctx, headX, headY, angle, perArm, spacing, dotR, flapAmp, now, 0, 1);
  ctx.globalAlpha = 1;
}

// --- Electric Scatter: dots jitter erratically with electric flashes (ported from preview-v4) ---

function electricScatterBody(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bodyR: number,
  count: number,
  color: string,
  now: number,
): void {
  const numDots = Math.min(50, 3 + Math.floor(count / 8));
  // Plateau the scatter radius at the 500-probe size (see fireflyBody).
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

function electricScatterTransit(
  ctx: CanvasRenderingContext2D,
  headX: number,
  headY: number,
  count: number,
  color: string,
  now: number,
  isSuper: boolean,
): void {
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

// --- Gyro Halo: counter-rotating rings of tick marks, banked to the travel axis ---

/**
 * A ring of tick marks around (cx, cy), squashed to `squash` and turned by `tilt`, so a
 * flat top-down canvas reads as a ring standing at an angle. Ticks on the half of the
 * ring travelling away are thinner and dimmer, which is the only depth cue: there is no
 * z-order here, just alpha and line width.
 */
function drawGyroRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  tilt: number,
  squash: number,
  spin: number,
  ticks: number,
  tickLen: number,
  color: string,
  alphaMax: number,
): void {
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  ctx.strokeStyle = color;
  for (let i = 0; i < ticks; i++) {
    const p = (i / ticks) * Math.PI * 2 + spin;
    const lx = Math.cos(p) * r;
    const ly = Math.sin(p) * r * squash;
    const x = cx + lx * ct - ly * st;
    const y = cy + lx * st + ly * ct;
    const depth = 0.5 + 0.5 * Math.sin(p);
    // The tick lies along the local tangent, squashed and turned with the ring.
    const tp = p + Math.PI / 2;
    const tlx = Math.cos(tp) * tickLen;
    const tly = Math.sin(tp) * tickLen * squash;
    const dx = tlx * ct - tly * st;
    const dy = tlx * st + tly * ct;
    ctx.globalAlpha = alphaMax * (0.3 + depth * 0.7);
    ctx.lineWidth = 1 + depth * 1.2;
    ctx.beginPath();
    ctx.moveTo(x - dx / 2, y - dy / 2);
    ctx.lineTo(x + dx / 2, y + dy / 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function gyroHaloBody(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bodyR: number,
  count: number,
  color: string,
  now: number,
): void {
  // Plateau the outer radii at the 500-probe size (see fireflyBody).
  const reach = Math.min(count / 500, 1) * 12;
  drawGyroRing(ctx, cx, cy, bodyR + 8, 0.35, 0.42, now * 0.0011, 18, 5, color, 0.75);
  drawGyroRing(ctx, cx, cy, bodyR + 16 + reach, 1.5, 0.3, -now * 0.0008, 22, 6, color, 0.6);
  // A third ring only once the body holds enough probes to be worth the extra 26 strokes.
  if (count >= 120) {
    drawGyroRing(ctx, cx, cy, bodyR + 25 + reach, 2.5, 0.5, now * 0.0005, 26, 4, color, 0.45);
  }
}

function gyroHaloTransit(
  ctx: CanvasRenderingContext2D,
  headX: number,
  headY: number,
  count: number,
  color: string,
  now: number,
  isSuper: boolean,
  angle: number,
): void {
  const r = (isSuper ? 22 : 17) + Math.min(count / 500, 1) * 4;
  const ticks = isSuper ? 18 : 14;
  // The first ring lies in the travel axis, the second stands across it and turns the
  // other way, so the pair reads as a gyroscope carried along rather than as one halo.
  drawGyroRing(ctx, headX, headY, r, angle, 0.34, now * 0.0022, ticks, isSuper ? 7 : 6, color, 0.95);
  drawGyroRing(
    ctx,
    headX,
    headY,
    r * 0.7,
    angle + 1.2,
    0.28,
    -now * 0.0016,
    ticks,
    isSuper ? 5.5 : 4.5,
    color,
    0.7,
  );
}

export const ANIMATIONS: Animation[] = [
  { id: 0, label: "None" },
  { id: 1, label: "Firefly", price: 150, drawBody: fireflyBody, drawTransit: fireflyTransit },
  {
    id: 2,
    label: "V-Formation",
    price: 200,
    drawBody: vFormationBody,
    drawTransit: vFormationTransit,
  },
  {
    id: 3,
    label: "Electric Scatter",
    price: 100,
    drawBody: electricScatterBody,
    drawTransit: electricScatterTransit,
  },
  {
    id: 4,
    label: "Gyro Halo",
    price: 400,
    drawBody: gyroHaloBody,
    drawTransit: gyroHaloTransit,
  },
];

/** Resolve a stored animation id to its registry entry, falling back to "None". */
export function getAnimation(id: number): Animation {
  return ANIMATIONS[id] ?? ANIMATIONS[0];
}

/** Credit price of a skin (mirror of server `skin_price_credits`). 0 = free. */
export function skinPrice(id: number): number {
  return getAnimation(id).price ?? 0;
}
