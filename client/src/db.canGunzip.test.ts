import { describe, expect, it } from "vitest";
import { canGunzip } from "./db";

/**
 * Regression for the iOS "connection lost" bug: the SpacetimeDB SDK's browser
 * decompressor reads every gzip-compressed WebSocket frame through
 * `ReadableStream`'s async iterator and then `Blob.bytes()`. Safari 18 and older (every
 * iOS browser below iOS 26, since they are all WebKit) has neither, so the SDK threw
 * inside an async `onmessage` handler whose rejection nothing observed — frames were
 * silently dropped instead of erroring. The socket looked alive (the handshake and the
 * small phase-1 subscription happen to arrive uncompressed) right up until the large
 * phase-2 world subscription, which crosses the server's compression threshold, never
 * arrived; the 15s connect watchdog then declared the connect failed on every retry.
 *
 * `canGunzip()` is what `connect()` asks before requesting gzip, so this exercises the
 * exact runtimes that broke: one with both APIs present (today's browsers, including
 * current WebKit) and one with them removed (Safari 18 and older).
 */
describe("canGunzip", () => {
  it("is true when the runtime has the SDK's decompressor dependencies", () => {
    expect(typeof DecompressionStream).not.toBe("undefined");
    expect(typeof ReadableStream.prototype[Symbol.asyncIterator]).toBe("function");
    expect(typeof Blob.prototype.bytes).toBe("function");
    expect(canGunzip()).toBe(true);
  });

  it("is false once ReadableStream async iteration is removed, as on Safari <= 18", () => {
    const original = ReadableStream.prototype[Symbol.asyncIterator];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (ReadableStream.prototype as any)[Symbol.asyncIterator];
    try {
      expect(canGunzip()).toBe(false);
    } finally {
      ReadableStream.prototype[Symbol.asyncIterator] = original;
    }
  });

  it("is false once Blob.bytes is removed, as on Safari <= 18", () => {
    const original = Blob.prototype.bytes;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (Blob.prototype as any).bytes;
    try {
      expect(canGunzip()).toBe(false);
    } finally {
      Blob.prototype.bytes = original;
    }
  });
});
