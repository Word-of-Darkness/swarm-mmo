import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, querySql, execSql, getServiceToken } from "./helpers/test-utils";
import { hex as normalizeHex, identityOf, UNOWNED_KEY } from "./helpers/db";

/**
 * Clicking a target on the zoomed-out map (below ZOOMED_OUT_GRID_THRESHOLD), with a
 * multi-selection live.
 *
 * A sun and a black hole were never hit-tested below that zoom, only planets were, even
 * though both are still drawn there (as squares on the minimap). A click that landed on
 * one fell through to the "clicked empty space" branch and cleared the selection instead
 * of sending it. Reported as: a multi-selection would not let the player target a neutral
 * sun. Zoomed in, the same click already worked (mouseup already treats any non-owned sun
 * as a group-send target regardless of its owner) — the gap was only below the threshold.
 *
 * `z-` prefixed: it grants a sun to the test player and leaves a swarm in flight, the same
 * reason z-sun-relay.spec.ts carries the prefix.
 */

// Mirrors GRID_UNIT in src/constants.ts.
const GRID_UNIT = 120;
// Mirrors ZOOMED_OUT_GRID_THRESHOLD in src/constants.ts: the zoom the canvas switches to
// the minimap (grid/square) view at, which is also where hit-testing used to stop.
const ZOOMED_OUT_GRID_THRESHOLD = 0.12;
// One wheel notch out. Mirrors the 0.9 factor in GameCanvas's wheel handler.
const WHEEL_STEP = 0.9;
// Below this, wheeling stops making progress in floating point. Well past enough notches
// to reach anywhere in a galaxy from its centre.
const ZOOM_FLOOR = 0.0005;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
const col = (row: any, i: number) => (Array.isArray(row) ? row[i] : row);

