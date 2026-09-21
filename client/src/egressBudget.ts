/**
 * Byte accounting for the proxied SpacetimeDB WebSockets.
 *
 * Its own module, and pure, for the same reason `socketCap.ts` is: `server.ts` starts a
 * listener at import time and so cannot be unit-tested, and the e2e suite points the browser
 * straight at SpacetimeDB and never traverses the proxy at all. Everything here takes the
 * current time as an argument rather than reading a clock, so a test can drive a whole hour
 * through it in a millisecond.
 *
 * Why bytes and not sockets: the socket cap in `socketCap.ts` bounds how many connections one
 * address may hold, which bounds nothing about what they cost. A single connection can
 * subscribe to any query the module exposes and re-subscribe as often as it likes, and none of
 * that is visible as a request — Railway's HTTP log records one line per socket, with no byte
 * counts. Counting what we actually send is the only measure that tracks the bill.
 */

/**
 * The key an address is grouped under for budget purposes: IPv4 to its /24, IPv6 to its /64.
 *
 * Addresses are grouped rather than counted individually because a pool of adjacent addresses
 * is the cheapest way around any per-address limit, and is what was actually used against this
 * service: three separate pools, each of them neighbours inside one /24.
 *
 * Grouping is used for the BYTE budget only, never for a socket count. A mobile carrier or a
 * campus NAT puts many real players behind one /24, and refusing them by headcount would
 * refuse the cheap alongside the expensive; a byte budget only bites whoever spends it.
 *
 * Anything unrecognised is returned unchanged, so an unparseable address gets its own bucket
 * instead of sharing one with every other unparseable address.
 */
export function subnetKey(address: string): string {
  // IPv4-mapped IPv6 ("::ffff:1.2.3.4") is what Node reports for an IPv4 peer on a
  // dual-stack socket, so it has to reduce to the same /24 as the bare form or the same
  // client would hold two budgets.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const plain = mapped ? mapped[1] : address;

  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(plain);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;

  if (plain.includes(":")) {
    const groups = expandIpv6(plain);
    if (groups) return `${groups.slice(0, 4).join(":")}::/64`;
  }

  return address;
}

/**
 * The eight groups of an IPv6 address, or null if it does not parse.
 *
 * Only the first four are ever read, but the "::" run has to be expanded against the full
 * length to know which groups those are: in "2001:db8::1" the elision sits at the end, and in
 * "::1" it sits at the front, so the leading groups differ entirely.
 */
function expandIpv6(address: string): string[] | null {
  const zoneless = address.split("%")[0];
  const halves = zoneless.split("::");
  if (halves.length > 2) return null;

  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1) {
    if (head.length !== 8) return null;
    return head.map(normalizeGroup);
  }

  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array<string>(missing).fill("0"), ...tail].map(normalizeGroup);
}

/** One IPv6 group without leading zeroes, so "0db8" and "db8" produce the same key. */
function normalizeGroup(group: string): string {
  const trimmed = group.replace(/^0+/, "");
  return trimmed === "" ? "0" : trimmed.toLowerCase();
}

/**
 * A token bucket over bytes: a burst allowance that refills at a fixed rate.
 *
 * The burst is what pays for a connect. A client that joins is sent a snapshot of everything
 * it subscribes to before it is sent anything else, so the allowance has to cover that in one
 * go or no one could ever connect; the refill rate is what bounds the socket from then on.
 */
export class ByteBudget {
  private capacity: number;
  private ratePerMs: number;
  private tokens: number;
  private updatedAt: number;

  constructor(burstBytes: number, refillBytesPerSec: number, nowMs: number) {
    this.capacity = burstBytes;
    this.ratePerMs = refillBytesPerSec / 1000;
    this.tokens = burstBytes;
    this.updatedAt = nowMs;
  }

  /** Bytes currently available. Exposed for the log line that explains a disconnect. */
  remaining(nowMs: number): number {
    this.refill(nowMs);
    return this.tokens;
  }

  /**
   * Spend `bytes`, or report the budget exhausted.
   *
   * Refuses rather than going negative, so a single huge delta cannot put a socket into a
   * debt that the refill then spends the next minute paying off silently.
   */
  charge(bytes: number, nowMs: number): boolean {
    this.refill(nowMs);
    if (bytes > this.tokens) {
      this.tokens = 0;
      return false;
    }
    this.tokens -= bytes;
    return true;
  }

