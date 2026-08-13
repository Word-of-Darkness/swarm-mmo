import { describe, it, expect } from "vitest";
import {
  nextRefreshDelay,
  retryDelay,
  isHumanCheckError,
  overlayStyle,
  HUMAN_CHECK_ERROR,
} from "./attestation";

const MIN = 60 * 1000;
const TTL = 30 * MIN;

describe("nextRefreshDelay", () => {
  it("re-solves five minutes before the pass runs out", () => {
    // The lead time is the whole point: a challenge that needs a real interaction has to
    // start well before the gate would begin refusing.
    expect(nextRefreshDelay(TTL, 0, TTL)).toBe(TTL - 5 * MIN);
  });

  it("re-solves immediately once inside the lead window", () => {
    expect(nextRefreshDelay(4 * MIN, 0, TTL)).toBe(0);
  });

  it("never returns a negative delay for a pass that already expired", () => {
    // setTimeout treats a negative delay as zero anyway; being explicit keeps a expired
    // row from looking like a scheduling bug when this is read back.
    expect(nextRefreshDelay(-TTL, 0, TTL)).toBe(0);
  });

  it("never schedules further out than one TTL", () => {
    // Guards against a server clock ahead of ours parking the timer days away, which
    // would leave the tab with a pass it believes in and the server does not.
    expect(nextRefreshDelay(Number.MAX_SAFE_INTEGER, 0, TTL)).toBe(TTL);
  });
});

describe("retryDelay", () => {
  it("backs off from one second and caps at thirty", () => {
    expect(retryDelay(1)).toBe(1000);
    expect(retryDelay(2)).toBe(2000);
    expect(retryDelay(3)).toBe(4000);
    expect(retryDelay(99)).toBe(30_000);
  });

  it("treats a zeroth failure as the first rather than halving the base", () => {
    expect(retryDelay(0)).toBe(1000);
  });
});

describe("overlayStyle", () => {
  it("puts a challenge that needs a click in front of the player", () => {
    // The bug this guards: the widget used to stay parked off-screen even when Cloudflare
    // asked for an interaction, so the solve could only time out and every gated action
    // stayed refused for the rest of the session.
    const s = overlayStyle(true);
    expect(s.left).toBe("0");
    expect(s.width).toBe("100%");
    expect(s.height).toBe("100%");
    expect(Number(s.zIndex)).toBeGreaterThan(0);
  });

  it("keeps the invisible case out of the way without hiding it", () => {
    const s = overlayStyle(false);
    expect(s.left.startsWith("-")).toBe(true);
    // Turnstile refuses to run in a container it considers hidden, so neither state may
    // reach for display:none however tempting it looks.
    expect(s.display).not.toBe("none");
    expect(overlayStyle(true).display).not.toBe("none");
  });
});

describe("isHumanCheckError", () => {
  it("matches the module's refusal however the SDK wraps it", () => {
    // The SDK surfaces a reducer Err as an Error whose message embeds the string, so
    // matching has to be on a substring rather than equality.
    expect(isHumanCheckError(new Error(HUMAN_CHECK_ERROR))).toBe(true);
    expect(isHumanCheckError(new Error(`reducer failed: ${HUMAN_CHECK_ERROR}`))).toBe(true);
    expect(isHumanCheckError(HUMAN_CHECK_ERROR)).toBe(true);
  });

  it("ignores every other failure", () => {
    // A false positive here would re-solve a captcha on an ordinary "Not enough probes".
    expect(isHumanCheckError(new Error("Not enough probes"))).toBe(false);
    expect(isHumanCheckError(null)).toBe(false);
    expect(isHumanCheckError(undefined)).toBe(false);
  });
});
