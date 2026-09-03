import { test, expect } from "./helpers/base-test";
import { enterGame } from "./helpers/test-utils";

/**
 * WebKit-specific coverage. Runs only under the `ios` Playwright project
 * (`devices["iPhone 14"]`), which is where `navigator.standalone`, the `100dvh`/URL-bar
 * gap, `mask-image` and pointer capture actually diverge from Chromium.
 *
 * What is deliberately NOT re-tested here: the top-bar edge fade and the on-screen zoom
 * buttons. Both are already exercised end to end by mobile-layout.spec.ts, which the
 * `ios` project also runs (see its `testMatch`) — re-asserting the same behaviour in a
 * second file would be duplication with no new coverage, not a stronger check.
 *
 * What no test here can assert, because no browser Playwright drives emulates a physical
 * notch: `env(safe-area-inset-*)` is always 0 under WebKit. Asserting a non-zero inset
 * could never pass, and asserting "clears the notch" could never fail — so the closest
 * real regression this file can catch is a malformed `calc(16px + env(...))`, which
 * invalidates the whole declaration and drops the element to its static position, which
 * IS observable at inset 0.
 */

test.describe("iOS WebKit", () => {
  test("the install button shows with no beforeinstallprompt, and its popover is not clipped", async ({ page }) => {
    await enterGame(page);

    // Real iOS Safari never fires beforeinstallprompt (it is a Chromium-only API), so
    // unlike the chromium-project specs in install-button.spec.ts, nothing is dispatched
    // here: the iPhone UA alone should be enough for isIosDevice() to show the button.
    const button = page.locator("[title='Install app']");
    await expect(button).toBeVisible({ timeout: 10000 });

    await button.tap();
    const popover = page.getByTestId("install-ios-popover");
    await expect(popover).toBeVisible();

    // The regression this exists to catch: the popover used to be `position: absolute`
    // inside the top bar's row, which is `overflowY: hidden` and one button tall, so it
    // rendered fully clipped on real hardware. `toBeVisible()` alone does not catch that
    // — Playwright's actionability check does not look at an ancestor's overflow — so
    // confirm a real pixel at the popover's centre actually hit-tests to it.
    const box = (await popover.boundingBox())!;
    const hit = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-testid="install-ios-popover"]') != null,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    expect(hit, "the popover's own centre point should hit-test to the popover").toBe(true);
  });

  test("viewport-fit=cover is present in the served /play HTML", async ({ page }) => {
    // Stands in for a real inset assertion, which no Playwright browser can make (see the
    // file header): remove this meta tag and every env(safe-area-inset-*) on the page
    // silently resolves to 0 on real hardware too, with nothing else here to catch it.
    const response = await page.goto("/play");
    const html = await response!.text();
    expect(html).toContain('viewport-fit=cover');
  });

  test("the game shell has no page-level scroll", async ({ page }) => {
    await enterGame(page);
    // The `100dvh` guard on html/body/#root (index.html): on mobile Safari, `100vh`
    // includes the area behind the URL bar and would leave the page scrollable by that
    // sliver. `dvh` is the visible height, so nothing should overflow it.
    const overflows = await page.evaluate(
      () => document.scrollingElement!.scrollHeight > window.innerHeight + 1,
    );
    expect(overflows, "the game shell should not scroll as a page").toBe(false);
  });
});
