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
   * styles that draw nothing on swarms (e.g. "None").
   */
  drawTransit?: (
    ctx: CanvasRenderingContext2D,
    headX: number,
    headY: number,
    count: number,
    color: string,
    now: number,
    isSuper: boolean,
  ) => void;
}

// --- Firefly: blinking, wandering dots (ported from probe-animations-preview-v4.html) ---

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
  const range = bodyR + 10 + (count / 500) * 25;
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

export const ANIMATIONS: Animation[] = [
  { id: 0, label: "None" },
  { id: 1, label: "Firefly", price: 100, drawBody: fireflyBody, drawTransit: fireflyTransit },
];

/** Resolve a stored animation id to its registry entry, falling back to "None". */
export function getAnimation(id: number): Animation {
  return ANIMATIONS[id] ?? ANIMATIONS[0];
}

/** Credit price of a skin (mirror of server `skin_price_credits`). 0 = free. */
export function skinPrice(id: number): number {
  return getAnimation(id).price ?? 0;
}
