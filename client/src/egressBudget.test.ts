import { describe, it, expect } from "vitest";
import { ByteBudget, Cooldowns, RollingBytes, subnetKey } from "./egressBudget";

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
    // Empty, not 4000 in arrears. A debt would be repaid silently by the refill, so the
    // second charge below is the one that tells the two apart: one second earns exactly 100
    // bytes back from empty, and nothing at all from a debt.
    expect(budget.charge(1, 0), "an exhausted bucket still had tokens").toBe(false);
    expect(budget.charge(100, 1000), "the overspend was carried as debt").toBe(true);
    expect(budget.charge(1, 1000)).toBe(false);
  });

  it("refills at the configured rate", () => {
    const budget = new ByteBudget(1000, 100, 0);
    expect(budget.charge(1000, 0)).toBe(true);
    // Two seconds at 100/s. Spending exactly that and then failing by one byte pins the
    // amount from both sides.
    expect(budget.charge(200, 2000)).toBe(true);
    expect(budget.charge(1, 2000)).toBe(false);
  });

  it("never refills past the burst", () => {
    const budget = new ByteBudget(1000, 100, 0);
    expect(budget.charge(1000, 0)).toBe(true);
    // A minute at 100/s would be 6000 uncapped, so an unclamped refill would let this
    // socket spend six bursts at once after idling.
    expect(budget.charge(1000, 60_000)).toBe(true);
    expect(budget.charge(1, 60_000), "refill ran past the burst ceiling").toBe(false);
  });

  it("hands a promoted socket the burst it did not have when it connected", () => {
    // The case this exists for: a socket is admitted on the low tier because the proxy has
    // not yet loaded who it belongs to, spends that small allowance on the bootstrap, and is
    // then recognised as attested. Without the top-up they would spend the rest of the
    // session recovering from having connected before the cache caught up.
    const budget = new ByteBudget(6 * MB, 8 * 1024, 0);
    expect(budget.charge(6 * MB, 0)).toBe(true);
    expect(budget.charge(1, 0)).toBe(false);

    budget.promote(16 * MB, 64 * 1024, 0);
    expect(budget.charge(10 * MB, 0), "the top-up did not arrive").toBe(true);
    expect(budget.charge(1, 0)).toBe(false);
  });

  it("never lowers a live socket's limits", () => {
    // Demotion would kill a socket for an attestation that lapsed mid-session, which is
    // precisely when the player has done nothing wrong.
    const budget = new ByteBudget(16 * MB, 64 * 1024, 0);
    budget.promote(6 * MB, 8 * 1024, 0);
    expect(budget.charge(16 * MB, 0), "promote lowered the existing burst").toBe(true);
    expect(budget.charge(1, 0)).toBe(false);
    expect(budget.charge(64 * 1024, 1000), "promote lowered the existing rate").toBe(true);
  });
});

describe("Cooldowns", () => {
  it("refuses a key until its cooldown expires", () => {
    // The loop this breaks: a socket killed for overspending reconnects a second later,
    // streams another snapshot, and is killed again until its whole /24 is locked out.
    const cooling = new Cooldowns(60_000);
    expect(cooling.has("1.2.3.4", 0)).toBe(false);

    cooling.set("1.2.3.4", 0);
    expect(cooling.has("1.2.3.4", 1_000)).toBe(true);
    expect(cooling.has("1.2.3.4", 59_999)).toBe(true);
    expect(cooling.has("1.2.3.4", 60_000), "the cooldown outlived its duration").toBe(false);
  });

  it("cools down one address without touching its neighbours", () => {
    // The reason this is keyed on the address and not the subnet: a subnet key would cause
    // the very lockout the cooldown exists to prevent.
    const cooling = new Cooldowns(60_000);
    cooling.set("79.127.178.81", 0);
    expect(cooling.has("79.127.178.82", 1_000)).toBe(false);
  });

  it("restarts the clock on a repeat offender", () => {
    const cooling = new Cooldowns(60_000);
    cooling.set("1.2.3.4", 0);
    cooling.set("1.2.3.4", 30_000);
    expect(cooling.has("1.2.3.4", 60_001)).toBe(true);
    expect(cooling.has("1.2.3.4", 90_000)).toBe(false);
  });

  it("drops expired entries rather than growing one per address ever refused", () => {
    const cooling = new Cooldowns(60_000);
    cooling.set("1.2.3.4", 0);
    cooling.set("5.6.7.8", 0);
    cooling.prune(60_000);
    expect(size(cooling)).toBe(0);
  });

  it("keeps an entry that is still cooling down through a prune", () => {
    const cooling = new Cooldowns(60_000);
    cooling.set("1.2.3.4", 0);
    cooling.set("5.6.7.8", 30_000);
    cooling.prune(60_000);
    expect(size(cooling)).toBe(1);
    expect(cooling.has("5.6.7.8", 60_000)).toBe(true);
  });
});

/**
 * Entries a `Cooldowns` is holding, for the two leak tests above.
 *
 * Reaching past `private` rather than exposing a `size` the production code would never call:
 * the leak is real (see `prune`'s comment) but "the map is empty" is not something the proxy
 * has any reason to ask, and a getter added only for a test is a worse trade than this cast.
 */
function size(cooling: Cooldowns): number {
  return (cooling as unknown as { until: Map<string, number> }).until.size;
}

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
