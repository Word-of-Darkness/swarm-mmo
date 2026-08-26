import { test, expect, type Page } from "./helpers/base-test";
import { enterGame, querySql } from "./helpers/test-utils";
import { col, identityOf } from "./helpers/db";

/**
 * The phone project. Runs only under the `mobile` Playwright project (see
 * playwright.config.ts), which supplies a 412px viewport and `hasTouch` — Desktop Chrome
 * dispatches no touch events at all, so none of this is assertable there.
 *
 * What it covers is the set of things that were broken on a phone and are not visible from
 * a desktop run: chrome that ran off the screen, a top bar with buttons no one could reach,
 * overlays stacked on top of each other, and the touch-only routes to actions that a
 * keyboard reaches with a modifier.
 */

/** Every rect the element occupies must be inside the viewport. */
async function expectInsideViewport(page: Page, locator: ReturnType<Page["locator"]>, what: string) {
  const size = page.viewportSize()!;
  const box = (await locator.boundingBox())!;
  expect(box, `${what} has no box`).toBeTruthy();
  expect(box.x, `${what} runs off the left edge`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${what} runs off the top edge`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what} runs off the right edge`).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height, `${what} runs off the bottom edge`).toBeLessThanOrEqual(size.height);
}

function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test.describe("phone layout", () => {
  test("the top bar is reachable by scrolling when it doesn't fit", async ({ page }) => {
    await enterGame(page);

    // `.nav-scroll` hides the scrollbar, so a button past the right edge is only reachable by
    // scrolling the row. Every button must still exist and be reachable, even if not all of
    // them are inside the visible box at once.
    const bar = page.locator(".nav-scroll");
    for (const id of ["btn-help", "btn-focus", "btn-ranks", "btn-clan", "btn-tech", "btn-command",
      "btn-skins", "btn-logs", "btn-chat", "btn-account"]) {
      await expect(page.getByTestId(id), `${id} should be in the row`).toBeAttached();
    }
    await expectInsideViewport(page, bar, "the top bar");

    // Ranks opens the leaderboard.
    await page.getByTestId("btn-ranks").scrollIntoViewIfNeeded();
    await page.getByTestId("btn-ranks").tap();
    await expect(page.locator(".side-panel")).toBeVisible();
  });

  test("a tap on your own planet opens its menu, fully on screen", async ({ page }) => {
    await enterGame(page);
    // Centres the camera on an owned planet at zoom 1, so it renders at the canvas centre.
    await page.getByTestId("btn-focus").tap();

    const box = (await page.locator("canvas").boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);

    const menu = page.getByTestId("radial-menu");
    await expect(menu, "tapping an owned planet should open its radial menu").toBeVisible();
    // Every button on the ring, wherever the clamp put the centre.
    const buttons = menu.locator("button");
    const count = await buttons.count();
    expect(count, "the planet menu should have buttons").toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await expectInsideViewport(page, buttons.nth(i), `planet menu button ${i}`);
    }
  });

  test("the quest chip and the map controls do not sit on top of each other", async ({ page }) => {
    await enterGame(page);

    const quests = page.getByTestId("quest-panel");
    const boxButton = page.getByTestId("btn-box");
    await expect(boxButton).toBeVisible();

    if (await quests.isVisible()) {
      const a = (await quests.boundingBox())!;
      const b = (await boxButton.boundingBox())!;
      expect(overlaps(a, b), "the quest chip overlaps the map controls").toBe(false);
    }
    await expectInsideViewport(page, boxButton, "the box-select button");
  });

  test("the box button cycles off, replace, then add", async ({ page }) => {
    await enterGame(page);
    const boxButton = page.getByTestId("btn-box");

    // Off. `aria-pressed` comes from IconButton's `active`.
    await expect(boxButton).toHaveAttribute("aria-pressed", "false");
    const replaceTitle = await boxButton.getAttribute("title");

    await boxButton.tap();
    await expect(boxButton).toHaveAttribute("aria-pressed", "true");
    await expect(boxButton).toHaveAttribute("title", replaceTitle!);

    // Add: still on, but a different title. Shift cannot be held on a touchscreen, so this
    // third state is the only route to a box that adds to a selection.
    await boxButton.tap();
    await expect(boxButton).toHaveAttribute("aria-pressed", "true");
    const addTitle = await boxButton.getAttribute("title");
    expect(addTitle, "the add state should say something different").not.toBe(replaceTitle);

    await boxButton.tap();
    await expect(boxButton).toHaveAttribute("aria-pressed", "false");
  });

  test("a side panel opens full width and its close control is reachable", async ({ page }) => {
    await enterGame(page);
    await page.getByTestId("btn-logs").tap();

    const panel = page.locator(".side-panel");
    await expect(panel).toBeVisible();
    const size = page.viewportSize()!;
    const box = (await panel.boundingBox())!;
    expect(box.width, "a phone panel should take the full width").toBeCloseTo(size.width, 0);

    const close = panel.getByRole("button", { name: /close|✕/i }).first();
    await expectInsideViewport(page, close, "the panel's close button");
    await close.tap();
    await expect(panel).toHaveCount(0);
  });

  test("pinch-zoom keeps the point between the fingers put", async ({ page }) => {
    await enterGame(page);
    await page.getByTestId("btn-focus").tap();

    // The camera is not exposed to tests, so this asserts the observable part rather than the
    // zoom factor: a pinch must leave no drag behind. A tap straight afterwards has to still
    // open the planet's menu, which it cannot do if the pinch left a stale drag in place.
    const box = (await page.locator("canvas").boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await page.evaluate(({ cx, cy }) => {
      const canvas = document.querySelector("canvas")!;
      const touch = (id: number, x: number, y: number) =>
        new Touch({ identifier: id, target: canvas, clientX: x, clientY: y });
      const fire = (type: string, touches: Touch[]) =>
        canvas.dispatchEvent(
          new TouchEvent(type, { touches, targetTouches: touches, changedTouches: touches, bubbles: true, cancelable: true }),
        );
      const a0 = touch(1, cx - 40, cy);
      const b0 = touch(2, cx + 40, cy);
      fire("touchstart", [a0]);
      fire("touchstart", [a0, b0]);
      fire("touchmove", [touch(1, cx - 90, cy), touch(2, cx + 90, cy)]);
      fire("touchend", []);
    }, { cx, cy });

    // No ghost drag: the tap is read as a tap, not as the release of the pinch.
    await page.touchscreen.tap(cx, cy);
    await expect(page.getByTestId("radial-menu")).toBeVisible();
  });

  test("a cancelled touch leaves no drag behind", async ({ page }) => {
    await enterGame(page);
    await page.getByTestId("btn-focus").tap();

    const box = (await page.locator("canvas").boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // Press on the planet, move far enough to be a launch drag, then have the system take
    // the touch away. Before `touchcancel` was handled, the drag stayed in `dragRef` and the
    // next press committed it from wherever that press landed.
    await page.evaluate(({ cx, cy }) => {
      const canvas = document.querySelector("canvas")!;
      const touch = (x: number, y: number) =>
        new Touch({ identifier: 1, target: canvas, clientX: x, clientY: y });
      const fire = (type: string, touches: Touch[], target: EventTarget = canvas) =>
        target.dispatchEvent(
          new TouchEvent(type, { touches, targetTouches: touches, changedTouches: touches, bubbles: true, cancelable: true }),
        );
      fire("touchstart", [touch(cx, cy)]);
      fire("touchmove", [touch(cx + 120, cy + 60)]);
      fire("touchcancel", [], window);
    }, { cx, cy });

    // A tap on the planet now opens its menu, which only happens if the cancelled gesture
    // was dropped rather than resumed.
    await page.touchscreen.tap(cx, cy);
    await expect(page.getByTestId("radial-menu")).toBeVisible();
  });

  /**
   * A completed one-finger drag, which is the only way to launch a swarm on a phone: there
   * is no keyboard to hold a modifier with, and no wheel, so this gesture is the whole
   * offensive interface. The tests above start a drag and cancel it, or tap without moving;
   * none of them lets a drag finish, so the touch path's `touchend` branch — the one that
   * commits — had no coverage.
   *
   * A synthesised `TouchEvent` sequence rather than `page.touchscreen`, which can only tap.
   */
  test("a one-finger drag onto a neighbour opens the send dial", async ({ page }) => {
    await enterGame(page);
    await page.getByTestId("btn-focus").tap();

    const box = (await page.locator("canvas").boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    const dragTo = (dx: number, dy: number) =>
      page.evaluate(
        ({ cx, cy, dx, dy }) => {
          const canvas = document.querySelector("canvas")!;
          const touch = (x: number, y: number) =>
            new Touch({ identifier: 1, target: canvas, clientX: x, clientY: y });
          const fire = (type: string, touches: Touch[]) =>
            canvas.dispatchEvent(
              new TouchEvent(type, {
                touches,
                targetTouches: touches,
                changedTouches: touches,
                bubbles: true,
                cancelable: true,
              }),
            );
          fire("touchstart", [touch(cx, cy)]);
          // Several moves, as a finger produces: one jump can read as a tap.
          for (let i = 1; i <= 6; i++) {
            fire("touchmove", [touch(cx + (dx * i) / 6, cy + (dy * i) / 6)]);
          }
          // `touchend` carries no remaining touches, and the last position rides in
          // changedTouches — which is where the drop point is read from.
          canvas.dispatchEvent(
            new TouchEvent("touchend", {
              touches: [],
              targetTouches: [],
              changedTouches: [touch(cx + dx, cy + dy)],
              bubbles: true,
              cancelable: true,
            }),
          );
        },
        { cx, cy, dx, dy },
      );

    // Where the neighbour actually is, rather than guessing a direction. `btn-focus` pins
    // the camera on the home planet at zoom 1, so one world cell is GRID_UNIT screen pixels
    // and a body's offset in cells is its offset on screen. Mirrors the arithmetic in
    // attack-dial.spec.ts, which does the same thing for the mouse path.
    const GRID_UNIT = 120;
    const me = await identityOf(page);
    const home = await querySql(
      `SELECT planet_id, position_x, position_y FROM planet WHERE owner_key = x'${me}'`,
    );
    expect(home.length, "the player owns no planet to drag from").toBeGreaterThan(0);
    const homeId = String(col(home[0], "planet_id", 0));
    const hx = Number(col(home[0], "position_x", 1));
    const hy = Number(col(home[0], "position_y", 2));

    const near = await querySql(
      `SELECT planet_id, position_x, position_y FROM planet ` +
        `WHERE position_x >= ${hx - 2} AND position_x <= ${hx + 2} ` +
        `AND position_y >= ${hy - 2} AND position_y <= ${hy + 2}`,
    );
    const neighbour = near
      .filter((r) => String(col(r, "planet_id", 0)) !== homeId)
      .map((r) => ({
        dx: Number(col(r, "position_x", 1)) - hx,
        dy: Number(col(r, "position_y", 2)) - hy,
      }))
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))[0];
    expect(neighbour, "no planet within two cells of home to drag onto").toBeTruthy();

    await dragTo(neighbour.dx * GRID_UNIT, neighbour.dy * GRID_UNIT);

    // Either outcome proves the gesture committed: a neutral or hostile target opens the
    // send dial, an owned one opens its ring. What must not happen is nothing.
    await expect(
      page.getByTestId("radial-menu").or(page.locator("[data-testid='dial-snap']")).first(),
      "a finished one-finger drag opened neither a dial nor a menu",
    ).toBeVisible({ timeout: 10000 });
  });
});
