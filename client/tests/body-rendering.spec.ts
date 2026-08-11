import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, execSql, querySql, getIdentityFromPage } from "./helpers/test-utils";
import { MAX_LEVEL, PLANET_RADIUS, SUN_BODY_RADIUS_PX } from "../src/constants";
import { PLANET_GAUGE, litOnlyRadius } from "../src/planetGauge";

// Suns and black holes are drawn so they cannot be mistaken for a planet: a sun is a
// disc filled in its owner's colour, a black hole is a black disc with arcs of
// infalling matter around it. A planet writes two numbers on itself, its garrison and
// its level under it, and marks the same level again on ten tick slots around its rim.
// All of it is canvas-only, so the checks read pixels back out of the canvas rather than
// looking for DOM.

const GRID_UNIT = 120;
const BH_ARC_R = 1.25; // innermost arc, BH_ARCS[0].radius

type Pt = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

const cell = (row: unknown, index: number, key: string): number =>
  Number(Array.isArray(row) ? row[index] : (row as Record<string, unknown>)[key]);

/** Canvas pixels at the given viewport points, as [r, g, b]. */
async function samplePixels(page: Page, points: Pt[]): Promise<number[][]> {
  return page.evaluate((pts) => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d")!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return pts.map((p) => {
      const x = Math.round((p.x - rect.left) * scaleX);
      const y = Math.round((p.y - rect.top) * scaleY);
      const d = ctx.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    });
  }, points);
}

/**
 * Rows of the canvas that carry label ink, as offsets in viewport px from `centre.y`.
 * Only a column `halfWidth` px either side of `centre.x` is read, and only rows within
 * `halfHeight`. Ink is anything brighter than the grid background (#08080f) and a
 * planet's fill (#0a1a2a), which the owner-coloured labels always are.
 */
async function inkRows(page: Page, centre: Pt, halfWidth: number, halfHeight: number): Promise<number[]> {
  return page.evaluate(
    ({ centre, halfWidth, halfHeight }) => {
      const canvas = document.querySelector("canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d")!;
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const x0 = Math.round((centre.x - halfWidth - rect.left) * scaleX);
      const y0 = Math.round((centre.y - halfHeight - rect.top) * scaleY);
      const w = Math.max(1, Math.round(halfWidth * 2 * scaleX));
      const h = Math.max(1, Math.round(halfHeight * 2 * scaleY));
      const d = ctx.getImageData(x0, y0, w, h).data;
      const out: number[] = [];
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
          const i = (row * w + col) * 4;
          if (Math.max(d[i], d[i + 1], d[i + 2]) > 90) {
            out.push(row / scaleY - halfHeight);
            break;
          }
        }
      }
      return out;
    },
    { centre, halfWidth, halfHeight },
  );
}

/**
 * Zoom by whole wheel notches (0.9 out, 1.1 in) with the cursor parked on `at`. The
 * handler re-anchors the world point under the cursor, so zooming at the point the
 * body sits on leaves it exactly where it is.
 */
async function zoomBy(page: Page, at: Pt, notches: number, out: boolean) {
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < notches; i++) {
    await page.mouse.wheel(0, out ? 300 : -300);
    await page.waitForTimeout(20);
  }
}

/**
 * Drag empty space until the camera has moved by (dxWorld, dyWorld). One drag cannot
 * cross more than the window, so this repeats: press, drag, release, and go back to
 * the start without a button held, which moves nothing. The camera follows the delta
 * between consecutive move events, so the drags telescope and the total is exact.
 */
async function panWorldBy(page: Page, box: Box, start: Pt, dxWorld: number, dyWorld: number, zoom: number) {
  let remX = -dxWorld * zoom;
  let remY = -dyWorld * zoom;
  const step = Math.round(Math.min(box.width, box.height) * 0.3);
  for (let guard = 0; guard < 80 && (Math.abs(remX) >= 1 || Math.abs(remY) >= 1); guard++) {
    const dx = Math.round(Math.max(-step, Math.min(step, remX)));
    const dy = Math.round(Math.max(-step, Math.min(step, remY)));
    if (dx === 0 && dy === 0) break;
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + dx, start.y + dy, { steps: 3 });
    await page.mouse.up();
    remX -= dx;
    remY -= dy;
  }
  await page.waitForTimeout(600); // let the chunk subscription catch up
}

