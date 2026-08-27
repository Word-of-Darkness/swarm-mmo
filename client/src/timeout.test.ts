import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleWithin, TimeoutError, withTimeout } from "./timeout";

describe("withTimeout", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("passes a value that arrives in time through unchanged", async () => {
    const p = withTimeout(Promise.resolve(42), 1000, "value");
    await expect(p).resolves.toBe(42);
  });

  it("passes a rejection that arrives in time through unchanged", async () => {
    const boom = new Error("boom");
    const p = withTimeout(Promise.reject(boom), 1000, "value");
    await expect(p).rejects.toBe(boom);
  });

  it("rejects with TimeoutError once the deadline passes", async () => {
    const never = new Promise<number>(() => {});
    const p = withTimeout(never, 1000, "spawn");
    const outcome = expect(p).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await outcome;
  });

  it("names the label and the deadline in the error", async () => {
    const never = new Promise<number>(() => {});
    const p = withTimeout(never, 250, "spawn").then(
      () => null,
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    await vi.advanceTimersByTimeAsync(250);
    expect(await p).toBe("spawn did not settle within 250 ms");
  });

  it("does not fire the timer after the promise has settled", async () => {
    // A stray timer would show up as an unhandled rejection; vitest would report it.
    const p = withTimeout(Promise.resolve("ok"), 10, "value");
    await expect(p).resolves.toBe("ok");
    await vi.advanceTimersByTimeAsync(20);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("settleWithin", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("returns the value when it arrives in time", async () => {
    await expect(settleWithin(Promise.resolve(true), 1000, false)).resolves.toBe(true);
  });

  it("returns the fallback once the deadline passes", async () => {
    const never = new Promise<boolean>(() => {});
    const p = settleWithin(never, 1000, false);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toBe(false);
  });

  it("still surfaces a real rejection rather than swallowing it as a timeout", async () => {
    const boom = new Error("boom");
    await expect(settleWithin(Promise.reject(boom), 1000, false)).rejects.toBe(boom);
  });
});