  /**
   * Raise the limits on a socket that has since been recognised as a real player.
   *
   * A connection is admitted before we know whether its identity has passed the browser
   * check — the check is looked up asynchronously, and blocking the handshake on it would put
   * a database round trip in front of every connect. So a socket starts on the low tier and is
   * promoted when the answer arrives, which means the promotion has to hand over the
   * difference in burst as well as the new rate: the bootstrap it already paid for came out of
   * the small allowance, and without the top-up an ordinary player would spend the rest of the
   * session recovering from having connected.
   *
   * Never lowers anything. Demotion would be a second way for a live socket to die, for an
   * attestation that expired while somebody was playing, which is exactly when a player has
   * done nothing wrong.
   */
  promote(burstBytes: number, refillBytesPerSec: number, nowMs: number): void {
    this.refill(nowMs);
    const gained = Math.max(0, burstBytes - this.capacity);
    this.capacity = Math.max(this.capacity, burstBytes);
    this.ratePerMs = Math.max(this.ratePerMs, refillBytesPerSec / 1000);
    this.tokens = Math.min(this.capacity, this.tokens + gained);
  }

  private refill(nowMs: number): void {
    const elapsed = Math.max(0, nowMs - this.updatedAt);
    this.updatedAt = nowMs;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.ratePerMs);
  }
}

/** One key's share of the traffic, as `top` reports it. */
export interface Talker {
  key: string;
  bytes: number;
}

/**
 * Bytes per key over a rolling window, in one-minute buckets.
 *
 * Buckets rather than a running total because the budget has to be "in the last hour", not
 * "since the process started": a service that has been up for a week would otherwise refuse
 * everyone forever on the strength of traffic nobody remembers.
 *
 * Keys are whatever the caller wants to bound — a subnet, or the single global key. Counting
 * by subnet is what makes a per-socket budget stick, because the count outlives the socket: a
 * client that exhausts one connection and immediately opens another would otherwise get a
 * fresh allowance every time, which is the entire trick the per-address socket cap failed to
 * stop.
 */
export class RollingBytes {
  private readonly buckets = new Map<string, Map<number, number>>();
  private readonly windowMinutes: number;

  constructor(windowMinutes: number) {
    this.windowMinutes = windowMinutes;
  }

  add(key: string, bytes: number, nowMs: number): void {
    if (bytes <= 0) return;
    const minute = Math.floor(nowMs / 60_000);
    let perMinute = this.buckets.get(key);
    if (!perMinute) {
      perMinute = new Map();
      this.buckets.set(key, perMinute);
    }
    perMinute.set(minute, (perMinute.get(minute) ?? 0) + bytes);
  }

  bytesInWindow(key: string, nowMs: number): number {
    const perMinute = this.buckets.get(key);
    if (!perMinute) return 0;
    const oldest = Math.floor(nowMs / 60_000) - this.windowMinutes + 1;
    let total = 0;
    for (const [minute, bytes] of perMinute) {
      if (minute >= oldest) total += bytes;
    }
    return total;
  }

  /** The `n` busiest keys, most bytes first. Ties keep insertion order. */
  top(n: number, nowMs: number): Talker[] {
    const totals: Talker[] = [];
    for (const key of this.buckets.keys()) {
      const bytes = this.bytesInWindow(key, nowMs);
      if (bytes > 0) totals.push({ key, bytes });
    }
    totals.sort((a, b) => b.bytes - a.bytes);
    return totals.slice(0, n);
  }

  /**
   * Drop everything that has fallen out of the window, and any key left with nothing.
   *
   * Without this the map grows by one entry for every address ever seen and never shrinks —
   * the same leak `SocketCap` avoids by deleting an address once its last socket goes.
   */
  prune(nowMs: number): void {
    const oldest = Math.floor(nowMs / 60_000) - this.windowMinutes + 1;
    for (const [key, perMinute] of this.buckets) {
      for (const minute of perMinute.keys()) {
        if (minute < oldest) perMinute.delete(minute);
      }
      if (perMinute.size === 0) this.buckets.delete(key);
    }
  }
}
