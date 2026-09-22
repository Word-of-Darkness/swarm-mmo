/**
 * Whether the service connection's repeated reducer timeouts mean the socket is dead, not
 * merely slow.
 *
 * Its own module, and pure, for the same reason the rest of `server.ts`'s helpers are:
 * `server.ts` starts a listener at import time and cannot be unit-tested.
 *
 * Why this exists: the SDK never rejects a pending reducer call when its socket dies quietly
 * (see the doc on `serviceCall` in `server.ts`), and Node's WebSocket in this SDK version
 * exposes no ping/keepalive to detect a half-open connection either. A timeout is the only
 * signal available, but a single one is not proof the connection is gone — a slow response
 * under load is not distinguishable from a dead socket for one data point. Two timeouts
 * inside a short window is: a real reply would have landed for at least one of them.
 */
export class ServiceHealth {
  private readonly windowMs: number;
  private firstTimeoutAt: number | null = null;
  private count = 0;

  constructor(windowMs: number) {
    this.windowMs = windowMs;
  }

  /**
   * Record a reducer-call timeout at `nowMs`. Returns true once this is the second timeout
   * inside `windowMs` of the first — the signal to treat the connection as dead.
   *
   * A timeout outside the window restarts counting from it rather than accumulating forever,
   * so two timeouts a day apart (ordinary, unrelated slow calls) never trip this.
   */
  recordTimeout(nowMs: number): boolean {
    if (this.firstTimeoutAt === null || nowMs - this.firstTimeoutAt > this.windowMs) {
      this.firstTimeoutAt = nowMs;
      this.count = 1;
      return false;
    }
    this.count++;
    return this.count >= 2;
  }

  /** A reducer call came back. Whatever was wrong, it is not wrong any more. */
  recordSuccess(): void {
    this.firstTimeoutAt = null;
    this.count = 0;
  }
}
