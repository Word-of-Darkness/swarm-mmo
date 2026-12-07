import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { spawn, type ChildProcess } from "child_process";
import { createServer, connect, type AddressInfo } from "net";
import type { Duplex } from "stream";
import { createServer as createHttpServer, type IncomingMessage } from "http";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { gzipSync } from "zlib";
import { WebSocket as WsClient, WebSocketServer } from "ws";
import { openWireCodecSocket, type WireCodecAdapter } from "../../src/wireCodecSocket";
import { WIRE_CODEC_PROTOCOL, WireDecoder, WireEncoder } from "../../src/wireCodec";
import { browserIsGone, createWireProxy, mirrorShare, upstreamHeaders, type WireProxy } from "../../src/wireProxy";
import { payload, planetRow, swarmRow, transactionUpdate } from "../../src/wireCodecTestData";

/**
 * The wire codec through the real Express process, in each of its three modes, against a
 * stand-in for SpacetimeDB. The browser side is the game's own socket (`wireCodecSocket.ts`),
 * so this covers the whole path a player's frames take: SpacetimeDB, proxy, browser, SDK.
 *
 * The Playwright suite cannot cover this: its browsers connect to SpacetimeDB directly and
 * never pass through the proxy.
 */

const CLIENT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TSX = resolve(CLIENT_DIR, "node_modules/tsx/dist/cli.mjs");
const V3 = "v3.bsatn.spacetimedb";
const V2 = "v2.bsatn.spacetimedb";

async function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const probe = createServer();
    probe.once("error", rej);
    probe.listen(0, "127.0.0.1", () => {
      const a = probe.address();
      const port = typeof a === "object" && a ? a.port : 0;
      probe.close(() => res(port));
    });
  });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, what: string, ms = 5000) {
  const stop = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > stop) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

// What the stand-in sends every test connection: a launch, an update of rows the browser
// already holds, a gzip payload (SpacetimeDB's own compression, carried verbatim), and an
// arrival. Sent in this order, so the browser must hand them on in this order too.
const swarms = Array.from({ length: 40 }, (_, i) => swarmRow(500 + i, 3, 77, 250, 9_000_000));
const SCRIPT: Uint8Array[] = [
  payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(1, 3, 9000), planetRow(77, 4, 100)] }] }])),
  payload(transactionUpdate([
    { id: 2, tables: [{ table: "swarm", inserts: swarms }] },
    { id: 3, tables: [{ table: "swarm", inserts: swarms }, { table: "planet", inserts: [planetRow(1, 3, 1000)], deletes: [planetRow(1, 3, 9000)] }] },
  ])),
  new Uint8Array([2, ...gzipSync(Buffer.from(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(9, null, 1)] }] }])))]),
  payload(transactionUpdate([{ id: 2, tables: [{ table: "swarm", deletes: swarms }, { table: "planet", inserts: [planetRow(77, 3, 5)], deletes: [planetRow(77, 4, 100)] }] }])),
];
/** What the SDK must receive for each: the payload's messages, uncompressed, no tag byte. */
const EXPECTED = SCRIPT.map((p) => (p[0] === 2 ? transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(9, null, 1)] }] }]) : p.subarray(1)));

type Seen = { url: string; offered: string; protocol: string; headers: IncomingMessage["headers"]; received: Uint8Array[]; closed: boolean };

