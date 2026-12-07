import type { IncomingMessage } from "http";
import type { Duplex } from "stream";
import * as zlib from "zlib";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { DEFAULT_MAX_MIRROR_BYTES, SPACETIMEDB_V3_PROTOCOL, WIRE_CODEC_PROTOCOL, WireEncoder } from "./wireCodec.js";

/**
 * The game socket for a browser that offered the wire codec (`wireCodec.ts`), when the codec
 * is switched on. Without this, `server.ts` pipes the socket to SpacetimeDB byte for byte.
 *
 * Here the proxy ends the browser's WebSocket itself and opens its own to SpacetimeDB, with
 * SpacetimeDB's per-message compression off. What reaches the browser is then compressed
 * once, over the whole connection (permessage-deflate with context takeover), so small
 * messages and repeats across messages compress too. In `codec` mode each message is also
 * encoded against the rows the browser already holds.
 *
 * Modes, from the WIRE_CODEC environment variable:
 *   off      browsers are proxied exactly as before (the offer is removed from the request)
 *   deflate  connection-wide compression only; frames are SpacetimeDB's own
 *   codec    connection-wide compression of encoded frames
 *
 * Everything in front of the socket (address and identity caps, egress budgets) stays in
 * `server.ts` and is unchanged: the browser's TCP socket is the same object, and its
 * `bytesWritten` is what reaches the browser after compression.
 */

export type WireCodecMode = "off" | "deflate" | "codec";

export function parseWireCodecMode(raw: string | undefined): WireCodecMode {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "" || v === "off" || v === "0" || v === "false") return "off";
  if (v === "deflate" || v === "codec") return v;
  throw new Error(`WIRE_CODEC must be off, deflate or codec, not "${raw}"`);
}

