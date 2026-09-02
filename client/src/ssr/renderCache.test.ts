import { describe, expect, it } from "vitest";

import { createRenderCache } from "./renderCache.js";
import { sendHtml } from "./http.js";

/**
 * The memo behind the server-rendered pages. Two properties matter, and the second is the
 * one that would be a security bug rather than a slow page: the CSP nonce must not be
 * cached along with the body.
 */
describe("render cache", () => {
  it("renders a key once and replays it", () => {
    const cached = createRenderCache();
    let renders = 0;
    const render = () => {
      renders += 1;
      return `<p>${renders}</p>`;
    };

    expect(cached("patch-notes", render)).toBe("<p>1</p>");
    expect(cached("patch-notes", render)).toBe("<p>1</p>");
    expect(cached("patch-notes", render)).toBe("<p>1</p>");
    expect(renders).toBe(1);
  });

  it("keeps separate keys apart", () => {
    const cached = createRenderCache();
    expect(cached("article:combat", () => "combat")).toBe("combat");
    expect(cached("article:suns", () => "suns")).toBe("suns");
    // And neither evicted the other.
    expect(cached("article:combat", () => "recomputed")).toBe("combat");
  });

  it("caches an empty render rather than re-running it", () => {
    // `undefined` is the miss signal, so a page that legitimately renders "" must not be
    // mistaken for one that was never rendered.
    const cached = createRenderCache();
    let renders = 0;
    const render = () => {
      renders += 1;
      return "";
    };
    expect(cached("empty", render)).toBe("");
    expect(cached("empty", render)).toBe("");
    expect(renders).toBe(1);
  });

  it("does not cache the CSP nonce with the body", () => {
    // THE regression this test exists for. `sendHtml` injects the nonce per request, after
    // the cache has returned; caching a page with one reader's nonce baked in would hand it
    // to every later reader, and their inline scripts would then be the ones blocked.
    const cached = createRenderCache();
    const page = () => "<html><head></head><body><script>run()</script></body></html>";

    const sent: string[] = [];
    const fakeRes = (nonce: string) => ({
      locals: { cspNonce: nonce },
      setHeader: () => {},
      type: () => ({ send: (html: string) => sent.push(html) }),
    });

    // Same cached body, two requests.
    for (const nonce of ["nonce-a", "nonce-b"]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      sendHtml(fakeRes(nonce) as any, cached("landing", page));
    }

    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain('nonce="nonce-a"');
    expect(sent[0]).not.toContain("nonce-b");
    expect(sent[1]).toContain('nonce="nonce-b"');
    expect(sent[1]).not.toContain("nonce-a");
  });
});
