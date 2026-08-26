import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, execSql, querySql } from "./helpers/test-utils";

// One grid cell in world pixels. `focusPlayer` pins the camera at zoom 1, so a cell is also
// 120 screen pixels — that is what makes a neighbour's position computable from the canvas
// centre. Mirrors GRID_UNIT in src/constants.ts, as body-rendering.spec.ts does.
const GRID_UNIT = 120;

// How far out to look for a neutral planet to attack. The galaxy is dense enough that a
// neighbour turns up within a cell or two, and anything this close is both on screen and
// inside the viewport subscription once the camera centres on home.
const NEIGHBOUR_SEARCH_CELLS = 3;

// The numbers the whole spec turns on. A neutral garrison of 99 needs 100 arriving probes:
// the server captures on a strict `>`, and inside one galaxy a probe arrives for a probe.
const TARGET_GARRISON = 99;
const CAPTURE_PROBES = TARGET_GARRISON + 1;
const SOURCE_PROBES = 500;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
function col(row: any, name: string, index: number) {
  return Array.isArray(row) ? row[index] : row[name];
}

/** True when a nullable column came back as SQL NULL / SATS `None` (`[1, []]`). */
function isNone(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  return Array.isArray(v) && v[0] === 1;
}

async function waitFor<T>(fn: () => Promise<T>, check: (v: T) => boolean, timeoutMs = 20000): Promise<T> {
  const start = Date.now();
  let last = await fn();
  while (!check(last) && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 400));
    last = await fn();
  }
  return last;
}

async function identityOf(page: Page): Promise<string> {
  const hex = await page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity || ""
  );
  expect(hex, "page never resolved an identity").toBeTruthy();
  return hex;
}

/** What the browser's own cache holds for a planet, or null when it has not arrived. */
async function cachedPlanet(page: Page, planetId: string) {
  return page.evaluate((id) => {
    /* eslint-disable @typescript-eslint/no-explicit-any -- generated row types */
    const conn = (window as unknown as { __spacetimeDbConn?: any }).__spacetimeDbConn;
    if (!conn) return null;
    const p = [...conn.db.planet.iter()].find((r: any) => String(r.planetId) === id);
    return p ? { x: p.positionX, y: p.positionY, probes: p.probeCount } : null;
    /* eslint-enable @typescript-eslint/no-explicit-any */
  }, planetId);
}

/**
 * A fresh player, their home planet, and a neutral planet a couple of cells away, both with
 * garrisons this spec chose. Returns the two ids and the screen positions they render at.
 *
 * Nothing is moved. Repositioning a body by raw SQL takes it out of the viewport
 * subscription it was delivered under, and the browser then never sees it again; only the
 * garrisons are written, which update in place.
 */
