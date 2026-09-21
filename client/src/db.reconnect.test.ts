import { describe, expect, it } from "vitest";
import { reconnectPlan, type ReconnectState } from "./db";

/**
 * The reconnect backoff, and specifically the thing it got wrong.
 *
 * Reaching `ready` used to forgive the backoff on its own. That is right for the failure it
 * was written against — a socket that dies before its subscriptions apply — and wrong for the
 * one the proxy's egress budget introduced, where the server closes a socket that has been
 * playing happily for a few seconds. Forgiving that one meant reconnecting at the one-second
 * floor, re-streaming the world snapshot that ran the budget down, and being closed again:
 * a loop that runs its own /24 through the proxy's hourly ceiling in about a minute and locks
 * every other player behind that address out with it.
 *
 * These pin the two halves of the rule (how long a session has to last, and that `readyAt` is
 * consumed rather than left to latch) without standing a connection up.
 */

/** Mirrors the module constants, which are deliberately not exported. */
const HEALTHY_SESSION_MS = 60_000;
const FAILED_CONNECTS_BEFORE_COOLDOWN = 5;
const FAILED_CONNECT_DELAY = 60_000;

function state(over: Partial<ReconnectState> = {}): ReconnectState {
  return { readyAt: 0, nowMs: 0, reconnectDelay: 1000, failedConnects: 0, ...over };
}

describe("reconnectPlan", () => {
  it("counts a connection that never reached ready", () => {
    const plan = reconnectPlan(state({ failedConnects: 2 }));
    expect(plan.failedConnects).toBe(3);
    expect(plan.delay).toBe(1000);
  });

  it("counts a session that reached ready and died moments later", () => {
    // The egress kill. Under the old rule this reset to zero and retried in one second,
    // forever.
    const plan = reconnectPlan(state({ readyAt: 0.5, nowMs: 5_000, failedConnects: 3 }));
    expect(plan.failedConnects).toBe(4);
  });

  it("forgives a session that lasted", () => {
    const plan = reconnectPlan(state({
      readyAt: 1,
      nowMs: HEALTHY_SESSION_MS + 1,
      reconnectDelay: 30_000,
      failedConnects: 4,
    }));
    expect(plan.failedConnects).toBe(0);
    expect(plan.reconnectDelay).toBe(1000);
    expect(plan.delay).toBe(1000);
  });

  it("treats the healthy threshold as inclusive", () => {
    const exactly = reconnectPlan(state({ readyAt: 0, nowMs: HEALTHY_SESSION_MS, failedConnects: 1 }));
    // readyAt 0 means "never reached ready", so a session has to start at 1ms to be judged.
    expect(exactly.failedConnects).toBe(2);
    expect(reconnectPlan(state({ readyAt: 1, nowMs: HEALTHY_SESSION_MS + 1, failedConnects: 1 }))
      .failedConnects).toBe(0);
    expect(reconnectPlan(state({ readyAt: 1, nowMs: HEALTHY_SESSION_MS, failedConnects: 1 }))
      .failedConnects).toBe(2);
  });

  it("does not let one good session forgive every failure that follows it", () => {
    // The latch. `readyAt` is consumed by the caller, so the SECOND failure in a row is
    // judged on its own connection rather than on a session that ended minutes ago. Without
    // this the count never passes 1 and the client retries at the floor indefinitely, which
    // is the loop the backoff exists to stop.
    const first = reconnectPlan(state({ readyAt: 1, nowMs: 600_000, failedConnects: 4 }));
    expect(first.failedConnects).toBe(0);

    // What the caller does next: readyAt cleared, counters carried forward.
    const second = reconnectPlan(state({
      readyAt: 0,
      nowMs: 615_000,
      reconnectDelay: first.reconnectDelay,
      failedConnects: first.failedConnects,
    }));
    expect(second.failedConnects, "a stale readyAt forgave a later failure").toBe(1);
  });

  it("floors the delay once the failures pile up", () => {
    const below = reconnectPlan(state({
      reconnectDelay: 16_000,
      failedConnects: FAILED_CONNECTS_BEFORE_COOLDOWN - 2,
    }));
    expect(below.delay).toBe(16_000);

    const at = reconnectPlan(state({
      reconnectDelay: 16_000,
      failedConnects: FAILED_CONNECTS_BEFORE_COOLDOWN - 1,
    }));
    expect(at.delay).toBe(FAILED_CONNECT_DELAY);
  });

  it("floors above the ordinary backoff ceiling, not at it", () => {
    // `MAX_RECONNECT_DELAY` is 30s and the cooldown is 60s, so the floor has to win. Easy to
    // break by clamping the two together.
    const plan = reconnectPlan(state({
      reconnectDelay: 30_000,
      failedConnects: FAILED_CONNECTS_BEFORE_COOLDOWN,
    }));
    expect(plan.delay).toBe(60_000);
  });
});
