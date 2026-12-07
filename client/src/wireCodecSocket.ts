import { SPACETIMEDB_V3_PROTOCOL, WIRE_CODEC_PROTOCOL, WireDecoder } from "./wireCodec";

/**
 * The game socket, opened the way the SDK opens it, plus an offer to receive the proxy's
 * wire codec (`wireCodec.ts`). Passed to the SDK through `withWSFn`.
 *
 * The offer is one extra WebSocket subprotocol. Where nothing accepts it (SpacetimeDB itself
 * in local dev and in the Playwright suite, or the Express proxy with the codec switched
 * off) the server negotiates plain `v3.bsatn.spacetimedb` and this socket behaves exactly as
 * the SDK's own: same URL, same compression, same frames. Where the proxy accepts it, frames
 * arrive encoded and are rebuilt here into the exact bytes SpacetimeDB sent, so the SDK
 * cannot tell the difference. A frame that fails to rebuild closes the socket, and the
 * game's ordinary reconnect takes over.
 *
 * The SDK does not export its socket types, so the two interfaces below restate the parts
 * of them this file uses (`spacetimedb/src/sdk/ws.ts`).
 */

interface WebSocketArgs {
  url: URL;
  wsProtocol: string[];
  nameOrAddress: string;
  authToken?: string;
  compression: "gzip" | "brotli" | "none";
  lightMode: boolean;
  confirmedReads?: boolean;
}

interface WebSocketAdapter {
  readonly protocol: string;
  readonly readyState?: number;
  send(msg: Uint8Array<ArrayBuffer>): void;
  close(): void;
  set onclose(handler: (ev: CloseEvent) => void);
  set onopen(handler: () => void);
  set onmessage(handler: (msg: { data: Uint8Array }) => void);
  set onerror(handler: (msg: ErrorEvent) => void);
}

/** Mirrors `openWebSocket` in the SDK 2.8.3, with the codec offered first. Re-check on upgrade. */
export async function openWireCodecSocket(args: WebSocketArgs): Promise<WebSocketAdapter> {
  const { url, nameOrAddress, wsProtocol, authToken, compression, lightMode, confirmedReads } = args;
  let temporaryAuthToken: string | undefined;
  if (authToken) {
    const tokenUrl = new URL("v1/identity/websocket-token", url);
    tokenUrl.protocol = url.protocol === "wss:" ? "https:" : "http:";
    const response = await fetch(tokenUrl, { method: "POST", headers: { Authorization: `Bearer ${authToken}` } });
    if (!response.ok) throw new Error(`Failed to verify token: ${response.statusText}`);
    temporaryAuthToken = (await response.json()).token;
  }
  const databaseUrl = new URL(`v1/database/${nameOrAddress}/subscribe`, url);
  if (temporaryAuthToken) databaseUrl.searchParams.set("token", temporaryAuthToken);
  databaseUrl.searchParams.set("compression", { gzip: "Gzip", brotli: "Brotli", none: "None" }[compression] ?? "None");
  if (lightMode) databaseUrl.searchParams.set("light", "true");
  if (confirmedReads !== undefined) databaseUrl.searchParams.set("confirmed", confirmedReads.toString());

  // Only alongside v3: the codec carries v3 frames and nothing else.
  const protocols = wsProtocol.includes(SPACETIMEDB_V3_PROTOCOL) ? [WIRE_CODEC_PROTOCOL, ...wsProtocol] : wsProtocol;
  const ws = new WebSocket(databaseUrl.toString(), protocols);
  ws.binaryType = "arraybuffer";
  return new WireCodecAdapter(ws);
}

/** Inflate a SpacetimeDB-compressed payload, as the SDK's own adapter does. */
async function inflate(data: Uint8Array, format: CompressionFormat): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A payload as SpacetimeDB sent it, compression tag byte first, to plain bytes. */
function unwrap(payload: Uint8Array): Uint8Array | Promise<Uint8Array> {
  switch (payload[0]) {
    case 0: return payload.subarray(1);
    case 1: return inflate(payload.subarray(1), "brotli" as CompressionFormat);
    case 2: return inflate(payload.subarray(1), "gzip");
    default: throw new Error("Unexpected compression tag");
  }
}

