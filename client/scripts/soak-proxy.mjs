#!/usr/bin/env node
/**
 * Local memory soak for the Express/SpacetimeDB-proxy process.
 *
 * Verification step for the "keep the Node client's memory flat" change: opens many proxied
 * game sockets against a fake upstream, streams real bytes through each one, and repeats for
 * a while, so the `Memory:` line `server.ts` now logs (see `src/memoryReport.ts`) can be read
 * at a short interval and checked for a plateau rather than a climb. This is not part of the
 * Playwright or vitest suites — it takes minutes, needs a human to read the output, and
 * proves an absence (memory does NOT keep growing) rather than a fixed expectation an
 * assertion could pin.
 *
 * Modelled on the fake upstream and raw-socket game client in
 * `tests/server/egress-proxy.test.ts` (`startUpstream`, `openGameSocket`): no WebSocket
 * library is involved on either side, because the proxy pipes bytes and never parses a
 * frame, so a raw TCP socket exercises exactly the code path an SDK client would.
 *
 * Usage:
 *   node scripts/soak-proxy.mjs [--minutes 10] [--sockets 50] [--mb-per-socket 20]
 *
 * Reads the server's stdout for `Memory:` lines and prints each one as it arrives; leave it
 * running and watch `heap` and `native` for a plateau. Ctrl-C to stop; the child server and
 * fake upstream are killed on exit.
 */
import { spawn } from "child_process";
import { createServer as createHttpServer } from "http";
import { connect, createServer as createNetServer } from "net";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const CLIENT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TSX = resolve(CLIENT_DIR, "node_modules/tsx/dist/cli.mjs");

function argNumber(flag, fallback) {
  const i = process.argv.indexOf(flag);
  if (i === -1 || i + 1 >= process.argv.length) return fallback;
  const v = Number(process.argv[i + 1]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

const MINUTES = argNumber("--minutes", 10);
const SOCKET_COUNT = argNumber("--sockets", 50);
const MB_PER_SOCKET = argNumber("--mb-per-socket", 20);

async function freePort() {
  return new Promise((res, rej) => {
    const probe = createNetServer();
    probe.once("error", rej);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(() => res(port));
    });
  });
}

/** A fake SpacetimeDB: answers every upgrade with 101, streams 64 KiB chunks on request,
 *  and answers every `/sql` (including the websocket-token exchange this soak does not use,
 *  since it never opens a real SDK connection) with an empty result. */
function startUpstream(port) {
  const upstream = createHttpServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" }).end("[]");
  });
  upstream.on("upgrade", (req, socket) => {
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
    const chunk = Buffer.alloc(64 * 1024, 0x61);
    const timer = setInterval(() => {
      if (socket.destroyed) return clearInterval(timer);
      socket.write(chunk);
    }, 5);
    socket.on("close", () => clearInterval(timer));
    socket.on("error", () => clearInterval(timer));
  });
  return new Promise((res) => upstream.listen(port, "127.0.0.1", () => res(upstream)));
}

/** Opens one proxied game socket, reads until `bytes` have arrived, then closes it. */
function pullBytes(port, bytes) {
  return new Promise((res) => {
    const socket = connect(port, "127.0.0.1");
    let received = 0;
    socket.on("connect", () => {
      socket.write(
        `GET /v1/database/soak/subscribe HTTP/1.1\r\n`
        + `Host: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
        + `Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    socket.on("data", (chunk) => {
      received += chunk.length;
      if (received >= bytes) socket.destroy();
    });
    socket.on("close", () => res());
    socket.on("error", () => res());
  });
}

async function main() {
  const upstreamPort = await freePort();
  const serverPort = await freePort();
  await startUpstream(upstreamPort);

  console.log(
    `Soaking ${SOCKET_COUNT} sockets x ${MB_PER_SOCKET} MiB, in a loop, for ${MINUTES} minute(s)...`,
  );

  const child = spawn(process.execPath, [TSX, "server.ts"], {
    cwd: CLIENT_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(serverPort),
      SPACETIMEDB_INTERNAL_URL: `http://127.0.0.1:${upstreamPort}`,
      VITE_SPACETIMEDB_URL: `ws://127.0.0.1:${upstreamPort}`,
      SOCKET_USAGE_LOG_MS: "5000",
      EGRESS_ENFORCE: "0",
      // All from one loopback address, unlike real traffic, so the ordinary per-address
      // caps would otherwise refuse most of this soak's own concurrency rather than let it
      // push the byte volume it exists to push.
      MAX_SOCKETS_PER_IP: String(SOCKET_COUNT),
      EGRESS_GLOBAL_GB_PER_HOUR: "1000",
      EGRESS_SUBNET_GB_PER_HOUR: "1000",
      UNSUBSCRIBE_SECRET: "soak-secret",
      SPACETIMEDB_TOKEN: "soak-token",
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
      TURNSTILE_SECRET_KEY: "",
      TURNSTILE_SITE_KEY: "",
      TURNSTILE_HOSTNAMES: "",
    },
  });
  const onlyMemoryLines = (d) => {
    for (const line of String(d).split("\n")) {
      if (line.includes("Memory:")) console.log(line);
    }
  };
  child.stdout.on("data", onlyMemoryLines);
  // Everything else the server logs goes to stderr (see `console.warn`/`console.error`
  // throughout server.ts); filtered the same way, so an egress or socket-cap refusal from
  // this soak's own concurrency does not bury the one line this script exists to show. Set
  // DEBUG_SOAK=1 to see the rest.
  child.stderr.on("data", (d) => {
    if (process.env.DEBUG_SOAK) return process.stderr.write(String(d));
    onlyMemoryLines(d);
  });

  await new Promise((res) => setTimeout(res, 1000)); // let it bind

  const deadline = Date.now() + MINUTES * 60_000;
  const bytesPerSocket = MB_PER_SOCKET * 1024 * 1024;
  while (Date.now() < deadline) {
    const batch = Array.from({ length: SOCKET_COUNT }, () => pullBytes(serverPort, bytesPerSocket));
    await Promise.all(batch);
  }

  child.kill("SIGTERM");
  console.log("Soak complete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
