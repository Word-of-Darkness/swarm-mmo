import { Identity } from "spacetimedb";

/**
 * The SDK's `Identity.toHexString()` is not memoized: every call runs the u256
 * through a `BinaryWriter`, allocates a 32-byte buffer, builds 32 two-character
 * strings and joins them. The render loop calls it once or twice per planet, per
 * sun and per swarm, every frame, which put it high in the allocation profile.
 *
 * A plain `Map` keyed on the underlying u256 hits essentially always after the
 * first frame. It is capped, because the key space is every identity the tab has
 * ever seen rather than the ones it currently holds: entries arrive from rows that
 * later leave the client cache, from chat and log rows, and from players who have
 * since been eliminated, and nothing removed them. Over a long session that grew
 * without limit.
 */
const hexCache = new Map<bigint, string>();

/**
 * Most identities memoised at once.
 *
 * Far above any plausible working set — the identities touched in one frame are the
 * ones on screen plus the clan and leaderboard — so a full frame never evicts an
 * entry it is about to want. Eviction is correctness-neutral in any case: a miss
 * recomputes from the SDK, which is what this cache exists to avoid, not something
 * it can get wrong.
 */
export const HEX_CACHE_MAX = 4096;

/** Memoise a hex string, dropping the oldest entries once the cache is full. */
function rememberHex(key: bigint, hex: string): void {
  hexCache.set(key, hex);
  // A Map iterates in insertion order, so the first key is the oldest one held.
  while (hexCache.size > HEX_CACHE_MAX) {
    const oldest = hexCache.keys().next();
    if (oldest.done) break;
    hexCache.delete(oldest.value);
  }
}

/** Entries currently memoised. Exported for the test that pins the cap. */
export function hexCacheSize(): number {
  return hexCache.size;
}

/** Memoized `Identity.toHexString()`. */
export function hexOf(id: Identity): string {
  const key = id.__identity__;
  let hex = hexCache.get(key);
  if (hex === undefined) {
    hex = id.toHexString();
    rememberHex(key, hex);
  }
  return hex;
}

/** Memoized, null-tolerant `hexOf`. Returns null for an absent identity. */
export function hexOfOrNull(id: Identity | null | undefined): string | null {
  return id ? hexOf(id) : null;
}

/**
 * Compare an identity against a hex string without materialising a string.
 * `hexOf` is cheap once warm, but the equality tests run per entity per frame
 * and this skips the map lookup too.
 */
export function identityIs(id: Identity | null | undefined, hexKey: bigint | null): boolean {
  return id != null && hexKey !== null && id.__identity__ === hexKey;
}

/**
 * Parse a 64-character identity hex string into the u256 key `identityIs` compares.
 * Goes through the SDK's own `Identity` constructor rather than `BigInt("0x" + hex)`:
 * the SDK's hex encoding reverses the byte array, so a hand-rolled conversion would
 * not round-trip. Returns null for anything that is not a valid identity hex.
 */
export function hexKey(hex: string): bigint | null {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return null;
  const id = new Identity(hex);
  // Seed the cache while we are here: the same identity is about to be looked up
  // by `hexOf` from row data, and this saves the first conversion.
  rememberHex(id.__identity__, hex.toLowerCase());
  return id.__identity__;
}
