import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "child_process";
import { createServer, connect, type Socket } from "net";
import { createServer as createHttpServer } from "http";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

/**
 * The proxy's egress enforcement, end to end against a real Express process.
 *
 * This path has no other coverage and cannot get any from the Playwright suite, which points
 * the browser straight at SpacetimeDB and never traverses the proxy at all (see the note in
 * `src/socketCap.ts`). The pure accounting is unit-tested in `src/egressBudget.test.ts`; what
 * is only testable here is the wiring: that `socket.bytesWritten` is actually observed, that
 * the sweep closes a socket over its budget, and that it leaves an ordinary one alone.
 *
 * No WebSocket library is involved on either side, because none is needed: the proxy pipes
 * bytes and never parses a frame, so a raw TCP socket and a hand-written upgrade request
 * exercise exactly the same code an SDK client would.
 */

const CLIENT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TSX = resolve(CLIENT_DIR, "node_modules/tsx/dist/cli.mjs");

/** A port nothing is listening on, by binding zero and letting go. */
async function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolvePort(port));
    });
  });
}

/**
 * A stand-in for SpacetimeDB that answers an upgrade and then writes as fast as it is asked
 * to. Only floods for a request carrying `x-egress-test`, so the server's own service
 * connection — which dials the same address on a loop and cannot be switched off — does not
 * get a firehose of its own.
 */
function startUpstream(port: number): { close: () => Promise<void> } {
  const upstream = createHttpServer();
  // Tracked so teardown can end them: `Server.close` waits for every live connection, and
  // the Express process holds one open permanently for its service account, which it
  // reconnects on a loop and which nothing in a test can switch off.
  const open = new Set<Socket>();
  upstream.on("connection", (socket: Socket) => {
    open.add(socket);
    socket.on("close", () => open.delete(socket));
  });
  upstream.on("upgrade", (req, socket: Socket) => {
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n"
      + "Upgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
    if (!req.headers["x-egress-test"]) return;
    // Paced rather than flat out: a loopback socket can move a gigabyte between two sweeps,
    // which would make "was it cut off" depend on how fast the machine is.
    const chunk = Buffer.alloc(256 * 1024, 0x61);
    const timer = setInterval(() => {
      if (socket.destroyed) {
        clearInterval(timer);
        return;
      }
      socket.write(chunk);
    }, 10);
    socket.on("close", () => clearInterval(timer));
    socket.on("error", () => clearInterval(timer));
  });
  upstream.listen(port, "127.0.0.1");
  return {
    close: async () => {
      for (const socket of open) socket.destroy();
      await new Promise<void>((done) => upstream.close(() => done()));
    },
  };
}