async function callService(reducer: string, args: unknown[]): Promise<string> {
  const res = await fetch(
    `http://127.0.0.1:3001/v1/database/swarm-mmo-test/call/${reducer}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${getServiceToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    },
  );
  return res.ok ? "" : await res.text();
}

async function waitFor<T>(fn: () => Promise<T>, ok: (v: T) => boolean, timeoutMs = 20000): Promise<T> {
  const start = Date.now();
  let last = await fn();
  while (!ok(last) && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 300));
    last = await fn();
  }
  return last;
}

/** The HTML the canvas is covered by, at this project's desktop viewport. Mirrors the box
 *  in z-sun-relay.spec.ts / attack-dial.spec.ts: any of these swallows a click meant for
 *  the canvas underneath it. */
const OVERLAYS = [
  { minX: 620, maxX: 1280, minY: 0, maxY: 100 }, // top bar of round buttons
  { minX: 0, maxX: 320, minY: 470, maxY: 720 }, // Quests panel
  { minX: 1170, maxX: 1280, minY: 620, maxY: 720 }, // zoom / box-select buttons
];
/** How far the dial reaches around the drop point: radius + HIT_BAND in RadialSlider. */
const DIAL_REACH = 128;

function dialIsPressable(p: { x: number; y: number }, viewport: { width: number; height: number }) {
  const cx = Math.min(Math.max(p.x, DIAL_REACH), viewport.width - DIAL_REACH);
  const cy = Math.min(Math.max(p.y, DIAL_REACH), viewport.height - DIAL_REACH);
  return OVERLAYS.every(
    (o) =>
      cx + DIAL_REACH < o.minX ||
      cx - DIAL_REACH > o.maxX ||
      cy + DIAL_REACH < o.minY ||
      cy - DIAL_REACH > o.maxY,
  );
}

async function canvasCentre(page: Page) {
  const box = (await page.locator("canvas").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Wheel from zoom 1 out to `target`, pointer parked so the world under it stays put.
 *  `target` must be a value the wheel notches themselves land on (see `planBelowThreshold`),
 *  which is what makes the screen maths here and the zoom the canvas holds line up. */
async function zoomOut(page: Page, at: { x: number; y: number }, target: number) {
  await page.mouse.move(at.x, at.y);
  for (let z = 1; z > target; z *= WHEEL_STEP) await page.mouse.wheel(0, 120);
}

/**
 * The largest zoom below ZOOMED_OUT_GRID_THRESHOLD (i.e. fewest wheel notches, so the
 * least zoomed out) at which a body offset by `dx, dy` grid units from the camera centre
 * still lands on screen and clear of every overlay. Screen distance from centre shrinks
 * monotonically as the zoom shrinks, so this always finds one short of ZOOM_FLOOR.
 */
function planBelowThreshold(
  offset: { dx: number; dy: number },
  centre: { x: number; y: number },
  viewport: { width: number; height: number },
): number | null {
  for (let zoom = 1; zoom > ZOOM_FLOOR; zoom *= WHEEL_STEP) {
    if (zoom >= ZOOMED_OUT_GRID_THRESHOLD) continue;
    const drop = { x: centre.x + offset.dx * GRID_UNIT * zoom, y: centre.y + offset.dy * GRID_UNIT * zoom };
    if (drop.x < 0 || drop.x > viewport.width || drop.y < 0 || drop.y > viewport.height) continue;
    if (!dialIsPressable(drop, viewport)) continue;
    return zoom;
  }
  return null;
}

/** Where a body renders, given the camera centred on `anchor` at `zoom`. */
function screenOf(body: { x: number; y: number }, anchor: { x: number; y: number }, centre: { x: number; y: number }, zoom: number) {
  return {
    x: centre.x + (body.x - anchor.x) * GRID_UNIT * zoom,
    y: centre.y + (body.y - anchor.y) * GRID_UNIT * zoom,
  };
}

/** Commit the dial at its last (full send) detent. Pressed at the tick's own coordinates,
 *  the same way attack-dial.spec.ts and z-sun-relay.spec.ts do, since the ticks are drawn
 *  in an SVG that takes no pointer events. */
async function commitFullSend(page: Page) {
  const ticks = page.locator("[data-testid='dial-snap']");
  await expect(ticks.first(), "the dial never opened").toBeVisible();
  await expect(async () => {
    const tick = (await ticks.last().boundingBox())!;
    await page.mouse.move(tick.x + tick.width / 2, tick.y + tick.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect(ticks.first(), "the dial stayed open after committing").toBeHidden({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
}

test.describe("Zoomed-out map targeting", () => {
  // A throw inside a canvas event handler produces no failed assertion and no visible
  // change; without this the regression this file exists for would still pass.
  let pageErrors: string[] = [];
  test.beforeEach(({ page }) => {
    pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
  });
  test.afterEach(() => {
    expect(pageErrors, "the page threw while driving the canvas").toEqual([]);
  });

  test("a planet selection sends at a neutral sun clicked on the minimap", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);

    const home = await waitFor(
      () => querySql(`SELECT planet_id, position_x, position_y, galaxy_id, probe_count FROM planet WHERE owner_key = x'${me}'`),
      (r) => r.length > 0,
    );
    expect(home.length, "a fresh player should hold exactly their home planet").toBe(1);
    const homeId = String(col(home[0], 0));
    const hx = Number(col(home[0], 1));
    const hy = Number(col(home[0], 2));
    const galaxyId = String(col(home[0], 3));

    const suns = await querySql(
      `SELECT sun_id, position_x, position_y, owner_key FROM sun2 WHERE galaxy_id = ${galaxyId}`,
    );
    const neutral = suns
      .filter((r) => normalizeHex(col(r, 3)) === UNOWNED_KEY)
      .map((r) => ({ id: String(col(r, 0)), x: Number(col(r, 1)), y: Number(col(r, 2)) }))
      .sort((a, b) => Math.hypot(a.x - hx, a.y - hy) - Math.hypot(b.x - hx, b.y - hy));
    expect(neutral.length, "the home galaxy has no neutral sun").toBeGreaterThan(0);
    const sun = neutral[0];
    // Out of reach on purpose, so the ring carries no capture/exact mark and the last
    // detent is the plain full send `commitFullSend` presses (same reasoning as
    // z-sun-relay.spec.ts's `outOfReach`).
    expect(await execSql(`UPDATE sun SET probe_count = 999999 WHERE sun_id = ${sun.id}`)).toBe(true);
    // A fresh home planet starts well under SUPERPROBE_COST (100), so a planet->sun send
    // would floor out at zero super-probes and the dial would never actually commit.
    expect(await execSql(`UPDATE planet SET probe_count = 5000 WHERE planet_id = ${homeId}`)).toBe(true);
    await expect
      .poll(async () =>
        page.evaluate((id) => {
          /* eslint-disable @typescript-eslint/no-explicit-any -- generated row types */
          const conn = (window as unknown as { __spacetimeDbConn?: any }).__spacetimeDbConn;
          const p = conn && [...conn.db.planet.iter()].find((r: any) => String(r.planetId) === id);
          return p ? p.probeCount : null;
          /* eslint-enable @typescript-eslint/no-explicit-any */
        }, homeId),
      )
      .toBeGreaterThanOrEqual(5000);

    await page.locator("[title='Focus player']").click();
    const centre = await canvasCentre(page);
    const viewport = page.viewportSize()!;
    const zoom = planBelowThreshold({ dx: sun.x - hx, dy: sun.y - hy }, centre, viewport);
    expect(zoom, "no zoom below the threshold puts this sun on a pressable screen").not.toBeNull();
    const z = zoom as number;

    // Select the home planet from its own radial menu, zoomed in — findPlanetAt and the
    // radial menu are both unaffected by this fix, so this half of the setup is unchanged.
    await page.mouse.click(centre.x, centre.y);
    await page.locator('button:has-text("Select")').click();
    await expect(page.getByText("1 planet selected")).toBeVisible();

    // Now drop below ZOOMED_OUT_GRID_THRESHOLD, where the sun renders as a square on the
    // minimap, and click it. Suns stream per viewport chunk like planets do, so the sun
    // has to have actually arrived in the browser's cache before the click can land on it.
    await zoomOut(page, centre, z);
    await expect
      .poll(async () =>
        page.evaluate((id) => {
          /* eslint-disable @typescript-eslint/no-explicit-any -- generated row types */
          const conn = (window as unknown as { __spacetimeDbConn?: any }).__spacetimeDbConn;
          return !!(conn && [...conn.db.sun2.iter()].some((r: any) => String(r.sunId) === id));
          /* eslint-enable @typescript-eslint/no-explicit-any */
        }, sun.id),
      )
      .toBe(true);
    const before = Number(
      col((await querySql(`SELECT probe_count FROM planet WHERE planet_id = ${homeId}`))[0], 0),
    );
    const at = screenOf(sun, { x: hx, y: hy }, centre, z);
    await page.mouse.click(at.x, at.y);

    // Before the fix: this click fell through to "clicked empty space" and cleared the
    // selection instead, so the dial never opened and the readout below would already be
    // gone by this point.
    await expect(page.locator("[data-testid='dial-snap']").first(), "the dial never opened").toBeVisible();
    await expect(page.getByText("1 planet selected"), "the click cleared the selection instead of targeting the sun").toBeVisible();

    await commitFullSend(page);

    // The launch debits the source planet immediately (arrival is a travel-time later).
    await expect
      .poll(
        async () =>
          Number(col((await querySql(`SELECT probe_count FROM planet WHERE planet_id = ${homeId}`))[0], 0)),
        { message: "the source planet was never debited for the send" },
      )
      .toBeLessThan(before);

    expect(pageErrors).toEqual([]);
  });

  test("a sun selection sends at a black hole clicked on the minimap", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const me = await identityOf(page);
    const garrison = 400;

    const gal = await querySql(
      "SELECT galaxy_id, center_x, center_y FROM galaxy WHERE ready = true AND cross_loss_pct = 100",
    );
    expect(gal.length, "no ready galaxy to work in").toBeGreaterThan(0);
    const galaxyId = String(col(gal[0], 0));
    const bh = { x: Number(col(gal[0], 1)), y: Number(col(gal[0], 2)) };

    const suns = await querySql(
      `SELECT sun_id, position_x, position_y FROM sun2 WHERE galaxy_id = ${galaxyId}`,
    );
    expect(suns.length, "the galaxy has no suns to grant").toBeGreaterThan(0);
    const sun = { id: String(col(suns[0], 0)), x: Number(col(suns[0], 1)), y: Number(col(suns[0], 2)) };

    expect(await callService("grant_sun", [Number(sun.id), me, garrison]), "granting the sun failed").toBe("");

    const centre = await canvasCentre(page);
    const viewport = page.viewportSize()!;

    // The default viewport subscription is centred on the spawn point, and db.ts only
    // brings in a sun elsewhere in the galaxy through the galaxy-wide subscription that
    // the cluster view opens. Bring the granted sun into the cache before Focus Player
    // looks for it, or it centres on the home planet instead (sun beats planet, but only
    // once the sun's ownership has actually arrived).
    const CLUSTER_ZOOM = 0.02;
    await zoomOut(page, centre, CLUSTER_ZOOM);
    await expect
      .poll(async () =>
        page.evaluate((id) => {
          /* eslint-disable @typescript-eslint/no-explicit-any -- generated row types */
          const conn = (window as unknown as { __spacetimeDbConn?: any }).__spacetimeDbConn;
          const s = conn && [...conn.db.sun2.iter()].find((r: any) => String(r.sunId) === id);
          return s ? !!s.ownerId : false;
          /* eslint-enable @typescript-eslint/no-explicit-any */
        }, sun.id),
      )
      .toBe(true);

    // Resets zoom to 1, centred on the now-cached owned sun. The pointer stays at centre,
    // which is where the sun now sits, so it does not drift while zooming below.
    await page.locator("[title='Focus player']").click();

    const zoom = planBelowThreshold({ dx: bh.x - sun.x, dy: bh.y - sun.y }, centre, viewport);
    expect(zoom, "no zoom below the threshold puts this black hole on a pressable screen").not.toBeNull();
    const z = zoom as number;

    await page.mouse.click(centre.x, centre.y);
    await page.locator('button:has-text("Select")').click();
    await expect(page.getByText("1 sun selected")).toBeVisible();

    await zoomOut(page, centre, z);
    const at = screenOf(bh, sun, centre, z);
    await page.mouse.click(at.x, at.y);

    await expect(page.locator("[data-testid='dial-snap']").first(), "the dial never opened").toBeVisible();
    await expect(page.getByText("1 sun selected"), "the click cleared the selection instead of targeting the black hole").toBeVisible();

    await commitFullSend(page);
    await expect
      .poll(
        async () => Number(col((await querySql(`SELECT probe_count FROM sun2 WHERE sun_id = ${sun.id}`))[0], 0)),
        { message: "the source sun was never debited for the send" },
      )
      .toBeLessThan(garrison);

    expect(pageErrors).toEqual([]);
  });

  test("clicking empty space on the minimap still clears the selection", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });

    await page.locator("[title='Focus player']").click();
    const centre = await canvasCentre(page);
    await page.mouse.click(centre.x, centre.y);
    await page.locator('button:has-text("Select")').click();
    await expect(page.getByText("1 planet selected")).toBeVisible();

    // Below the threshold, then panned well clear of the home galaxy: WASD moves the
    // camera 5 screen px/frame regardless of zoom, so at 0.05 a couple of seconds covers
    // tens of thousands of world units, several galaxy radii past anything the test world
    // generates near spawn. Moving the camera this way (rather than the planet, over SQL)
    // sidesteps the chunk subscription entirely, so there is nothing to wait to catch up.
    await zoomOut(page, centre, 0.05);
    await page.keyboard.down("d");
    await page.waitForTimeout(2500);
    await page.keyboard.up("d");
    await page.waitForTimeout(500);

    await page.mouse.click(centre.x, centre.y);

    await expect(page.getByText(/planet selected/), "empty space on the minimap no longer clears the selection").toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