/**
 * A point to start the pan drag from. Pressing on a body you own starts a launch
 * instead of a pan, so this keeps clear of your own planets and suns.
 */
function safeStart(box: Box, camX: number, camY: number, zoom: number, mine: Pt[]): Pt {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const offsets = [
    { x: box.width * 0.3, y: 0 },
    { x: -box.width * 0.3, y: 0 },
    { x: 0, y: box.height * 0.3 },
    { x: 0, y: -box.height * 0.3 },
  ];
  for (const o of offsets) {
    const wx = camX + o.x / zoom;
    const wy = camY + o.y / zoom;
    if (mine.every((m) => Math.hypot(m.x - wx, m.y - wy) > 100 / zoom)) {
      return { x: Math.round(cx + o.x), y: Math.round(cy + o.y) };
    }
  }
  return { x: Math.round(cx + offsets[0].x), y: Math.round(cy + offsets[0].y) };
}

/** Home position (world px) of the player this page is signed in as. */
async function homeOf(page: Page): Promise<Pt | null> {
  const hex = await getIdentityFromPage(page);
  if (!hex) return null;
  const rows = await querySql(`SELECT home_x, home_y FROM player WHERE identity = x'${hex}'`);
  if (rows.length === 0) return null;
  return { x: cell(rows[0], 0, "home_x") * GRID_UNIT, y: cell(rows[0], 1, "home_y") * GRID_UNIT };
}

/** Bodies owned by this player, in world px, so the pan does not grab one. */
async function myBodies(page: Page): Promise<Pt[]> {
  const hex = await getIdentityFromPage(page);
  if (!hex) return [];
  const rows = await querySql(
    `SELECT position_x, position_y FROM planet WHERE owner_id = x'${hex}'`,
  );
  return rows.map((r) => ({
    x: cell(r, 0, "position_x") * GRID_UNIT,
    y: cell(r, 1, "position_y") * GRID_UNIT,
  }));
}