/** Start the Express server and wait until it accepts connections. */
async function startServer(port: number, env: Record<string, string>): Promise<ChildProcess> {
  const child = spawn(process.execPath, [TSX, "server.ts"], {
    cwd: CLIENT_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(port),
      UNSUBSCRIBE_SECRET: "test-unsubscribe-secret",
      SPACETIMEDB_TOKEN: "test-service-token",
      // Empty rather than absent: dotenv loads the repo's .env and would otherwise hand the
      // test process real Stripe and Turnstile credentials, both of which make boot fatal
      // when only half the set is present. An empty value is "already set", so dotenv leaves
      // it alone and both features read as switched off.
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
      TURNSTILE_SECRET_KEY: "",
      TURNSTILE_SITE_KEY: "",
      TURNSTILE_HOSTNAMES: "",
      ...env,
    },
  });

  const output: string[] = [];
  const keep = (d: unknown) => {
    const text = String(d);
    output.push(text);
    // The server's own reasoning is the only window into why a socket lived or died, and a
    // failure here is otherwise just "it was still open".
    if (process.env.DEBUG_PROXY) process.stdout.write(`[server] ${text}`);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);

  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null) {
      throw new Error(`server exited early (${child.exitCode}):\n${output.join("")}`);
    }
    const up = await new Promise<boolean>((done) => {
      const probe = connect(port, "127.0.0.1");
      probe.once("connect", () => { probe.destroy(); done(true); });
      probe.once("error", () => { probe.destroy(); done(false); });
    });
    if (up) return child;
    if (Date.now() > deadline) {
      throw new Error(`server did not listen on ${port}:\n${output.join("")}`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Open a proxied game socket and report how it ended. */
function openGameSocket(
  port: number,
  opts: { flood: boolean },
): { socket: Socket; done: Promise<{ bytes: number; closed: boolean; head: string }> } {
  const socket = connect(port, "127.0.0.1");
  let bytes = 0;
  let head = "";

  const done = new Promise<{ bytes: number; closed: boolean; head: string }>((resolveDone) => {
    socket.on("data", (chunk) => {
      if (head.length < 200) head += chunk.subarray(0, 200).toString("latin1");
      bytes += chunk.length;
    });
    socket.on("close", () => resolveDone({ bytes, closed: true, head }));
    socket.on("error", () => resolveDone({ bytes, closed: true, head }));
  });

  socket.on("connect", () => {
    socket.write(
      "GET /v1/database/test/subscribe HTTP/1.1\r\n"
      + `Host: 127.0.0.1:${port}\r\n`
      + "Upgrade: websocket\r\nConnection: Upgrade\r\n"
      + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n"
      + (opts.flood ? "X-Egress-Test: flood\r\n" : "")
      + "\r\n",
    );
  });

  return { socket, done };
}

describe("egress enforcement at the proxy", () => {
  let upstream: { close: () => Promise<void> };
  let server: ChildProcess;
  let port: number;

  beforeAll(async () => {
    const upstreamPort = await freePort();
    upstream = startUpstream(upstreamPort);
    port = await freePort();
    server = await startServer(port, {
      SPACETIMEDB_INTERNAL_URL: `http://127.0.0.1:${upstreamPort}`,
      VITE_SPACETIMEDB_URL: `ws://127.0.0.1:${upstreamPort}`,
      EGRESS_BURST_MB: "1",
      EGRESS_RATE_KBPS: "1",
      EGRESS_SWEEP_MS: "100",
    });
  });

  afterAll(async () => {
    server?.kill("SIGKILL");
    await upstream?.close();
  });

  it("cuts off a socket that outspends its budget", async () => {
    const { done } = openGameSocket(port, { flood: true });
    const result = await done;

    expect(result.head, "the upgrade was not proxied through").toContain("101");
    expect(result.closed).toBe(true);
    // Far above the 1 MiB burst would mean the sweep never fired; unbounded would mean it
    // fired and did nothing.
    expect(result.bytes).toBeGreaterThan(0);
    expect(result.bytes, "the flood was not actually cut off").toBeLessThan(64 * 1024 * 1024);
  });

  it("leaves a socket that stays inside its budget alone", async () => {
    // The false-positive guard. A quiet connection has to survive several sweeps, or the
    // enforcement is just an outage with extra steps.
    const { socket, done } = openGameSocket(port, { flood: false });
    let ended = false;
    void done.then(() => { ended = true; });

    await new Promise((r) => setTimeout(r, 1500));
    expect(ended, "a socket well under budget was disconnected").toBe(false);
    socket.destroy();
  });
});

describe("shedding when the service is over its ceiling", () => {
  let upstream: { close: () => Promise<void> };
  let server: ChildProcess;
  let port: number;

  beforeAll(async () => {
    const upstreamPort = await freePort();
    upstream = startUpstream(upstreamPort);
    port = await freePort();
    server = await startServer(port, {
      SPACETIMEDB_INTERNAL_URL: `http://127.0.0.1:${upstreamPort}`,
      VITE_SPACETIMEDB_URL: `ws://127.0.0.1:${upstreamPort}`,
      // The flood is cut off at its own burst, so the burst is what one socket contributes
      // to the hourly total. 4 MiB against a ~2.1 MB ceiling puts the service over it with
      // one socket, and leaves it there after that socket has gone — which is the state
      // this test is about.
      EGRESS_BURST_MB: "4",
      EGRESS_RATE_KBPS: "1",
      EGRESS_GLOBAL_GB_PER_HOUR: "0.002",
      EGRESS_SWEEP_MS: "100",
    });
  });

  afterAll(async () => {
    server?.kill("SIGKILL");
    await upstream?.close();
  });

  it("does not disconnect an idle player to pay for traffic that has already ended", async () => {
    // The regression this exists for: shedding picked the highest-ranked live socket, and
    // once departed sockets had blown the hourly total that was whoever happened to be
    // sitting there quietly — once per sweep, for the rest of the hour.
    const quiet = openGameSocket(port, { flood: false });
    let quietEnded = false;
    void quiet.done.then(() => { quietEnded = true; });
    await new Promise((r) => setTimeout(r, 300));
    expect(quietEnded, "the quiet socket never got connected").toBe(false);

    // Blow the ceiling, and let the flood's own socket budget kill it.
    const flood = openGameSocket(port, { flood: true });
    await flood.done;

    await new Promise((r) => setTimeout(r, 1000));
    expect(quietEnded, "an idle socket was shed for somebody else's traffic").toBe(false);
    quiet.socket.destroy();
  });
});

describe("blocked subnets", () => {
  let upstream: { close: () => Promise<void> };
  let server: ChildProcess;
  let port: number;

  beforeAll(async () => {
    const upstreamPort = await freePort();
    upstream = startUpstream(upstreamPort);
    port = await freePort();
    server = await startServer(port, {
      SPACETIMEDB_INTERNAL_URL: `http://127.0.0.1:${upstreamPort}`,
      VITE_SPACETIMEDB_URL: `ws://127.0.0.1:${upstreamPort}`,
      BLOCKED_SUBNETS: "127.0.0.0/24",
    });
  });

  afterAll(async () => {
    server?.kill("SIGKILL");
    await upstream?.close();
  });

  it("refuses an upgrade from a blocked range before it reaches the database", async () => {
    const { done } = openGameSocket(port, { flood: true });
    const result = await done;
    expect(result.head).toContain("403");
    expect(result.closed).toBe(true);
  });
});