/** A stand-in for SpacetimeDB: negotiates like it (v3 preferred, unknown protocols ignored). */
function startUpstream(port: number) {
  const seen: Seen[] = [];
  const http = createHttpServer((req, res) => {
    // The service account's SQL and token calls: answer emptily so the process boots quietly.
    if (req.method === "POST" && req.url?.endsWith("/sql")) {
      res.writeHead(200, { "Content-Type": "application/json" }).end("[]");
      return;
    }
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    handleProtocols: (offered) => (offered.has(V3) ? V3 : offered.has(V2) ? V2 : false),
  });
  http.on("upgrade", (req: IncomingMessage, socket, head) => {
    if (req.url?.includes("/refused/")) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (!req.url?.includes("/codectest/")) return; // the service account's own socket
      const s: Seen = { url: req.url, offered: String(req.headers["sec-websocket-protocol"] ?? ""), protocol: ws.protocol, headers: req.headers, received: [], closed: false };
      seen.push(s);
      ws.on("message", (d) => s.received.push(new Uint8Array(d as Buffer)));
      ws.on("close", () => { s.closed = true; });
      // A text frame first, when asked: SpacetimeDB does not send one on v3, but the proxy
      // must not let one break a codec socket.
      if (req.url.includes("sendtext=1")) ws.send("not a game frame", { binary: false });
      for (const p of SCRIPT) ws.send(p, { binary: true });
      (s as Seen & { ws?: unknown }).ws = ws;
    });
  });
  http.listen(port, "127.0.0.1");
  return {
    seen,
    close: async () => {
      for (const c of wss.clients) c.terminate();
      http.closeAllConnections();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}

async function startServer(port: number, env: Record<string, string>): Promise<{ child: ChildProcess; log: () => string }> {
  const child = spawn(process.execPath, [TSX, "server.ts"], {
    cwd: CLIENT_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(port),
      UNSUBSCRIBE_SECRET: "test-unsubscribe-secret",
      SPACETIMEDB_TOKEN: "test-service-token",
      // Empty rather than absent, so dotenv does not fill them from the repo's .env; see
      // egress-proxy.test.ts.
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
      TURNSTILE_SECRET_KEY: "",
      TURNSTILE_SITE_KEY: "",
      TURNSTILE_HOSTNAMES: "",
      ...env,
    },
  });
  const out: string[] = [];
  child.stdout?.on("data", (d) => out.push(String(d)));
  child.stderr?.on("data", (d) => out.push(String(d)));
  const log = () => out.join("");
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${log()}`);
    const up = await new Promise<boolean>((done) => {
      const p = connect(port, "127.0.0.1");
      p.once("connect", () => { p.destroy(); done(true); });
      p.once("error", () => { p.destroy(); done(false); });
    });
    if (up) return { child, log };
    if (Date.now() > deadline) throw new Error(`server did not listen:\n${log()}`);
    await sleep(100);
  }
}

/** The game's own socket, as the SDK would open it through `withWSFn`. */
async function gameSocket(port: number) {
  const adapter = (await openWireCodecSocket({
    url: new URL(`ws://127.0.0.1:${port}`),
    wsProtocol: [V3, V2],
    nameOrAddress: "codectest",
    compression: "gzip",
    lightMode: true,
  })) as WireCodecAdapter;
  const received: Uint8Array[] = [];
  let closed = false;
  adapter.onmessage = ({ data }) => received.push(data);
  adapter.onclose = () => { closed = true; };
  adapter.onerror = () => {};
  await new Promise<void>((res, rej) => { adapter.onopen = () => res(); adapter.onclose = () => { closed = true; rej(new Error("closed before open")); }; });
  adapter.onclose = () => { closed = true; };
  return { adapter, received, isClosed: () => closed };
}

const servers = new Map<string, { child: ChildProcess; log: () => string; port: number }>();
let upstream: ReturnType<typeof startUpstream>;
let upstreamPort: number;

beforeAll(async () => {
  upstreamPort = await freePort();
  upstream = startUpstream(upstreamPort);
  await Promise.all((["off", "deflate", "codec"] as const).map(async (mode) => {
    const port = await freePort();
    const s = await startServer(port, {
      WIRE_CODEC: mode,
      SPACETIMEDB_INTERNAL_URL: `http://127.0.0.1:${upstreamPort}`,
      VITE_SPACETIMEDB_URL: `ws://127.0.0.1:${upstreamPort}`,
    });
    servers.set(mode, { ...s, port });
  }));
}, 60_000);

afterAll(async () => {
  for (const s of servers.values()) s.child.kill("SIGKILL");
  await upstream?.close();
});

const latest = () => upstream.seen[upstream.seen.length - 1];
const bytesOf = (xs: Uint8Array[]) => xs.map((x) => Buffer.from(x).toString("hex"));

/** Use raw TCP so invalid offers reach the server instead of being rejected by the client. */
async function rawUpgrade(port: number, overrides: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1");
    let response = "";
    const timer = setTimeout(() => socket.destroy(new Error("upgrade did not close")), 5000);
    socket.on("data", (d) => { response += d.toString(); });
    socket.on("error", reject);
    socket.on("close", () => { clearTimeout(timer); resolve(response.split("\r\n")[0]); });
    socket.on("connect", () => {
      const headers = {
        Host: "localhost", Connection: "Upgrade", Upgrade: "websocket",
        "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Protocol": `${WIRE_CODEC_PROTOCOL}, ${V3}`,
        ...overrides,
      };
      socket.write(["GET /v1/database/codectest/subscribe HTTP/1.1",
        ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), "", ""].join("\r\n"));
    });
  });
}

