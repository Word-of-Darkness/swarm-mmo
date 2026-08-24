import { test, expect } from "./helpers/base-test";

const EXPRESS = "http://127.0.0.1:8081";

/**
 * The Content-Security-Policy the Express layer sets per request.
 *
 * The rule that needs pinning is the one that is silent when broken: a nonce in a directive
 * makes browsers ignore `'unsafe-inline'` in that same directive (CSP 2 and later). Adding
 * one to `style-src` therefore does not tighten anything, it disables the `'unsafe-inline'`
 * that every inline style depends on, and every server-rendered page arrives unstyled with
 * nothing in the server log to show for it. Scripts are the opposite case: they carry the
 * nonce and must not fall back to `'unsafe-inline'`.
 */
test.describe("Content-Security-Policy", () => {
  test("style-src allows inline styles and carries no nonce", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/`);
    expect(res.status()).toBe(200);
    const csp = res.headers()["content-security-policy"];
    expect(csp, "no CSP header was set").toBeTruthy();

    const styleSrc = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("style-src"));
    expect(styleSrc, "no style-src directive").toBeTruthy();
    expect(styleSrc).toContain("'unsafe-inline'");
    // The whole point: a nonce here would void the 'unsafe-inline' just asserted.
    expect(styleSrc, "a nonce in style-src voids 'unsafe-inline' and unstyles every page")
      .not.toContain("nonce-");
  });

  test("script-src carries a per-request nonce and the document's inline scripts match it", async ({ request }) => {
    const res = await request.get(`${EXPRESS}/`);
    const csp = res.headers()["content-security-policy"];
    const scriptSrc = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src"))!;
    const nonce = /'nonce-([^']+)'/.exec(scriptSrc)?.[1];
    expect(nonce, "script-src has no nonce").toBeTruthy();

    // Every inline script the browser executes has to carry that nonce, or it is blocked.
    // Data blocks are exempt and must stay untouched: `type="application/ld+json"` is never
    // executed, so CSP has nothing to gate, and rewriting its tag moves the structured data
    // out from under everything that matches on it.
    const html = await res.text();
    for (const tag of html.match(/<script(?![^>]*\ssrc=)[^>]*>/gi) ?? []) {
      const type = /\stype\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.trim().toLowerCase();
      const executable =
        !type || type === "module" || type === "text/javascript" || type === "application/javascript";
      if (executable) {
        expect(tag, `an inline script is missing the nonce: ${tag}`).toContain(`nonce="${nonce}"`);
      } else {
        expect(tag, `a data block must not be rewritten: ${tag}`).not.toContain("nonce=");
      }
    }
  });

  test("a second request gets a different nonce", async ({ request }) => {
    const nonceOf = async () => {
      const csp = (await request.get(`${EXPRESS}/`)).headers()["content-security-policy"];
      return /'nonce-([^']+)'/.exec(csp)?.[1];
    };
    expect(await nonceOf()).not.toBe(await nonceOf());
  });
});