test.describe("Body rendering", () => {
  test("a sun draws as a disc filled in its owner's colour", async ({ page }) => {
    test.setTimeout(90000);
    await enterGame(page);
    await page.waitForTimeout(3000);

    const home = await homeOf(page);
    expect(home).not.toBeNull();
    const suns = await querySql("SELECT position_x, position_y FROM sun");
    test.skip(suns.length === 0, "no sun in this world");

    const targets = suns.map((r) => ({
      x: cell(r, 0, "position_x") * GRID_UNIT,
      y: cell(r, 1, "position_y") * GRID_UNIT,
    }));
    targets.sort(
      (a, b) => Math.hypot(a.x - home!.x, a.y - home!.y) - Math.hypot(b.x - home!.x, b.y - home!.y),
    );
    const sun = targets[0];

    const box = (await page.locator("canvas").boundingBox())!;
    const start = safeStart(box, home!.x, home!.y, 1, await myBodies(page));
    await panWorldBy(page, box, start, sun.x - home!.x, sun.y - home!.y, 1);
    await page.waitForTimeout(1200);

    // The sun is now at the centre of the canvas. Sample off the vertical axis so the
    // garrison count, which is knocked out of the body in the background colour, is
    // not what gets read.
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const points = [60, 120, 240, 300].map((deg) => {
      const a = (deg * Math.PI) / 180;
      return {
        x: cx + Math.cos(a) * SUN_BODY_RADIUS_PX * 0.6,
        y: cy + Math.sin(a) * SUN_BODY_RADIUS_PX * 0.6,
      };
    });
    const pixels = await samplePixels(page, points);

    // Every sample sits on the filled body. A planet's fill is #0a1a2a / #1a0a1a and the
    // background is #08080f, so nothing else on the map reaches this brightness.
    for (const [r, g, b] of pixels) {
      expect(Math.max(r, g, b)).toBeGreaterThan(120);
    }
  });

  test("a black hole draws a black core ringed by infalling arcs", async ({ page }) => {
    test.setTimeout(120000);
    await enterGame(page);
    await page.waitForTimeout(3000);

    const home = await homeOf(page);
    expect(home).not.toBeNull();
    const holes = await querySql("SELECT position_x, position_y FROM black_hole");
    test.skip(holes.length === 0, "no black hole in this world");

    const targets = holes.map((r) => ({
      x: cell(r, 0, "position_x") * GRID_UNIT,
      y: cell(r, 1, "position_y") * GRID_UNIT,
    }));
    targets.sort(
      (a, b) => Math.hypot(a.x - home!.x, a.y - home!.y) - Math.hypot(b.x - home!.x, b.y - home!.y),
    );
    const hole = targets[0];

    const box = (await page.locator("canvas").boundingBox())!;
    const centre = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };

    // A galaxy centre is tens of thousands of world pixels from a spawn, so zoom out
    // for the crossing (0.9^18, still above the threshold where bodies become squares)
    // and back in once it is centred. Both zooms are done on the canvas centre, which
    // is the point the body ends up at, so they do not move it.
    const outNotches = 18;
    const zoom = Math.pow(0.9, outNotches);
    await zoomBy(page, centre, outNotches, true);
    await page.waitForTimeout(500);

    const start = safeStart(box, home!.x, home!.y, zoom, await myBodies(page));
    await panWorldBy(page, box, start, hole.x - home!.x, hole.y - home!.y, zoom);

    const inNotches = 18;
    await zoomBy(page, centre, inNotches, false);
    await page.waitForTimeout(1200);
    const finalZoom = zoom * Math.pow(1.1, inNotches);
    const r = SUN_BODY_RADIUS_PX * finalZoom;

    // The event horizon is black. Sampled below the garrison count, which is drawn at
    // the centre.
    const core = await samplePixels(page, [{ x: centre.x, y: centre.y + r * 0.6 }]);
    expect(Math.max(...core[0])).toBeLessThan(25);

    // The innermost arc covers 2.1 rad of its circle and turns, so a full sweep of the
    // circle always crosses it wherever it happens to be.
    const ring: Pt[] = [];
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      for (const scale of [0.99, 1, 1.01]) {
        ring.push({
          x: centre.x + Math.cos(a) * r * BH_ARC_R * scale,
          y: centre.y + Math.sin(a) * r * BH_ARC_R * scale,
        });
      }
    }
    const lit = (await samplePixels(page, ring)).filter(([r0, g0, b0]) => Math.max(r0, g0, b0) > 60);
    expect(lit.length).toBeGreaterThanOrEqual(3);
  });

  test("a planet writes its level as a small number under the probe count", async ({ page }) => {
    test.setTimeout(90000);
    await enterGame(page);
    await page.waitForTimeout(3000);

    const hex = await getIdentityFromPage(page);
    expect(hex).not.toBeNull();
    const home = await homeOf(page);
    expect(home).not.toBeNull();
    const planets = await querySql(
      `SELECT level FROM planet WHERE position_x = ${home!.x / GRID_UNIT} AND position_y = ${home!.y / GRID_UNIT}`,
    );
    expect(planets.length).toBe(1);

    // The camera starts on the home planet, so it is already at the canvas centre. Zoom
    // in on it (1.1^12) so the two label lines are tens of pixels apart, then park the
    // cursor in a corner so nothing hover-driven paints over the body.
    const box = (await page.locator("canvas").boundingBox())!;
    const centre = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    const notches = 12;
    const zoom = Math.pow(1.1, notches);
    await zoomBy(page, centre, notches, false);
    await page.mouse.move(Math.round(box.x + 10), Math.round(box.y + 10));
    await page.waitForTimeout(800);

    // The label geometry from GameCanvas, in screen px at this zoom. It no longer depends
    // on the level: every planet is drawn at PLANET_RADIUS.
    const probePx = Math.max(12, PLANET_RADIUS * 0.55) * zoom;
    const levelPx = Math.max(8, PLANET_RADIUS * 0.26) * zoom;
    const levelDy = probePx / 2 + levelPx / 3;

    // Rows are read out to just inside the level gauge, the way they used to stop short of
    // the ring: the ticks are ink of their own, and their inner ends are the first thing
    // inward of the rim that paints. A window inside them sees the two label lines only.
    const labelWindow = (litOnlyRadius(PLANET_GAUGE) - PLANET_GAUGE.lineWidth) * zoom;
    const rows = await inkRows(page, centre, levelPx, labelWindow);
    expect(rows.length).toBeGreaterThan(0);

    // The garrison stays centred on the body, and the level hangs under it.
    expect(rows.some((y) => Math.abs(y) <= 2)).toBe(true);
    expect(rows.some((y) => Math.abs(y - levelDy) <= 2)).toBe(true);

    // They are two lines, not one: somewhere between the two middles is a run of blank
    // rows, where one digit has ended and the next has not started. Read off the rows
    // rather than from an em fraction, which depends on the font's digit height.
    const between = rows.filter((y) => y > 0 && y < levelDy).sort((a, b) => a - b);
    const blank = between.reduce(
      (widest, y, i) => (i === 0 ? widest : Math.max(widest, y - between[i - 1])),
      levelDy - (between[between.length - 1] ?? 0),
    );
    expect(blank).toBeGreaterThan(1.5);
  });

  test("a planet marks its level on ten tick slots around its rim", async ({ page }) => {
    test.setTimeout(90000);
    await enterGame(page);
    await page.waitForTimeout(3000);

    // Set the level directly rather than paying for six upgrades: what is under test is the
    // drawing, and the renderer reads planet.level off the subscription either way. A small
    // garrison keeps the count to one digit, so no label ink can reach out to the rim.
    const home = await homeOf(page);
    expect(home).not.toBeNull();
    const rows = await querySql(
      `SELECT planet_id FROM planet WHERE position_x = ${home!.x / GRID_UNIT} AND position_y = ${home!.y / GRID_UNIT}`,
    );
    expect(rows.length).toBe(1);
    const planetId = String(cell(rows[0], 0, "planet_id"));
    const LEVEL = 7;
    expect(
      await execSql(`UPDATE planet SET level = ${LEVEL}, probe_count = 3 WHERE planet_id = ${planetId}`),
    ).toBe(true);

    // The camera starts on the home planet, so it is already centred. Zoom in so a 9 px
    // tick is tens of pixels long, and park the cursor in a corner so no hover ring paints.
    const box = (await page.locator("canvas").boundingBox())!;
    const centre = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    const notches = 12;
    const zoom = Math.pow(1.1, notches);
    await zoomBy(page, centre, notches, false);
    await page.mouse.move(Math.round(box.x + 10), Math.round(box.y + 10));
    await page.waitForTimeout(800);

    // Two radii per slot, both derived from the gauge itself: one only a lit tick reaches,
    // one every tick reaches. Directions come from the precomputed rim ends, so the test
    // does no trigonometry of its own and cannot disagree with the renderer about which
    // slot is which.
    const rimR = Math.hypot(PLANET_GAUGE.lit[0].x1, PLANET_GAUGE.lit[0].y1);
    const litOnly = litOnlyRadius(PLANET_GAUGE);
    const anyTick = (rimR + Math.hypot(PLANET_GAUGE.unlit[0].x0, PLANET_GAUGE.unlit[0].y0)) / 2;
    const at = (i: number, radius: number) => ({
      x: centre.x + (PLANET_GAUGE.lit[i].x1 / rimR) * radius * zoom,
      y: centre.y + (PLANET_GAUGE.lit[i].y1 / rimR) * radius * zoom,
    });
    const slots = [...Array(MAX_LEVEL).keys()];

    const inner = await samplePixels(page, slots.map((i) => at(i, litOnly)));
    const atRim = await samplePixels(page, slots.map((i) => at(i, anyTick)));

    // Inside the unlit ticks' reach, ink means the slot is lit. A planet's own fill is
    // #0a1a2a, so an empty slot cannot pass 60, and a lit tick is the owner colour at full
    // alpha. Comparing the whole array proves three things at once: the count matches the
    // level, the fill starts at the top, and it runs clockwise.
    expect(inner.map(([r, g, b]) => Math.max(r, g, b) > 120)).toEqual(slots.map((i) => i < LEVEL));

    // All ten slots are drawn out at the rim, and the unlit ones are visibly dimmer there.
    for (const i of slots) {
      const brightest = Math.max(...atRim[i]);
      expect(brightest, `slot ${i} is not drawn`).toBeGreaterThan(50);
      if (i >= LEVEL) expect(brightest, `slot ${i} is not dim`).toBeLessThan(150);
    }
  });
});
