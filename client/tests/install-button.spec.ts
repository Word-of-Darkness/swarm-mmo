import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState } from "./helpers/test-utils";

test.beforeAll(async () => { await resetModuleState(); });

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

test.describe("Install button", () => {
  test("hidden when the browser offers no install prompt", async ({ page }) => {
    await enterGame(page);
    // Headless Chromium never fires beforeinstallprompt, so nothing to install.
    await expect(page.locator("[title='Install app']")).toHaveCount(0);
  });

  test("appears on beforeinstallprompt and fires the prompt on click", async ({ page }) => {
    await enterGame(page);

    // Stand in for the browser's own event: the module-scope listener is already
    // registered by the time the page is interactive, so a synthetic dispatch
    // exercises the real path.
    await page.evaluate(() => {
      const e = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string }>;
      };
      e.prompt = async () => {
        (window as unknown as { __promptCalled?: boolean }).__promptCalled = true;
      };
      e.userChoice = Promise.resolve({ outcome: "accepted" });
      window.dispatchEvent(e);
    });

    const button = page.locator("[title='Install app']");
    await expect(button).toBeVisible({ timeout: 5000 });

    await button.click();

    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __promptCalled?: boolean }).__promptCalled))
      .toBe(true);

    // Chrome hands out the event once, so the button retires with it.
    await expect(button).toHaveCount(0);
  });

  test("disappears again on appinstalled", async ({ page }) => {
    await enterGame(page);

    await page.evaluate(() => {
      const e = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string }>;
      };
      e.prompt = async () => {};
      e.userChoice = Promise.resolve({ outcome: "accepted" });
      window.dispatchEvent(e);
    });

    await expect(page.locator("[title='Install app']")).toBeVisible({ timeout: 5000 });

    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    await expect(page.locator("[title='Install app']")).toHaveCount(0);
  });
});

test.describe("Install button on iOS", () => {
  test.use({ userAgent: IPHONE_UA });

  test("shows without an install event and explains Add to Home Screen", async ({ page }) => {
    await enterGame(page);

    const button = page.locator("[title='Install app']");
    await expect(button).toBeVisible({ timeout: 10000 });

    await expect(page.getByText(/Add to Home Screen/i)).toHaveCount(0);
    await button.click();
    const popover = page.getByTestId("install-ios-popover");
    await expect(popover).toBeVisible();
    await expect(page.getByText(/Add to Home Screen/i)).toBeVisible();

    // `toBeVisible()` alone does not prove the popover is unclipped: it is portalled out
    // of the top bar's row precisely because that row is `overflowY: hidden` and one
    // button tall, and Playwright's actionability check does not look at an ancestor's
    // overflow. Confirm a real pixel of it hit-tests to the popover itself, which fails
    // if it ever moves back inside a clipping ancestor.
    const box = (await popover.boundingBox())!;
    const hit = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return el?.closest('[data-testid="install-ios-popover"]') != null;
      },
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    expect(hit, "the popover's own centre point should hit-test to the popover").toBe(true);

    // Toggling closes it again.
    await button.click();
    await expect(page.getByText(/Add to Home Screen/i)).toHaveCount(0);
  });
});