async function setUpDuel(page: Page) {
  // Fresh identity, so the player holds exactly one planet. `focusPlayer` centres on the
  // first owned planet it finds, and with a reused account that is whichever of several the
  // cache happens to yield first.
  await enterGame(page, { freshIdentity: true });
  const hex = await identityOf(page);

  const home = await waitFor(
    () => querySql(`SELECT planet_id, position_x, position_y FROM planet WHERE owner_key = x'${hex}'`),
    (r) => r.length > 0
  );
  expect(home.length, "a fresh player should hold exactly their home planet").toBe(1);
  const homeId = String(col(home[0], "planet_id", 0));
  const hx = Number(col(home[0], "position_x", 1));
  const hy = Number(col(home[0], "position_y", 2));

  // The nearest neutral neighbour, in cells. Ownership cannot be filtered in SQL
  // (`Option<Identity>`), so the rows come back and the filtering happens here.
  const near = await querySql(
    `SELECT planet_id, position_x, position_y, owner_id FROM planet ` +
      `WHERE position_x >= ${hx - NEIGHBOUR_SEARCH_CELLS} AND position_x <= ${hx + NEIGHBOUR_SEARCH_CELLS} ` +
      `AND position_y >= ${hy - NEIGHBOUR_SEARCH_CELLS} AND position_y <= ${hy + NEIGHBOUR_SEARCH_CELLS}`
  );
  const candidates = near
    .filter((r) => String(col(r, "planet_id", 0)) !== homeId && isNone(col(r, "owner_id", 3)))
    .map((r) => ({
      id: String(col(r, "planet_id", 0)),
      dx: Number(col(r, "position_x", 1)) - hx,
      dy: Number(col(r, "position_y", 2)) - hy,
    }))
    .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
  expect(candidates.length, "no neutral planet within reach of the home planet").toBeGreaterThan(0);
  const neighbour = candidates[0];

  // Centre the camera and let both bodies arrive BEFORE the garrisons are written, so the
  // only camera move in the fixture cannot race the write.
  //
  // The order used to be the other way round, and it was the flake: moving the camera
  // swaps the viewport subscription, and a swap deliberately holds the old and the new one
  // at once (see SubscriptionSlot in src/db.ts), so a body inside both arrives twice and
  // the old subscription's unsubscribe is applied on top of the copy the new one
  // delivered. The SDK's `delete` writes its own copy of the row back into the cache when
  // it is not the last reference, and it emits no callback for it, so the pre-write
  // garrison could reappear and simply stay there. The wait below then spent its whole
  // budget watching a number the database had moved past several seconds earlier.
  await page.locator("[title='Focus player']").click();
  const present = await waitFor(
    async () => ({
      source: await cachedPlanet(page, homeId),
      target: await cachedPlanet(page, neighbour.id),
    }),
    (v) => v.source !== null && v.target !== null,
    15000
  );
  expect(present.source, "the browser never cached the source planet").not.toBeNull();
  expect(present.target, "the browser never cached the target planet").not.toBeNull();

  // Garrisons only. 500 at home is comfortably more than the 100 the target will need, and
  // the level-1 production of 1/min cannot move either number enough to matter.
  expect(await execSql(`UPDATE planet SET probe_count = ${SOURCE_PROBES} WHERE planet_id = ${homeId}`)).toBe(true);
  expect(await execSql(`UPDATE planet SET probe_count = ${TARGET_GARRISON} WHERE planet_id = ${neighbour.id}`)).toBe(true);

  // Both bodies have to be in the browser's cache with the garrisons just written, or the
  // drag lands on a stale preview.
  const cached = await waitFor(
    async () => ({
      source: await cachedPlanet(page, homeId),
      target: await cachedPlanet(page, neighbour.id),
    }),
    (v) => v.source?.probes === SOURCE_PROBES && v.target?.probes === TARGET_GARRISON,
    15000
  );
  expect(cached.source?.probes, "the browser never saw the source garrison").toBe(SOURCE_PROBES);
  expect(cached.target?.probes, "the browser never saw the target garrison").toBe(TARGET_GARRISON);

  const box = (await page.locator("canvas").boundingBox())!;
  const source = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // `focusPlayer` centres on the owned planet at zoom 1, so a cell offset is that many
  // GRID_UNITs of screen.
  const target = { x: source.x + neighbour.dx * GRID_UNIT, y: source.y + neighbour.dy * GRID_UNIT };
  return { homeId, targetId: neighbour.id, source, target };
}

/**
 * Drag from the source body to the target body. On release this opens the send dial, unless
 * `hold` names a modifier — a held key launches straight away instead, which is the whole
 * point of the shortcuts.
 */
async function dragToTarget(
  page: Page,
  source: { x: number; y: number },
  target: { x: number; y: number },
  hold?: string,
) {
  if (hold) await page.keyboard.down(hold);
  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  // Several steps, not one jump: the drop needs `movedDist >= CLICK_THRESHOLD` or it counts
  // as a click and opens the source's own menu.
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await page.mouse.up();
  if (hold) await page.keyboard.up(hold);
}

/** Drag with no modifier, so the release opens the dial. */
const openDial = (page: Page, source: { x: number; y: number }, target: { x: number; y: number }) =>
  dragToTarget(page, source, target);

/** Swarm rows currently flying at `targetId`. */
async function swarmsAt(targetId: string) {
  return querySql(`SELECT swarm_id, probe_count FROM swarm WHERE target_planet_id = ${targetId}`);
}