/** The subprotocols a request offered, in order. */
export function offeredProtocols(req: IncomingMessage): string[] {
  const h = req.headers["sec-websocket-protocol"];
  return (Array.isArray(h) ? h.join(",") : h ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

export function offersWireCodec(req: IncomingMessage): boolean {
  return offeredProtocols(req).includes(WIRE_CODEC_PROTOCOL);
}

/** Take the codec out of a request's offer, for the plain proxy path. */
export function removeWireCodecOffer(req: IncomingMessage): void {
  const rest = offeredProtocols(req).filter((p) => p !== WIRE_CODEC_PROTOCOL);
  if (rest.length) req.headers["sec-websocket-protocol"] = rest.join(", ");
  else delete req.headers["sec-websocket-protocol"];
}

/** Whether the browser offered permessage-deflate (an edge proxy may have stripped it). */
export function offersDeflate(req: IncomingMessage): boolean {
  // Extension names are case-sensitive tokens. Ignore quoted parameter values, which
  // may themselves contain commas or the name of an extension we did not offer.
  const header = String(req.headers["sec-websocket-extensions"] ?? "").replace(/"(?:\\.|[^"\\])*"/g, '""');
  return header.split(",").some((offer) => offer.split(";", 1)[0].trim() === "permessage-deflate");
}

/**
 * The upstream URL: same path and query. SpacetimeDB's own compression is switched off only
 * when the connection to the browser will be compressed instead; otherwise the browser's own
 * choice stands, so a socket never ends up with no compression at all.
 */
export function upstreamUrl(base: string, reqUrl: string, deflate = true): string {
  const u = new URL(reqUrl, base);
  u.protocol = u.protocol === "https:" || u.protocol === "wss:" ? "wss:" : "ws:";
  if (deflate) u.searchParams.set("compression", "None");
  return u.toString();
}

// Request headers the upstream handshake sets itself, or that only concern the hop between
// the browser and this server. Everything else is passed on, as the byte pipe did, so
// SpacetimeDB still sees the edge's X-Forwarded-For, the User-Agent and the Origin.
const NOT_FORWARDED = new Set([
  "host", "connection", "upgrade", "keep-alive", "te", "trailer", "transfer-encoding",
  "content-length", "proxy-authorization", "proxy-connection", "http2-settings",
]);

/** The browser's request headers to send on with the upstream handshake. */
export function upstreamHeaders(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || NOT_FORWARDED.has(name) || name.startsWith("sec-websocket-")) continue;
    out[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return out;
}

/**
 * Every codec socket keeps a mirror of the rows its browser holds. The total across all
 * sockets is held to this, by sharing it out: each mirror is limited to its share (at most
 * `DEFAULT_MAX_MIRROR_BYTES`), and a socket that would get less than
 * `MIN_MIRROR_SHARE_BYTES` gets connection-wide compression without the codec. The deflate
 * state (about 256 KiB a socket) is on top of this and is the same in `deflate` mode.
 */
export const DEFAULT_MIRROR_BUDGET_BYTES = 512 * 1024 * 1024;
export const MIN_MIRROR_SHARE_BYTES = 1024 * 1024;

/** One socket's share of the mirror budget with `encoders` sockets encoding. */
export function mirrorShare(budget: number, encoders: number): number {
  return Math.min(DEFAULT_MAX_MIRROR_BYTES, Math.floor(budget / Math.max(1, encoders)));
}

// Bound queues in both directions, as the byte pipe did through TCP backpressure.
const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;

// The proxy answers SpacetimeDB's pings itself, so it has to check the browser on its own:
// a browser that vanished without closing would otherwise hold its socket for minutes.
const HEARTBEAT_MS = 30_000;

// What SpacetimeDB may send in one message. With its compression off the initial snapshot
// arrives uncompressed; the byte pipe had no limit, so this only guards against runaway.
const UPSTREAM_MAX_PAYLOAD = 1024 * 1024 * 1024;

// `zlib.crc32` exists from node 20.15 and 22.2; older versions use the codec's own.
const zlibCrc32 = (zlib as { crc32?: (data: Uint8Array) => number }).crc32;

/**
 * Whether a browser that has not answered the last ping should be dropped. A slow link can
 * hold a pong behind megabytes of queued frames, so a socket still taking bytes off the
 * queue is alive, and so is one whose pong cannot be read because the proxy paused reading.
 */
export function browserIsGone(s: {
  /** A pong or a message arrived since the last ping. */
  heard: boolean;
  /** The proxy stopped reading from the browser (the upstream is backed up). */
  paused: boolean;
  /** Bytes queued for the browser and not yet handed to the kernel. */
  queued: number;
  /** Whether bytes left that queue for the kernel since the last ping. */
  flushed: boolean;
}): boolean {
  if (s.heard || s.paused) return false;
  return !(s.queued > 0 && s.flushed);
}

export interface WireProxyOptions {
  mode: Exclude<WireCodecMode, "off">;
  /** SpacetimeDB's address, http(s) or ws(s). */
  upstreamBase: string;
  /** Told about every upstream socket that opens, so the caller can count them. */
  onUpstream?: (upstream: Duplex) => void;
  /** deflate level for the browser side; 6 is zlib's default. */
  deflateLevel?: number;
  /** How often to ping the browser; one missed pong closes it. Tests shorten it. */
  heartbeatMs?: number;
  /** Total bytes all codec mirrors may hold together; see `DEFAULT_MIRROR_BUDGET_BYTES`. */
  mirrorBudgetBytes?: number;
}

export interface WireProxy {
  handle(req: IncomingMessage, socket: Duplex, head: Buffer): void;
  close(): void;
  /** Sockets currently encoding, for logs and tests. */
  readonly encoders: number;
  /** Total retained row-mirror bytes, for logs and tests. */
  readonly mirrorBytes: number;
}

export function createWireProxy(opts: WireProxyOptions): WireProxy {
  const chosen = new WeakMap<IncomingMessage, string>();
  const budget = opts.mirrorBudgetBytes ?? DEFAULT_MIRROR_BUDGET_BYTES;
  const encoders = new Set<WireEncoder>();
  const share = () => mirrorShare(budget, encoders.size);
  const wss = new WebSocketServer({
    noServer: true,
    // Each browser gets the protocol its upstream negotiated (or the codec on top of v3).
    handleProtocols: (_offered, req) => chosen.get(req) ?? false,
    perMessageDeflate: {
      zlibDeflateOptions: { level: opts.deflateLevel ?? 6, memLevel: 8 },
      serverMaxWindowBits: 15,
      // Context takeover on the way out is the point: it is what lets message N reuse what
      // message N-1 said. The browser's own messages are small reducer calls, so it need not
      // keep a window for them and the proxy need not keep one to read them.
      serverNoContextTakeover: false,
      clientNoContextTakeover: true,
      threshold: 0,
    },
    // Reducer calls are small; this only bounds what a hostile client can make us buffer.
    maxPayload: 16 * 1024 * 1024,
  });

  function refuse(socket: Duplex, status: number, text: string) {
    if (socket.destroyed) return;
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  }

  function handle(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const protocols = offeredProtocols(req);
    // Validate before constructing the upstream: ws throws synchronously for a bad offer.
    // Include our own protocol in this check, even though it is removed upstream.
    if (new Set(protocols).size !== protocols.length ||
        protocols.some((p) => !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(p))) {
      refuse(socket, 400, "Bad Request");
      return;
    }
    const offered = protocols.filter((p) => p !== WIRE_CODEC_PROTOCOL);
    // Without deflate to the browser, keep SpacetimeDB's compression and skip the codec: it
    // works only on uncompressed payloads, and encoded frames are meant to be deflated.
    const deflate = offersDeflate(req);
    let upstream: WebSocket;
    try {
      upstream = new WebSocket(upstreamUrl(opts.upstreamBase, req.url ?? "/", deflate), offered, {
        perMessageDeflate: false,
        headers: upstreamHeaders(req),
        handshakeTimeout: 30_000,
        maxPayload: UPSTREAM_MAX_PAYLOAD,
      });
    } catch {
      refuse(socket, 502, "Bad Gateway");
      return;
    }
    let browser: WebSocket | null = null;

    // A browser that leaves during the upstream handshake must not leave the upstream open.
    const abort = () => upstream.terminate();
    socket.once("close", abort);

    upstream.once("unexpected-response", (_r, res) => {
      // SpacetimeDB refused (a bad token, an unknown database): pass its status on, so the
      // SDK sees the same failed connect it would have seen through the plain proxy.
      socket.off("close", abort);
      refuse(socket, res.statusCode ?? 502, res.statusMessage || "Bad Gateway");
      res.resume();
      upstream.terminate();
    });
    upstream.once("error", () => {
      socket.off("close", abort);
      if (!browser) refuse(socket, 502, "Bad Gateway");
      else browser.terminate();
    });

    upstream.once("upgrade", (res) => {
      const s = res.socket as Duplex & { setKeepAlive?: (on: boolean, ms: number) => void };
      s.setKeepAlive?.(true, 30_000);
      opts.onUpstream?.(s);
    });

    upstream.once("open", () => {
      if (socket.destroyed) { upstream.terminate(); return; }
      const encode = deflate && opts.mode === "codec" && upstream.protocol === SPACETIMEDB_V3_PROTOCOL &&
        mirrorShare(budget, encoders.size + 1) >= MIN_MIRROR_SHARE_BYTES;
      chosen.set(req, encode ? WIRE_CODEC_PROTOCOL : upstream.protocol);
      wss.handleUpgrade(req, socket, head, (ws) => {
        browser = ws;
        let encoder: WireEncoder | null = null;
        if (encode) {
          encoder = new WireEncoder({ ...(zlibCrc32 ? { crc32: zlibCrc32 } : {}), maxMirrorBytes: share });
          encoders.add(encoder);
          // Admission reduces every existing socket's share, including idle sockets.
          for (const existing of encoders) existing.enforceMirrorLimit();
          const admitted = encoder;
          ws.once("close", () => { encoders.delete(admitted); });
        }
        bridge(ws, upstream, encoder, socket, opts.heartbeatMs ?? HEARTBEAT_MS);
        // handleUpgrade can reject without calling us. Keep abort installed until the
        // bridge has taken over cleanup, including while a rejected handshake closes.
        socket.off("close", abort);
      });
    });
  }

  return {
    handle, close: () => wss.close(),
    get encoders() { return encoders.size; },
    get mirrorBytes() { return [...encoders].reduce((total, encoder) => total + encoder.mirrorBytes, 0); },
  };
}

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** Stop reading from the source while its destination's outgoing queue is backed up. */
function limitQueue(source: WebSocket, destination: WebSocket): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Polled rather than tied to the socket's `drain`: with compression on, the backlog can sit
  // in the deflate queue instead of the socket, and then `drain` never fires.
  const maybeResume = () => {
    timer = undefined;
    if (source.readyState !== WebSocket.OPEN || destination.readyState !== WebSocket.OPEN) return;
    if (destination.bufferedAmount <= LOW_WATER) source.resume();
    else timer = setTimeout(maybeResume, 50);
  };
  const stop = () => { clearTimeout(timer); timer = undefined; };
  source.once("close", stop);
  destination.once("close", stop);
  return () => {
    if (!timer && destination.bufferedAmount > HIGH_WATER) {
      source.pause();
      timer = setTimeout(maybeResume, 50);
    }
  };
}

