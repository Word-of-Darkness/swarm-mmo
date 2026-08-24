import { describe, expect, it } from "vitest";
import { canBrotli } from "./db";

/**
 * Brotli frames are meaningfully smaller than gzip on row data, and subscription snapshots
 * are the bulk of what this client receives, so it is worth asking for when it works.
 *
 * The reason it has to be probed rather than requested: the SDK decompresses through
 * `new DecompressionStream(format)`, and `withCompression("brotli")` constructs one eagerly
 * to check, throwing if the runtime rejects the format. That throw happens inside `connect()`
 * before a socket exists, so getting this wrong does not degrade the connection, it removes
 * it. No browser accepts "brotli" today (gzip, deflate and deflate-raw only), so the probe
 * currently answers no everywhere and starts answering yes on its own when one ships it.
 */
describe("canBrotli", () => {
  /** Stand in for a runtime whose DecompressionStream accepts exactly `formats`. */
  function withFormats<T>(formats: string[], body: () => T): T {
    const original = globalThis.DecompressionStream;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).DecompressionStream = class {
      constructor(format: string) {
        if (!formats.includes(format)) throw new TypeError(`Unsupported format: ${format}`);
      }
    };
    try {
      return body();
    } finally {
      globalThis.DecompressionStream = original;
    }
  }

  it("answers without throwing on the runtime it actually runs on", () => {
    // Deliberately not pinned either way: whether Node's DecompressionStream takes brotli
    // depends on the Node version, and the point of the probe is that neither answer breaks
    // anything. Throwing here is what would.
    expect(typeof canBrotli()).toBe("boolean");
  });

  it("is true when the runtime's DecompressionStream accepts brotli", () => {
    expect(withFormats(["gzip", "brotli"], canBrotli)).toBe(true);
  });

  it("is false when the runtime rejects brotli, as every current browser does", () => {
    expect(withFormats(["gzip", "deflate", "deflate-raw"], canBrotli)).toBe(false);
  });

  it("is false when a gzip prerequisite is missing, as on Safari <= 18", () => {
    // The SDK reads a brotli frame through the same async-iterator and `Blob.bytes()` path
    // as a gzip one, so a runtime that cannot do gzip cannot do brotli either, whatever its
    // DecompressionStream claims to accept.
    const original = Blob.prototype.bytes;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (Blob.prototype as any).bytes;
    try {
      expect(withFormats(["gzip", "brotli"], canBrotli)).toBe(false);
    } finally {
      Blob.prototype.bytes = original;
    }
  });
});
