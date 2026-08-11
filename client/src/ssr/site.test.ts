import { describe, expect, it } from "vitest";

import { CANONICAL_ORIGIN, isIndexableHost } from "./site.js";

/**
 * Which hosts a crawler may index. server.ts reads this for the `X-Robots-Tag` header and
 * for robots.txt, so a host that wrongly passes here becomes a second indexed copy of the
 * site, and a host that wrongly fails drops the real pages out of search.
 */
describe("indexable hosts", () => {
  it("indexes the canonical host and the apex that redirects to it", () => {
    expect(isIndexableHost("www.swarm-mmo.com")).toBe(true);
    expect(isIndexableHost("swarm-mmo.com")).toBe(true);
    // Derived, not hand-copied: a moved canonical must move the allow-list with it.
    expect(isIndexableHost(new URL(CANONICAL_ORIGIN).host)).toBe(true);
  });

  it("does not index the staging deploy or a preview host", () => {
    expect(isIndexableHost("swarm-mmo-staging.up.railway.app")).toBe(false);
    expect(isIndexableHost("swarm-mmo-production-abc123.up.railway.app")).toBe(false);
  });

  it("does not index a development host", () => {
    // Uncrawlable anyway, but the same rule covering it is what keeps the production path
    // the only special case rather than one of several.
    expect(isIndexableHost("localhost:8080")).toBe(false);
    expect(isIndexableHost("127.0.0.1:8081")).toBe(false);
  });

  it("ignores the port and the case of the Host header", () => {
    // Both are the client's to choose, and neither changes which site is being served.
    expect(isIndexableHost("WWW.Swarm-MMO.com")).toBe(true);
    expect(isIndexableHost("www.swarm-mmo.com:443")).toBe(true);
  });

  it("does not index a host that only looks canonical", () => {
    // The Host header is attacker-controlled. A substring or suffix match would hand a
    // noindex-free response to anyone who registered the right domain.
    expect(isIndexableHost("swarm-mmo.com.evil.example")).toBe(false);
    expect(isIndexableHost("notswarm-mmo.com")).toBe(false);
    expect(isIndexableHost("evil.swarm-mmo.com")).toBe(false);
    expect(isIndexableHost(undefined)).toBe(false);
    expect(isIndexableHost("")).toBe(false);
  });
});