/** Join the two sockets, with backpressure and closes in both directions. */
function bridge(browser: WebSocket, upstream: WebSocket, encoder: WireEncoder | null, raw: Duplex, heartbeatMs: number) {
  const limitBrowser = limitQueue(upstream, browser);
  const limitUpstream = limitQueue(browser, upstream);

  // Set when this side gives up on the socket, so the upstream's close does not cut off the
  // close frame on its way to the browser.
  let closing = false;
  upstream.on("message", (data, isBinary) => {
    if (browser.readyState !== WebSocket.OPEN) return;
    if (!isBinary) {
      // The codec carries binary frames only, and a browser that took it reads every frame
      // as bytes. SpacetimeDB does not send text on v3; drop it rather than break the socket.
      if (encoder) return;
      browser.send(data, { binary: false });
      limitBrowser();
      return;
    }
    const payload = toBytes(data);
    let out: Uint8Array;
    try {
      out = encoder ? encoder.encode(payload) : payload;
    } catch (e) {
      // The encoder may be part-way through updating its mirror, so this socket cannot
      // continue; the browser reconnects with a fresh one. Never let it reach the process.
      console.error("[wire codec] encode failed, closing socket:", e);
      closing = true;
      browser.close(1011, "encode failed");
      upstream.terminate();
      return;
    }
    browser.send(out, { binary: true });
    limitBrowser();
  });
  let heard = true;
  browser.on("message", (data, isBinary) => {
    heard = true;
    if (upstream.readyState === WebSocket.OPEN) {
      upstream.send(data, { binary: isBinary });
      limitUpstream();
    }
  });

  browser.on("pong", () => { heard = true; });
  // Bytes handed to the kernel so far: written, minus what still waits in the socket.
  const tcp = raw as Duplex & { bytesWritten?: number };
  const sent = () => (tcp.bytesWritten ?? 0) - raw.writableLength;
  let sentAtPing = sent();
  const heartbeat = setInterval(() => {
    const now = sent();
    if (browserIsGone({ heard, paused: browser.isPaused, queued: browser.bufferedAmount, flushed: now > sentAtPing })) {
      browser.terminate();
      return;
    }
    heard = false;
    sentAtPing = now;
    browser.ping();
  }, heartbeatMs);
  heartbeat.unref();

  // Close codes 1005/1006 cannot be sent; pass the rest through so either side sees why.
  const sendable = (code: number) => (code >= 1000 && code <= 4999 && code !== 1004 && code !== 1005 && code !== 1006 ? code : 1000);
  browser.on("close", (code, reason) => {
    clearInterval(heartbeat);
    if (upstream.readyState === WebSocket.OPEN) upstream.close(sendable(code), reason);
    else upstream.terminate();
  });
  upstream.on("close", (code, reason) => {
    // ws ends the browser's closing handshake itself, or terminates it after a timeout.
    if (closing) return;
    if (browser.readyState === WebSocket.OPEN) browser.close(sendable(code), reason);
    else browser.terminate();
  });
  browser.on("error", () => upstream.terminate());
  upstream.on("error", () => { if (!closing) browser.terminate(); });
  // A browser socket destroyed underneath ws (how `closeForEgress` sheds one) must take the
  // upstream with it, the same as `tieSocketLifetimes` does for the byte pipe.
  raw.once("close", () => upstream.terminate());
}
