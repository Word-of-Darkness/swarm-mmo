import { test, expect } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import { WebSocketServer } from "ws";
import { createWireProxy, type WireProxy } from "../../src/wireProxy";
import { payload, planetRow, transactionUpdate } from "../../src/wireCodecTestData";

const messages = [1, 2, 3].map((n) => transactionUpdate([{ id: 1, tables: [{
  table: "planet", inserts: [planetRow(n, 1, n * 100)],
}] }]));
const packets = messages.map((m, i) => i === 1 ? new Uint8Array([2, ...gzipSync(m)]) : payload(m));
const expected = messages.map((m) => [...m]);
const servers: Server[] = [];
const proxies: WireProxy[] = [];
const origins = new Map<string, string>();
const connections: { received: number[][]; closed: boolean }[] = [];
let upstream: WebSocketServer;

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing listen address");
  return `http://127.0.0.1:${address.port}`;
}

test.beforeAll(async () => {
  const compiled = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, lib: { entry: "src/wireCodecSocket.ts", formats: ["es"] } },
  });
  const outputs = Array.isArray(compiled) ? compiled : [compiled];
  const script = outputs.flatMap((out) => "output" in out ? out.output : []).find((out) => out.type === "chunk");
  if (!script || script.type !== "chunk") throw new Error("adapter build produced no script");
  const upstreamHttp = createServer();
  upstream = new WebSocketServer({ server: upstreamHttp });
  upstream.on("connection", (ws) => {
    const connection = { received: [] as number[][], closed: false };
    connections.push(connection);
    ws.on("message", (data) => connection.received.push([...data as Buffer]));
    ws.on("close", () => { connection.closed = true; });
    for (const packet of packets) ws.send(packet);
  });
  const upstreamBase = await listen(upstreamHttp);
  for (const mode of ["codec", "deflate"] as const) {
    const proxy = createWireProxy({ mode, upstreamBase });
    proxies.push(proxy);
    const server = createServer((req, res) => {
      res.setHeader("Content-Type", req.url === "/adapter.js" ? "text/javascript" : "text/html");
      res.end(req.url === "/adapter.js" ? script.code : "<!doctype html><title>Socket test</title>");
    });
    server.on("upgrade", (req, socket, head) => proxy.handle(req, socket, head));
    origins.set(mode, await listen(server));
  }
});

test.afterAll(async () => {
  for (const ws of upstream?.clients ?? []) ws.terminate();
  for (const proxy of proxies) proxy.close();
  upstream?.close();
  await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

for (const mode of ["codec", "deflate"]) {
  test(`${mode}: native browser socket preserves frames and forwards calls`, async ({ page }) => {
    await page.goto(origins.get(mode)!);
    const n = connections.length;
    const result = await page.evaluate(async () => {
      const path = "/adapter.js";
      const { openWireCodecSocket } = await import(path);
      const adapter = await openWireCodecSocket({
        url: new URL(location.origin.replace("http:", "ws:")), nameOrAddress: "test",
        wsProtocol: ["v3.bsatn.spacetimedb"], compression: "gzip", lightMode: true,
      });
      return new Promise<number[][]>((resolve, reject) => {
        const received: number[][] = [];
        adapter.onerror = reject;
        adapter.onmessage = ({ data }: { data: Uint8Array }) => {
          received.push([...data]);
          if (received.length === 3) { adapter.send(new Uint8Array([3, 5, 7])); adapter.close(); }
        };
        adapter.onclose = () => resolve(received);
      });
    });
    expect(result).toEqual(expected);
    await expect.poll(() => connections[n]?.closed).toBe(true);
    expect(connections[n].received).toEqual([[3, 5, 7]]);
  });

  test(`${mode}: a callback failure leaves the connection open, as the SDK's own adapter does`, async ({ page }) => {
    await page.goto(origins.get(mode)!);
    const n = connections.length;
    const result = await page.evaluate(async () => {
      // Reported the way the SDK's own adapter reports it: an unhandled rejection per frame.
      let rejections = 0;
      addEventListener("unhandledrejection", (e) => {
        if (String(e.reason?.message).includes("row callback failed")) { rejections++; e.preventDefault(); }
      });
      const path = "/adapter.js";
      const { openWireCodecSocket } = await import(path);
      const adapter = await openWireCodecSocket({
        url: new URL(location.origin.replace("http:", "ws:")), nameOrAddress: "test",
        wsProtocol: ["v3.bsatn.spacetimedb"], compression: "gzip", lightMode: true,
      });
      return new Promise<{ count: number; open: boolean; rejections: number }>((resolve, reject) => {
        let count = 0;
        adapter.onerror = reject;
        adapter.onmessage = () => {
          count++;
          if (count === 3) setTimeout(() => resolve({ count, open: adapter.readyState === WebSocket.OPEN, rejections }), 100);
          throw new Error("row callback failed");
        };
      });
    });
    expect(result).toEqual({ count: 3, open: true, rejections: 3 });
    expect(connections[n].closed).toBe(false);
  });
}