// The dial's detents, and the one that matters: a mark at the send that exactly takes the
// target. The maths behind it is unit-tested (src/combat.test.ts pins the requirement and
// the payload inverse; src/RadialSlider.test.ts pins the lock-on). What only an end-to-end
// run can show is that the mark is drawn where the requirement actually is, and that
// releasing on it launches that exact count rather than the percentage under the handle.
test.describe("Attack dial", () => {
  test("marks the send that takes the target, and launches exactly that many", async ({ page }) => {
    const { targetId, source, target } = await setUpDuel(page);

    await openDial(page, source, target);

    const mark = page.locator("[data-testid='dial-snap-capture']");
    await expect(mark, "no capture mark on a neutral target the source can afford").toBeVisible();
    // Drawn, and labelled, so it is findable before anyone drags across it.
    await expect(page.getByText("takes it").first()).toBeVisible();

    // Press the tick. It sits on the ring, inside the dial's grab band, and the pointer
    // lands a few pixels off it on purpose: the readout proving the exact count means the
    // handle locked on rather than reporting wherever the pointer was.
    const tick = (await mark.boundingBox())!;
    await page.mouse.move(tick.x + tick.width / 2 + 3, tick.y + tick.height / 2);
    await page.mouse.down();

    // The readout switches from a percentage to the count that will be sent.
    await expect(page.getByText(String(CAPTURE_PROBES), { exact: false }).first()).toBeVisible();

    await page.mouse.up();

    const swarms = await waitFor(() => swarmsAt(targetId), (rows) => rows.length > 0, 10000);
    expect(swarms.length, "releasing on the capture mark launched nothing").toBe(1);
    expect(
      Number(col(swarms[0], "probe_count", 1)),
      "the mark sent a rounded percentage instead of the exact requirement"
    ).toBe(CAPTURE_PROBES);
  });

  test("draws no capture mark when the source cannot afford one", async ({ page }) => {
    const { homeId, targetId, source, target } = await setUpDuel(page);

    // Put the garrison out of reach. Ten probes cannot take 5000 however the dial is turned,
    // so there is no send to mark and the dial must not invent one.
    expect(await execSql(`UPDATE planet SET probe_count = 10 WHERE planet_id = ${homeId}`)).toBe(true);
    expect(await execSql(`UPDATE planet SET probe_count = 5000 WHERE planet_id = ${targetId}`)).toBe(true);
    await waitFor(
      () => cachedPlanet(page, targetId),
      (p) => p?.probes === 5000,
      10000
    );

    await openDial(page, source, target);

    // The dial still opens, with its round-percentage detents.
    await expect(page.locator("[data-testid='dial-snap']").first()).toBeVisible();
    await expect(page.locator("[data-testid='dial-snap-capture']")).toHaveCount(0);
  });

  // The C modifier: the same send as the mark, reached without the dial. It joins the digit
  // and SPACE modifiers, so what matters is that it launches the exact count and that the
  // dial never appears — a shortcut that still opens the dial has saved nobody anything.
  test("holding C launches the exact capture send without opening the dial", async ({ page }) => {
    const { targetId, source, target } = await setUpDuel(page);

    await dragToTarget(page, source, target, "c");

    const swarms = await waitFor(() => swarmsAt(targetId), (rows) => rows.length > 0, 10000);
    expect(swarms.length, "the C modifier launched nothing").toBe(1);
    expect(
      Number(col(swarms[0], "probe_count", 1)),
      "the modifier did not send the exact capture requirement"
    ).toBe(CAPTURE_PROBES);
    // The dial is what the modifier exists to skip.
    await expect(page.locator("[data-testid='dial-snap']")).toHaveCount(0);
    await expect(page.locator("[data-testid='dial-snap-capture']")).toHaveCount(0);
  });

  // The digit modifier held THROUGH a drag, which is a different path from a digit pressed
  // on an already-open dial (that one is `commitKeys` in RadialSlider and is covered above).
  // Here the percentage is read at the drop and the dial never opens at all.
  test("holding a digit through the drag sends that percentage without opening the dial", async ({ page }) => {
    const { targetId, source, target } = await setUpDuel(page);

    await dragToTarget(page, source, target, "5");

    const swarms = await waitFor(() => swarmsAt(targetId), (rows) => rows.length > 0, 10000);
    expect(swarms.length, "the held digit launched nothing").toBe(1);
    const sent = Number(col(swarms[0], "probe_count", 1));
    // Same tolerance as the dial's digit test: the source keeps producing while the browser
    // is driven, so the half is taken from 500 plus whatever the last minute added.
    expect(sent, "the held 5 did not send half the garrison").toBeGreaterThanOrEqual(SOURCE_PROBES / 2);
    expect(sent, "the held 5 sent more than half the garrison").toBeLessThan(SOURCE_PROBES / 2 + 10);
    await expect(page.locator("[data-testid='dial-snap']")).toHaveCount(0);
  });

  // SPACE swaps the launch for an automation. Nothing else in the suite drives this gesture:
  // every other automation fixture writes the row through the reducer directly, which leaves
  // the modifier itself — the part a player actually uses — unverified.
  test("holding SPACE through the drag sets an automation instead of launching", async ({ page }) => {
    const { homeId, targetId, source, target } = await setUpDuel(page);
    const hex = await identityOf(page);

    await dragToTarget(page, source, target, " ");

    const autos = await waitFor(
      () =>
        querySql(
          `SELECT source_planet_id, target_planet_id FROM attack_automation ` +
            `WHERE owner_id = x'${hex}'`,
        ),
      (rows) => rows.length > 0,
      10000,
    );
    expect(autos.length, "SPACE+drag set no automation").toBe(1);
    expect(String(col(autos[0], "source_planet_id", 0)), "the automation has the wrong source")
      .toBe(String(homeId));
    expect(String(col(autos[0], "target_planet_id", 1)), "the automation has the wrong target")
      .toBe(String(targetId));
    // An automation instead of a launch: no swarm, and no dial to pick a payload on.
    expect(await swarmsAt(targetId), "SPACE+drag launched a swarm as well").toEqual([]);
    await expect(page.locator("[data-testid='dial-snap']")).toHaveCount(0);
  });

  /**
   * Losing focus mid-gesture must clear the held keys. Without the `blur` handler a key
   * pressed on the canvas and released somewhere that swallows the keyup stays "held", and
   * the next drag silently sends a percentage — or sets an automation — that the player
   * never asked for. The bug is invisible: nothing on screen says a modifier is stuck.
   */
  test("a blur between drags clears a held modifier, so the next drag sends everything", async ({ page }) => {
    const { targetId, source, target } = await setUpDuel(page);

    // Press the digit and never release it; the blur is what has to undo it.
    await page.keyboard.down("5");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.mouse.move(source.x, source.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await page.mouse.up();

    // With the modifier cleared the drop opens the dial, exactly as an unmodified drag does.
    await expect(
      page.locator("[data-testid='dial-snap']").first(),
      "a stuck modifier launched instead of opening the dial",
    ).toBeVisible({ timeout: 10000 });
    expect(await swarmsAt(targetId), "a stuck modifier launched a swarm").toEqual([]);
    await page.keyboard.up("5");
  });

  test("holding C launches nothing against a garrison out of reach", async ({ page }) => {
    const { homeId, targetId, source, target } = await setUpDuel(page);

    expect(await execSql(`UPDATE planet SET probe_count = 10 WHERE planet_id = ${homeId}`)).toBe(true);
    expect(await execSql(`UPDATE planet SET probe_count = 5000 WHERE planet_id = ${targetId}`)).toBe(true);
    await waitFor(
      () => cachedPlanet(page, targetId),
      (p) => p?.probes === 5000,
      10000
    );

    await dragToTarget(page, source, target, "c");

    // Nothing launched, and no dial either: the drop is refused outright, the way a held
    // digit is refused when its percentage rounds below the launch floor. The flash that
    // says what it would have taken is drawn onto the canvas, so it is not assertable from
    // the DOM (map-controls.spec.ts records the same limit for the other canvas readouts).
    await page.waitForTimeout(1500);
    expect(await swarmsAt(targetId), "an unaffordable capture launched a swarm anyway").toEqual([]);
    await expect(page.locator("[data-testid='dial-snap']")).toHaveCount(0);
  });

  // A send is not the end of a selection: the group stays picked so the next target can be
  // chosen straight away. Both dial exits are covered, the capture detent and an ordinary
  // percentage, because each used to clear the selection on its own path.
  test("a send from a selection leaves the selection standing", async ({ page }) => {
    const { source, target } = await setUpDuel(page);

    // Select the home planet from its own radial menu. A drag-launch is deliberately still a
    // single-source gesture that drops the selection, so the dial has to be opened the group
    // way: click the target while a selection is live.
    await page.mouse.click(source.x, source.y);
    await page.locator('button:has-text("Select")').click();
    const readout = page.getByText("1 planet selected");
    await expect(readout).toBeVisible();

    await page.mouse.click(target.x, target.y);
    const mark = page.locator("[data-testid='dial-snap-capture']");
    await expect(mark).toBeVisible();
    const tick = (await mark.boundingBox())!;
    await page.mouse.move(tick.x + tick.width / 2, tick.y + tick.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect(mark).toHaveCount(0);
    await expect(readout, "the capture send cleared the selection").toBeVisible();

    // Again through the percentage path, which launches in bulk rather than by exact count.
    await page.mouse.click(target.x, target.y);
    const snap = page.locator("[data-testid='dial-snap']").first();
    await expect(snap).toBeVisible();
    const snapBox = (await snap.boundingBox())!;
    await page.mouse.move(snapBox.x + snapBox.width / 2, snapBox.y + snapBox.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect(snap).toHaveCount(0);
    await expect(readout, "the percentage send cleared the selection").toBeVisible();
  });

  // The same keys the drag modifiers use, on the dial that opened instead. Reaching the
  // dial and reaching for the keyboard used to be exclusive: once the ring was up, the only
  // way to commit was a pointer drag on it.
  //
  // The counts are asserted as a narrow range rather than an exact figure. A planet keeps
  // producing while the test drives the browser, so the source garrison the percentage is
  // taken from is 500 plus however many probes the last minute added; the range is far
  // tighter than the difference between any two of the sends being told apart.
  test("a digit on the open dial sends that percentage", async ({ page }) => {
    const { targetId, source, target } = await setUpDuel(page);

    await openDial(page, source, target);
    await expect(page.locator("[data-testid='dial-snap']").first()).toBeVisible();

    await page.keyboard.press("5");

    await expect(page.locator("[data-testid='dial-snap']"), "the dial stayed open").toHaveCount(0);
    const swarms = await waitFor(() => swarmsAt(targetId), (rows) => rows.length > 0, 10000);
    expect(swarms.length, "the digit launched nothing").toBe(1);
    const sent = Number(col(swarms[0], "probe_count", 1));
    expect(sent, "5 did not send half the garrison").toBeGreaterThanOrEqual(SOURCE_PROBES / 2);
    expect(sent, "5 sent more than half the garrison").toBeLessThan(SOURCE_PROBES / 2 + 10);
  });

  test("C on the open dial sends exactly enough to take the target", async ({ page }) => {
    const { targetId, source, target } = await setUpDuel(page);

    await openDial(page, source, target);
    await expect(page.locator("[data-testid='dial-snap-capture']")).toBeVisible();

    await page.keyboard.press("c");

    await expect(page.locator("[data-testid='dial-snap']"), "the dial stayed open").toHaveCount(0);
    const swarms = await waitFor(() => swarmsAt(targetId), (rows) => rows.length > 0, 10000);
    expect(swarms.length, "C launched nothing from the dial").toBe(1);
    expect(
      Number(col(swarms[0], "probe_count", 1)),
      "C sent a rounded percentage instead of the exact requirement"
    ).toBe(CAPTURE_PROBES);
  });

  // Enter commits whatever the handle is on, so the handle is moved first: the dial opens
  // pre-aimed at the capture send, and a test that pressed Enter straight away could not
  // tell "the value under the handle" from "the capture send" at all.
  test("Enter sends the amount the dial is set to", async ({ page }) => {
    const { targetId, source, target } = await setUpDuel(page);

    await openDial(page, source, target);
    // 25, 50, 75, 100, in that order, plus the separately-named capture mark. The readout
    // check below is what actually pins which one was grabbed.
    const snaps = page.locator("[data-testid='dial-snap']");
    await expect(snaps).toHaveCount(4);
    const full = (await snaps.last().boundingBox())!;

    // Held, not released: a release would commit on its own and prove nothing about Enter.
    await page.mouse.move(full.x + full.width / 2, full.y + full.height / 2);
    await page.mouse.down();
    await expect(page.getByText("100%").first(), "the handle is not on the 100% mark").toBeVisible();

    await page.keyboard.press("Enter");
    await page.mouse.up();

    await expect(snaps, "the dial stayed open").toHaveCount(0);
    const swarms = await waitFor(() => swarmsAt(targetId), (rows) => rows.length > 0, 10000);
    expect(swarms.length, "Enter launched nothing").toBe(1);
    const sent = Number(col(swarms[0], "probe_count", 1));
    expect(sent, "Enter sent the value the dial opened on, not the one it was set to")
      .toBeGreaterThanOrEqual(SOURCE_PROBES);
    expect(sent, "Enter sent more than the whole garrison").toBeLessThan(SOURCE_PROBES + 10);
  });

  // Not covered here: holding C at an own or allied body, where the quote is `none` and the
  // drop falls through to the dial as if no modifier were held. Reaching that state needs a
  // second owned planet, and ownership cannot be written from the SQL endpoint — an
  // `Option<Identity>` column is why the `owner_key` mirror exists at all. Capturing one
  // first would put a swarm's real travel time inside the test's 60 s budget. The branch is
  // a single `return false` in `tryCaptureSend`.
});