export class WireCodecAdapter implements WebSocketAdapter {
  readonly #ws: WebSocket;
  #decoder: WireDecoder | null = null;
  // Frames are handed on strictly in arrival order, including past a gzip frame that has to
  // be inflated asynchronously.
  #chain: Promise<void> = Promise.resolve();
  // Frames are numbered on arrival. A frame that fails stops every frame from it onwards,
  // but the ones before it, which may still be inflating, are delivered before the close.
  #received = 0;
  #failAt = Infinity;
  readonly #report: (e: unknown) => void;

  /** `report` receives exceptions thrown by the SDK's message handler; tests replace it. */
  constructor(ws: WebSocket, report: (e: unknown) => void = (e) => { void Promise.reject(e); }) {
    this.#ws = ws;
    this.#report = report;
  }

  get protocol(): string {
    // The SDK reads this to pick its framing, and the codec carries v3.
    return this.#ws.protocol === WIRE_CODEC_PROTOCOL ? SPACETIMEDB_V3_PROTOCOL : this.#ws.protocol;
  }
  get readyState(): number { return this.#ws.readyState; }
  /** Whether the server accepted the codec, for diagnostics and tests. */
  get encoded(): boolean { return this.#ws.protocol === WIRE_CODEC_PROTOCOL; }

  set onclose(handler: (ev: CloseEvent) => void) { this.#ws.onclose = handler; }
  set onopen(handler: () => void) { this.#ws.onopen = handler; }
  set onerror(handler: (msg: ErrorEvent) => void) { this.#ws.onerror = handler as (ev: Event) => void; }
  set onmessage(handler: (msg: { data: Uint8Array }) => void) {
    this.#ws.onmessage = (ev: MessageEvent<ArrayBuffer | string>) => {
      const seq = this.#received++;
      if (seq >= this.#failAt) return;
      // The game protocol is binary only. A text frame carries nothing the SDK could use,
      // and read as bytes it would be empty, so skip it rather than fail the socket.
      if (typeof ev.data === "string") return;
      const frame = new Uint8Array(ev.data);
      let next: Uint8Array | Promise<Uint8Array>;
      try {
        if (this.encoded) {
          this.#decoder ??= new WireDecoder();
          const d = this.#decoder.decode(frame);
          next = d.encoded ? d.data : unwrap(d.payload);
        } else {
          next = unwrap(frame);
        }
      } catch (e) {
        this.#fail(seq, e);
        return;
      }
      // Observe decompression failures immediately, even if an earlier callback fails and
      // this queued frame is never delivered. A later rejected promise must not escape.
      const decoded = next instanceof Uint8Array ? next : next.catch((e) => {
        this.#fail(seq, e);
        return null;
      });
      this.#chain = this.#chain.then(async () => {
        if (seq >= this.#failAt) return;
        const data = await decoded;
        if (seq >= this.#failAt || !data) return;
        try {
          handler({ data });
        } catch (e) {
          // Exactly as the SDK's own adapter: an exception from the SDK or a row callback
          // surfaces as an unhandled rejection and the connection carries on. The decoder's
          // mirror is updated before the handler runs, so it stays in step either way.
          this.#report(e);
        }
      });
    };
  }

  #fail(seq: number, e: unknown) {
    // Never hand the SDK a frame that may be wrong, nor any after it. Frames before it are
    // still delivered, then the socket closes through the SDK's own disconnect and
    // reconnect, which starts a fresh socket and a fresh mirror.
    if (seq >= this.#failAt) return;
    const first = this.#failAt === Infinity;
    this.#failAt = seq;
    if (!first) return;
    console.error("[wire codec] frame could not be decoded or applied, closing socket:", e);
    this.#chain = this.#chain.then(() => this.#ws.close());
  }

  send(msg: Uint8Array<ArrayBuffer>): void { this.#ws.send(msg); }
  close(): void { this.#ws.close(); }
}
