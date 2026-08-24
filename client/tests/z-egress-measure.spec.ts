import { test, type Page } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

/**
 * How many bytes the server sends this client, per scenario.
 *
 * Not an assertion, a measurement: the thresholds worth pinning would depend on how much
 * world happens to sit around the test player's home, which varies per run. Skipped unless
 * MEASURE is set, so it never runs in CI. Run it on both sides of a change to compare:
 *
 *     MEASURE=1 npx playwright test z-egress-measure --project=chromium --reporter=line
 *
 * The counts are raw frame bytes, so they are what the bill is charged for — the wrapper
 * sits on the socket, below the SDK's decompressor, and sees the compressed frames.
 *
 * Point it at a populated world. Against the e2e harness's own world the whole initial
 * subscription is a couple of KiB and the camera phases read as zero, because the saving is
 * proportional to how many rows a tile holds and there are almost none: measured 2.7 KiB to
 * connect and under 50 bytes for everything after. That is a property of the fixture, not of
 * the client. The tile-size behaviour itself is pinned deterministically in the
 * `tiling hysteresis` block of src/gameLogic.test.ts, which is where to look for a
 * regression; this spec is for putting a number on a real world.
 */
const MEASURING = !!process.env.MEASURE;

/** Count every byte arriving on every WebSocket the page opens, from before it opens one. */
async function countBytes(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __wsBytes?: number };
    w.__wsBytes = 0;
    const Original = WebSocket;
    class Counted extends Original {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        this.addEventListener("message", (e: MessageEvent) => {
          const d = e.data;
          const n = d instanceof ArrayBuffer ? d.byteLength : typeof d === "string" ? d.length : 0;
          w.__wsBytes = (w.__wsBytes ?? 0) + n;
        });
      }
    }
    (window as unknown as { WebSocket: unknown }).WebSocket = Counted;
  });
}

const readBytes = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __wsBytes?: number }).__wsBytes ?? 0);

test.describe("Egress measurement", () => {
  test.skip(!MEASURING, "set MEASURE=1 to record byte counts");

  test("records bytes received per camera scenario", async ({ page }) => {
    test.setTimeout(180000);
    await countBytes(page);
    await enterGame(page);
    await page.locator("[title='Focus player']").click();
    await page.waitForTimeout(3000);

    // Every wheel event has to land on the canvas, so park the pointer in the middle of it.
    const box = (await page.locator("canvas").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

    const phases: Array<[string, number]> = [];
    let mark = await readBytes(page);
    const record = async (label: string) => {
      const now = await readBytes(page);
      phases.push([label, now - mark]);
      mark = now;
    };
    phases.push(["connect and settle", mark]);

    // Zoom across a tile-size step and back, ten times. Without the tiling hysteresis every
    // crossing renumbers the grid, so this is where that change shows up.
    for (let i = 0; i < 10; i++) {
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(400);
      await page.mouse.wheel(0, -200);
      await page.waitForTimeout(400);
    }
    await record("10 zoom oscillations");

    // A pan of several tiles out and back: the tiles that leave are re-sent on return.
    for (const key of ["d", "a"]) {
      await page.keyboard.down(key);
      await page.waitForTimeout(4000);
      await page.keyboard.up(key);
      await page.waitForTimeout(1500);
    }
    await record("pan out and back");

    // A still camera. This is what a tab left open costs, and what light mode trims.
    await page.waitForTimeout(30000);
    await record("30s idle");

    const total = phases.reduce((sum, [, n]) => sum + n, 0);
    for (const [label, n] of phases) {
      console.log(`[egress] ${label.padEnd(22)} ${(n / 1024).toFixed(1).padStart(9)} KiB`);
    }
    console.log(`[egress] ${"total".padEnd(22)} ${(total / 1024).toFixed(1).padStart(9)} KiB`);
  });
});
