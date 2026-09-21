import { describe, it, expect } from "vitest";
import { ByteBudget, RollingBytes, subnetKey } from "./egressBudget";

const MB = 1024 * 1024;

describe("subnetKey", () => {
  it("groups the pools that were actually used against this service", () => {
    // The three pools from the weekend, each a set of neighbours inside one /24. Grouping
    // them is the whole point: capping per address left every one of these free to add a
    // neighbour and carry on.
    expect(subnetKey("79.127.178.81")).toBe(subnetKey("79.127.178.82"));
    expect(subnetKey("152.233.47.67")).toBe(subnetKey("152.233.47.69"));
    expect(subnetKey("185.236.42.20")).toBe(subnetKey("185.236.42.51"));
  });

  it("keeps different /24s apart", () => {
    expect(subnetKey("79.127.178.81")).not.toBe(subnetKey("79.127.179.81"));
    expect(subnetKey("203.0.113.9")).toBe("203.0.113.0/24");
  });

  it("reduces an IPv4-mapped address to the same key as the bare form", () => {
    // Node reports this shape for an IPv4 peer on a dual-stack socket. Two keys for one
    // client would hand it two budgets.
    expect(subnetKey("::ffff:79.127.178.81")).toBe(subnetKey("79.127.178.81"));
  });

  it("groups IPv6 by /64, however the address is written", () => {
    expect(subnetKey("2001:db8:0:1:ffff::9")).toBe(subnetKey("2001:0db8:0000:0001::1"));
    expect(subnetKey("2001:db8:0:1::1")).not.toBe(subnetKey("2001:db8:0:2::1"));
  });

  it("expands :: against the full length, wherever it sits", () => {
    // "::1" elides the LEADING groups and "2001:db8::1" the trailing ones, so a naive
    // left-to-right read would give both the same /64.
    expect(subnetKey("::1")).toBe("0:0:0:0::/64");
    expect(subnetKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
  });

  it("gives anything unparseable its own bucket rather than a shared one", () => {
    expect(subnetKey("unknown")).toBe("unknown");
    expect(subnetKey("not-an-address")).toBe("not-an-address");
    expect(subnetKey("unknown")).not.toBe(subnetKey("also-unknown"));
  });
});

describe("ByteBudget", () => {
  it("lets a connect snapshot through, then bounds the socket by its rate", () => {
    const budget = new ByteBudget(16 * MB, 64 * 1024, 0);
    expect(budget.charge(2 * MB, 0), "a normal connect snapshot was refused").toBe(true);
    // Nothing has refilled yet, so the rest of the burst is all that is left.
    expect(budget.charge(15 * MB, 0)).toBe(false);
  });

  it("refuses rather than going into debt", () => {
    const budget = new ByteBudget(1000, 100, 0);
    expect(budget.charge(5000, 0)).toBe(false);
    // A debt would be repaid silently by the refill; an exhausted bucket must stay empty
    // until it has genuinely earned tokens back.
    expect(budget.remaining(0)).toBe(0);
    expect(budget.remaining(1000)).toBe(100);
  });

  it("refills at the configured rate and never past the burst", () => {
    const budget = new ByteBudget(1000, 100, 0);
    expect(budget.charge(1000, 0)).toBe(true);
    expect(budget.remaining(2000)).toBe(200);
    expect(budget.remaining(60_000), "refill ran past the burst ceiling").toBe(1000);
  });

  it("hands a promoted socket the burst it did not have when it connected", () => {
    // The case this exists for: a real player is admitted before the attestation lookup
    // answers, spends the small allowance on the bootstrap, and is then recognised. Without
    // the top-up they would spend the session paying that bootstrap off.
    const budget = new ByteBudget(6 * MB, 8 * 1024, 0);
    expect(budget.charge(6 * MB, 0)).toBe(true);
    expect(budget.remaining(0)).toBe(0);

    budget.promote(16 * MB, 64 * 1024, 0);
    expect(budget.remaining(0)).toBe(10 * MB);
    expect(budget.charge(9 * MB, 0)).toBe(true);
  });

  it("never lowers a live socket's limits", () => {
    // Demotion would kill a socket for an attestation that lapsed mid-session, which is
    // precisely when the player has done nothing wrong.
    const budget = new ByteBudget(16 * MB, 64 * 1024, 0);
    budget.promote(6 * MB, 8 * 1024, 0);
    expect(budget.remaining(0)).toBe(16 * MB);
    budget.charge(16 * MB, 0);
    expect(budget.remaining(1000)).toBe(64 * 1024);
  });
});

describe("RollingBytes", () => {
  it("keeps a subnet's total across the sockets that produced it", () => {
    // The reconnect case. A client that exhausts one socket and opens another gets a fresh
    // per-socket bucket; this counter is what remembers, so the next upgrade is refused.
    const rolling = new RollingBytes(60);
    rolling.add("79.127.178.0/24", 400 * MB, 0);
    rolling.add("79.127.178.0/24", 400 * MB, 60_000);
    expect(rolling.bytesInWindow("79.127.178.0/24", 60_000)).toBe(800 * MB);
  });

  it("forgets traffic once it leaves the window", () => {
    const rolling = new RollingBytes(60);
    rolling.add("a", 100, 0);
    expect(rolling.bytesInWindow("a", 59 * 60_000)).toBe(100);
    expect(rolling.bytesInWindow("a", 60 * 60_000), "an hour-old byte still counted").toBe(0);
  });

  it("reports the busiest keys first, which is the order shedding uses", () => {
    // Shedding closes the top talker rather than whoever trips a line first, so that the
    // disconnect lands on whoever is causing the bill rather than on a bystander.
    const rolling = new RollingBytes(60);
    rolling.add("quiet", 1 * MB, 0);
    rolling.add("loud", 900 * MB, 0);
    rolling.add("middling", 50 * MB, 0);
    expect(rolling.top(2, 0).map((t) => t.key)).toEqual(["loud", "middling"]);
  });

  it("drops keys that have gone quiet instead of keeping them forever", () => {
    const rolling = new RollingBytes(60);
    rolling.add("a", 100, 0);
    rolling.add("b", 100, 60 * 60_000);
    rolling.prune(60 * 60_000);
    expect(rolling.top(10, 60 * 60_000).map((t) => t.key)).toEqual(["b"]);
    // And the pruned key reads as zero rather than throwing.
    expect(rolling.bytesInWindow("a", 60 * 60_000)).toBe(0);
  });
});