describe("wire codec through the proxy", () => {
  it.each([
    `${WIRE_CODEC_PROTOCOL}, ${V3}, ${V3}`,
    `${WIRE_CODEC_PROTOCOL}, ${WIRE_CODEC_PROTOCOL}, ${V3}`,
    `${WIRE_CODEC_PROTOCOL}, invalid protocol`,
  ])("rejects malformed protocols without opening upstream or crashing: %s", async (protocols) => {
    const server = servers.get("codec")!;
    const n = upstream.seen.length;
    expect(await rawUpgrade(server.port, { "Sec-WebSocket-Protocol": protocols })).toContain("400");
    expect(upstream.seen.length).toBe(n);
    expect(server.child.exitCode).toBeNull();
  });

  it.each([
    { "Sec-WebSocket-Key": "invalid-key" },
    { "Sec-WebSocket-Version": "99" },
    { "Sec-WebSocket-Extensions": "permessage-deflate; server_max_window_bits=7" },
  ])("closes upstream when the browser handshake is rejected: %j", async (headers) => {
    const n = upstream.seen.length;
    expect(await rawUpgrade(servers.get("codec")!.port, headers)).toContain("400");
    await until(() => upstream.seen.length === n + 1 && upstream.seen[n].closed, "rejected handshake upstream close");
  });

  it("codec: the SDK receives exactly what SpacetimeDB sent, in order", async () => {
    const n = upstream.seen.length;
    const g = await gameSocket(servers.get("codec")!.port);
    await until(() => g.received.length === SCRIPT.length, "all frames");
    expect(g.adapter.encoded).toBe(true);
    expect(g.adapter.protocol).toBe(V3);
    expect(bytesOf(g.received)).toEqual(bytesOf(EXPECTED));
    // Upstream: SpacetimeDB's own compression off, and never offered the codec.
    expect(upstream.seen.length).toBe(n + 1);
    expect(new URL(latest().url, "http://x").searchParams.get("compression")).toBe("None");
    expect(latest().offered).not.toContain(WIRE_CODEC_PROTOCOL);
    expect(latest().protocol).toBe(V3);
    // A reducer call goes up unchanged.
    const call = new Uint8Array([3, 1, 4, 1, 5, 9, 2, 6]);
    g.adapter.send(call);
    await until(() => latest().received.length === 1, "the call upstream");
    expect(Buffer.from(latest().received[0])).toEqual(Buffer.from(call));
    // Closing the browser closes the upstream.
    g.adapter.close();
    await until(() => latest().closed, "upstream close");
  });

  it("codec: negotiates connection-wide compression with the browser", async () => {
    const ws = new WsClient(`ws://127.0.0.1:${servers.get("codec")!.port}/v1/database/codectest/subscribe?compression=Gzip`, [WIRE_CODEC_PROTOCOL, V3]);
    const frames: Uint8Array[] = [];
    ws.on("message", (d) => frames.push(new Uint8Array(d as Buffer)));
    await new Promise((r) => ws.once("open", r));
    expect(ws.protocol).toBe(WIRE_CODEC_PROTOCOL);
    expect(ws.extensions).toContain("permessage-deflate");
    await until(() => frames.length === SCRIPT.length, "all frames");
    const dec = new WireDecoder();
    const out = frames.map((f) => { const d = dec.decode(f); return d.encoded ? d.data : d.payload; });
    expect(bytesOf(out)).toEqual(bytesOf(SCRIPT.map((p, i) => (p[0] === 2 ? p : EXPECTED[i]))));
    // Closing from the upstream side closes the browser.
    const up = latest() as Seen & { ws: WsClient };
    const closed = new Promise((r) => ws.once("close", r));
    up.ws.close(1000);
    await closed;
  });

  it("codec: a browser socket destroyed underneath takes the upstream with it", async () => {
    const ws = new WsClient(`ws://127.0.0.1:${servers.get("codec")!.port}/v1/database/codectest/subscribe`, [WIRE_CODEC_PROTOCOL, V3]);
    await new Promise((r) => ws.once("open", r));
    await until(() => !!latest() && !latest().closed, "upstream open");
    ws.terminate();
    await until(() => latest().closed, "upstream close");
  });

  it("codec: a refusal from SpacetimeDB reaches the browser as the same status", async () => {
    const ws = new WsClient(`ws://127.0.0.1:${servers.get("codec")!.port}/v1/database/refused/subscribe`, [WIRE_CODEC_PROTOCOL, V3]);
    const status = await new Promise<number>((r) => {
      ws.once("unexpected-response", (_req, res) => r(res.statusCode ?? 0));
      ws.once("error", () => r(-1));
    });
    expect(status).toBe(401);
  });

  it("codec: a browser that does not offer it keeps the byte pipe", async () => {
    const ws = new WsClient(`ws://127.0.0.1:${servers.get("codec")!.port}/v1/database/codectest/subscribe?compression=Gzip`, [V3]);
    const frames: Uint8Array[] = [];
    ws.on("message", (d) => frames.push(new Uint8Array(d as Buffer)));
    await new Promise((r) => ws.once("open", r));
    await until(() => frames.length === SCRIPT.length, "all frames");
    expect(new URL(latest().url, "http://x").searchParams.get("compression")).toBe("Gzip");
    expect(bytesOf(frames)).toEqual(bytesOf(SCRIPT));
    ws.close();
  });

  it("deflate: frames are SpacetimeDB's own, compressed over the connection", async () => {
    const g = await gameSocket(servers.get("deflate")!.port);
    await until(() => g.received.length === SCRIPT.length, "all frames");
    expect(g.adapter.encoded).toBe(false);
    expect(g.adapter.protocol).toBe(V3);
    expect(bytesOf(g.received)).toEqual(bytesOf(EXPECTED));
    expect(new URL(latest().url, "http://x").searchParams.get("compression")).toBe("None");
    g.adapter.close();
  });

  it("off: the proxy is the byte pipe it was, minus the offer", async () => {
    const g = await gameSocket(servers.get("off")!.port);
    await until(() => g.received.length === SCRIPT.length, "all frames");
    expect(g.adapter.encoded).toBe(false);
    expect(bytesOf(g.received)).toEqual(bytesOf(EXPECTED));
    expect(new URL(latest().url, "http://x").searchParams.get("compression")).toBe("Gzip");
    expect(latest().offered).not.toContain(WIRE_CODEC_PROTOCOL);
    g.adapter.close();
  });

  it.each([undefined, "x-permessage-deflate", "PerMessage-Deflate", 'other; value="permessage-deflate"'])(
    "codec: keeps upstream compression without a deflate offer (%s)", async (extension) => {
    const ws = new WsClient(`ws://127.0.0.1:${servers.get("codec")!.port}/v1/database/codectest/subscribe?compression=Gzip`, [WIRE_CODEC_PROTOCOL, V3], {
      perMessageDeflate: false,
      headers: extension ? { "Sec-WebSocket-Extensions": extension } : {},
    });
    const frames: Uint8Array[] = [];
    ws.on("message", (d) => frames.push(new Uint8Array(d as Buffer)));
    await new Promise<void>((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
    expect(ws.extensions).toBe("");
    expect(ws.protocol).toBe(V3);
    await until(() => frames.length === SCRIPT.length, "all frames");
    expect(new URL(latest().url, "http://x").searchParams.get("compression")).toBe("Gzip");
    expect(bytesOf(frames)).toEqual(bytesOf(SCRIPT));
    ws.close();
  });

  it("logs the mode it started in", () => {
    for (const [mode, s] of servers) expect(s.log()).toContain(`Wire codec: ${mode}`);
  });
});

it("bounds traffic queued toward a stalled upstream and resumes every message in order", async () => {
  const upstreamHttp = createHttpServer();
  const upstreamWs = new WebSocketServer({ server: upstreamHttp });
  let peer: WsClient | undefined;
  let upstreamSocket: Duplex | undefined;
  const received: number[] = [];
  upstreamWs.on("connection", (ws) => {
    peer = ws;
    ws.on("message", (data) => received.push((data as Buffer).readUInt32LE(0)));
    ws.pause();
  });
  await new Promise<void>((r) => upstreamHttp.listen(0, "127.0.0.1", r));
  const proxy = createWireProxy({
    mode: "codec",
    upstreamBase: `http://127.0.0.1:${(upstreamHttp.address() as AddressInfo).port}`,
    onUpstream: (s) => { upstreamSocket = s; },
  });
  const proxyHttp = createHttpServer();
  proxyHttp.on("upgrade", (req, socket, head) => proxy.handle(req, socket, head));
  await new Promise<void>((r) => proxyHttp.listen(0, "127.0.0.1", r));
  const browser = new WsClient(`ws://127.0.0.1:${(proxyHttp.address() as AddressInfo).port}/subscribe?compression=Gzip`,
    [WIRE_CODEC_PROTOCOL, V3], { perMessageDeflate: false });
  try {
    await new Promise<void>((resolve, reject) => { browser.once("open", resolve); browser.once("error", reject); });
    for (let i = 0; i < 1024; i++) {
      const message = Buffer.alloc(32 * 1024);
      message.writeUInt32LE(i);
      browser.send(message);
    }
    await until(() => (upstreamSocket?.writableLength ?? 0) > 4 * 1024 * 1024, "upstream backpressure");
    await sleep(100);
    // One receive chunk can already be in flight when pause() is called.
    expect(upstreamSocket!.writableLength).toBeLessThan(5 * 1024 * 1024);
    expect(browser.readyState).toBe(WsClient.OPEN);
    peer!.resume();
    await until(() => received.length === 1024, "queued messages to drain");
    expect(received).toEqual(Array.from({ length: 1024 }, (_, i) => i));
    await until(() => upstreamSocket!.writableLength === 0, "upstream queue to clear");
  } finally {
    browser.terminate();
    peer?.terminate();
    upstreamSocket?.destroy();
    proxy.close();
    upstreamWs.close();
    await Promise.all([upstreamHttp, proxyHttp].map((server) => new Promise<void>((r) => server.close(() => r()))));
  }
});

describe("codec memory budget", () => {
  it("shares the budget out, at most 16 MiB a socket", () => {
    expect(mirrorShare(512 * 2 ** 20, 1)).toBe(16 * 2 ** 20);
    expect(mirrorShare(512 * 2 ** 20, 64)).toBe(8 * 2 ** 20);
    expect(mirrorShare(512 * 2 ** 20, 0)).toBe(16 * 2 ** 20);
  });

  it("reclaims idle mirrors on admission and gives sockets past the budget deflate only", async () => {
    const proxy = createWireProxy({ mode: "codec", upstreamBase: `http://127.0.0.1:${upstreamPort}`, mirrorBudgetBytes: 2.5 * 2 ** 20 });
    const server = createHttpServer((_req, res) => res.writeHead(404).end());
    server.on("upgrade", (req, socket, head) => proxy.handle(req, socket, head));
    const port = await freePort();
    await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
    try {
      const open = async () => {
        const ws = new WsClient(`ws://127.0.0.1:${port}/v1/database/codectest/subscribe`, [WIRE_CODEC_PROTOCOL, V3]);
        await new Promise((r) => ws.once("open", r));
        return ws;
      };
      const first = await open();
      const firstUpstream = (latest() as Seen & { ws: WsClient }).ws;
      const large = payload(transactionUpdate([{ id: 10, tables: [{
        table: "swarm", inserts: Array.from({ length: 7000 }, (_, i) => swarmRow(10_000 + i, 1, 2, 3, 4)),
      }] }]));
      firstUpstream.send(large);
      await until(() => proxy.mirrorBytes > 1.25 * 2 ** 20, "first mirror filled");
      expect(proxy.mirrorBytes).toBeLessThanOrEqual(2.5 * 2 ** 20);
      const second = await open();
      // The first upstream sends nothing else: its old allocation must be reclaimed
      // during admission, rather than waiting for its next message.
      expect(proxy.mirrorBytes).toBeLessThan(1.25 * 2 ** 20);
      const sockets = [first, second, await open()];
      expect(sockets.map((s) => s.protocol)).toEqual([WIRE_CODEC_PROTOCOL, WIRE_CODEC_PROTOCOL, V3]);
      expect(proxy.encoders).toBe(2);
      sockets[0].close();
      await until(() => proxy.encoders === 1, "encoder released");
      const again = await open();
      expect(again.protocol).toBe(WIRE_CODEC_PROTOCOL);
      for (const s of [...sockets, again]) s.terminate();
    } finally {
      proxy.close();
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

describe("upstream headers", () => {
  it("passes end-to-end headers and leaves the handshake's own to the upstream socket", () => {
    const h = upstreamHeaders({ headers: {
      host: "game.example", connection: "Upgrade", upgrade: "websocket",
      "sec-websocket-key": "k", "sec-websocket-protocol": "p", "sec-websocket-extensions": "e",
      "x-forwarded-for": "203.0.113.7", "user-agent": "ua", origin: "https://game.example", cookie: "a=1",
    } } as unknown as IncomingMessage);
    expect(h).toEqual({ "x-forwarded-for": "203.0.113.7", "user-agent": "ua", origin: "https://game.example", cookie: "a=1" });
  });
});

describe("browser heartbeat", () => {
  const idle = { heard: false, paused: false, queued: 0, flushed: false };
  it("drops a browser that sent nothing back and has nothing queued", () => {
    expect(browserIsGone(idle)).toBe(true);
  });
  it("drops a browser whose queue stopped draining", () => {
    expect(browserIsGone({ ...idle, queued: 4 << 20 })).toBe(true);
  });
  it("keeps a slow browser whose queue is still draining, pong or not", () => {
    expect(browserIsGone({ ...idle, queued: 4 << 20, flushed: true })).toBe(false);
  });
  it("keeps a browser that answered or sent anything, or that the proxy stopped reading", () => {
    expect(browserIsGone({ ...idle, heard: true })).toBe(false);
    expect(browserIsGone({ ...idle, paused: true })).toBe(false);
  });
});

describe("wire proxy in process", () => {
  let proxy: WireProxy;
  let port: number;
  let server: ReturnType<typeof createHttpServer>;

  beforeAll(async () => {
    proxy = createWireProxy({ mode: "codec", upstreamBase: `http://127.0.0.1:${upstreamPort}`, heartbeatMs: 100 });
    server = createHttpServer((_req, res) => res.writeHead(404).end());
    server.on("upgrade", (req, socket, head) => proxy.handle(req, socket, head));
    port = await freePort();
    await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  });
  afterAll(async () => {
    proxy.close();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });

  const open = (opts: ConstructorParameters<typeof WsClient>[2] = {}, query = "") =>
    new WsClient(`ws://127.0.0.1:${port}/v1/database/codectest/subscribe${query}`, [WIRE_CODEC_PROTOCOL, V3], opts);

  it("passes the browser's headers on to SpacetimeDB", async () => {
    const ws = open({ headers: { "X-Forwarded-For": "203.0.113.7", "User-Agent": "test-agent", Origin: "https://example.test" } });
    await new Promise((r) => ws.once("open", r));
    await until(() => !!latest() && latest().headers["user-agent"] === "test-agent", "upstream headers");
    const h = latest().headers;
    expect(h["x-forwarded-for"]).toBe("203.0.113.7");
    expect(h.origin).toBe("https://example.test");
    expect(h.host).toBe(`127.0.0.1:${upstreamPort}`);
    ws.terminate();
  });

  it("drops a text frame on a codec socket and keeps the socket", async () => {
    const ws = open({}, "?sendtext=1");
    const frames: { text: boolean; data: Buffer }[] = [];
    ws.on("message", (d, isBinary) => frames.push({ text: !isBinary, data: d as Buffer }));
    await until(() => frames.length === SCRIPT.length, "frames");
    expect(frames.every((f) => !f.text)).toBe(true);
    const dec = new WireDecoder();
    for (const f of frames) dec.decode(new Uint8Array(f.data));
    expect(ws.readyState).toBe(WsClient.OPEN);
    ws.terminate();
  });

  it("closes a browser that stops answering pings, and its upstream", async () => {
    const ws = open({ autoPong: false });
    await new Promise((r) => ws.once("open", r));
    await until(() => !!latest() && !latest().closed, "upstream open");
    const up = latest();
    await until(() => ws.readyState === WsClient.CLOSED, "browser closed", 3000);
    await until(() => up.closed, "upstream closed");
  });

  it("keeps a browser that sends messages even if its pongs are late", async () => {
    const ws = open({ autoPong: false });
    await new Promise((r) => ws.once("open", r));
    const chatter = setInterval(() => ws.send(new Uint8Array([0])), 30);
    try {
      await new Promise((r) => setTimeout(r, 500));
      expect(ws.readyState).toBe(WsClient.OPEN);
    } finally {
      clearInterval(chatter);
      ws.terminate();
    }
  });

  it("closes only the socket whose frame fails to encode", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const spy = vi.spyOn(WireEncoder.prototype, "encode").mockImplementation(() => { throw new Error("boom"); });
    try {
      const ws = open();
      const code = await new Promise<number>((r) => ws.once("close", (c) => r(c)));
      expect(code).toBe(1011);
      await until(() => latest().closed, "upstream closed");
    } finally {
      spy.mockRestore();
      vi.restoreAllMocks();
    }
  });
});
