import { execSync, spawn, type ChildProcess } from "child_process";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import net from "net";
import os from "os";
import fs from "fs";
import { config } from "dotenv";
import {
  waitForSpawnableWorld,
  E2E_STRIPE_SECRET_KEY,
  E2E_STRIPE_WEBHOOK_SECRET,
  E2E_VAPID_PUBLIC_KEY,
  E2E_VAPID_PRIVATE_KEY,
} from "./helpers/test-utils";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load .env from project root for RESEND_API_KEY etc.
config({ path: resolve(__dirname, "../../.env") });

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_EXPRESS_PORT = 8081;
const TEST_VITE_PORT = 5174;
const TEST_DB_NAME = "swarm-mmo-test";
const ROOT = resolve(__dirname, "../..");
const SERVER_DIR = resolve(ROOT, "server/spacetimedb");
const SPACETIME_BIN = resolve(os.homedir(), ".local/bin/spacetime");
const TEST_DATA_DIR = resolve(os.tmpdir(), "spacetimedb-e2e-test");
const SPACETIMEDB_LOG = resolve(__dirname, ".e2e-spacetimedb.log");

let spacetimeProcess: ChildProcess | null = null;
let viteProcess: ChildProcess | null = null;
let expressProcess: ChildProcess | null = null;

/**
 * Send a piped child's output to a log file.
 *
 * A pipe nobody reads is not a pipe to nowhere: it holds 64KB, and the next
 * write after that blocks. SpacetimeDB logs steadily, so leaving its stdio
 * undrained wedges the server partway through a run — it stops answering, and
 * every test from that point on fails on connection timeouts. Express and Vite
 * are drained by the console forwarders further down; SpacetimeDB is too chatty
 * to mix into the test output, so it gets a file.
 */
function drainToLog(child: ChildProcess) {
  const log = fs.createWriteStream(SPACETIMEDB_LOG, { flags: "a" });
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
}

function waitForPort(port: number, timeout = 30000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      if (Date.now() - start > timeout) {
        reject(new Error(`Timeout waiting for port ${port}`));
        return;
      }
      const socket = net.createConnection({ port, host: "localhost" });
      socket.on("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.on("error", () => {
        socket.destroy();
        setTimeout(tryConnect, 200);
      });
    };
    tryConnect();
  });
}

async function globalSetup() {
  // Clean up any leftover test data dir
  if (fs.existsSync(TEST_DATA_DIR)) {
    fs.rmSync(TEST_DATA_DIR, { recursive: true });
  }
  fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
  fs.writeFileSync(SPACETIMEDB_LOG, "");

  // Kill anything on test ports from previous runs
  // `-sTCP:LISTEN` restricts the sweep to servers. A bare `lsof -ti` also matches clients
  // holding an established socket, so it can kill unrelated processes that merely talked to
  // these ports — see the same note in test-utils' restartExpress.
  try { execSync(`lsof -ti :${TEST_SPACETIMEDB_PORT} -sTCP:LISTEN | xargs kill -9`, { stdio: "pipe" }); } catch { /* no process on port */ }
  try { execSync(`lsof -ti :${TEST_VITE_PORT} -sTCP:LISTEN | xargs kill -9`, { stdio: "pipe" }); } catch { /* no process on port */ }
  try { execSync(`lsof -ti :${TEST_EXPRESS_PORT} -sTCP:LISTEN | xargs kill -9`, { stdio: "pipe" }); } catch { /* no process on port */ }

  console.log("[e2e] Building SpacetimeDB module...");
  execSync(`${SPACETIME_BIN} build`, { cwd: SERVER_DIR, stdio: "pipe" });

  console.log("[e2e] Starting SpacetimeDB standalone on port", TEST_SPACETIMEDB_PORT);
  spacetimeProcess = spawn(
    SPACETIME_BIN,
    ["start", "--listen-addr", `127.0.0.1:${TEST_SPACETIMEDB_PORT}`, "--in-memory", "--data-dir", TEST_DATA_DIR],
    { stdio: "pipe", detached: false }
  );
  drainToLog(spacetimeProcess);

  // Store PID for teardown
  process.env.TEST_SPACETIMEDB_PID = String(spacetimeProcess.pid);

  await waitForPort(TEST_SPACETIMEDB_PORT);
  console.log("[e2e] SpacetimeDB is up");

  // Generate a fresh identity for the in-memory test server
  console.log("[e2e] Generating identity for test server...");
  execSync(
    `${SPACETIME_BIN} login --server-issued-login http://127.0.0.1:${TEST_SPACETIMEDB_PORT}`,
    { stdio: "pipe" }
  );

  console.log("[e2e] Publishing module...");
  execSync(
    `${SPACETIME_BIN} publish ${TEST_DB_NAME} --server http://127.0.0.1:${TEST_SPACETIMEDB_PORT} --module-path "${SERVER_DIR}"`,
    { stdio: "pipe" }
  );
  console.log("[e2e] Module published");

  // Capture the CLI owner token. The publisher identity owns the database and
  // is the only identity that can read PRIVATE tables (e.g. pending_verification)
  // via the SQL endpoint. Express and the tests must use this same token so the
  // service identity == owner, mirroring production where the service token
  // publishes the module.
  const loginOut = execSync(`${SPACETIME_BIN} login show --token`, { encoding: "utf-8" });
  const tokenMatch = loginOut.match(/is\s+(ey[A-Za-z0-9_\-.]+)/);
  const ownerToken = tokenMatch ? tokenMatch[1] : (process.env.SPACETIMEDB_TOKEN || "test-service-token");
  fs.writeFileSync(resolve(__dirname, ".e2e-service-token"), ownerToken);
  console.log("[e2e] Captured owner token for service operations");

  // Build and run the same bundle the runtime image runs, rather than server.ts through
  // tsx. Production ships one bundled file (client/vite.config.server.ts) and nothing else
  // would exercise it: a bundling problem — an import a bundler resolves differently, or a
  // dependency that does not survive externalization — would pass every test here and fail
  // at boot in the container. The build is a couple of hundred milliseconds.
  console.log("[e2e] Bundling the server");
  execSync("npm run build:server", { cwd: resolve(ROOT, "client"), stdio: "inherit" });

  console.log("[e2e] Starting Express API server on port", TEST_EXPRESS_PORT);
  expressProcess = spawn("node", ["dist-server/server.js"], {
    cwd: resolve(ROOT, "client"),
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(TEST_EXPRESS_PORT),
      VITE_SPACETIMEDB_URL: `ws://127.0.0.1:${TEST_SPACETIMEDB_PORT}`,
      VITE_MODULE_NAME: TEST_DB_NAME,
      SPACETIMEDB_INTERNAL_URL: `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}`,
      // Use the owner token so the service connection can read private tables.
      SPACETIMEDB_TOKEN: ownerToken,
      UNSUBSCRIBE_SECRET: process.env.UNSUBSCRIBE_SECRET || "test-unsubscribe-secret",
      RESEND_API_KEY: process.env.RESEND_API_KEY || "",
      RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL || "noreply@test.swarm.game",
      // Express refuses to boot without a price id for every credit pack. No test drives a
      // real checkout, so placeholders are enough to get the server up — and they keep the
      // suite runnable on a machine that has no Stripe credentials.
      STRIPE_PRICE_ID_100: process.env.STRIPE_PRICE_ID_100 || "price_test_100",
      STRIPE_PRICE_ID_200: process.env.STRIPE_PRICE_ID_200 || "price_test_200",
      STRIPE_PRICE_ID_500: process.env.STRIPE_PRICE_ID_500 || "price_test_500",
      // Placeholders, but load-bearing ones: both endpoints bail out with "Stripe not
      // configured" before any of their own logic when these are unset, so without them the
      // purchase path — the one that mints premium currency — has no reachable code at all.
      //
      // Neither value reaches Stripe. The SDK constructor does not validate the key, and
      // `constructEvent` is local HMAC verification, so stripe-purchase.spec.ts signs its own
      // payloads with the webhook secret below and drives the grant end to end offline. A
      // real checkout still cannot be tested here, because creating a session is a network
      // call; the tests cover validation, signature handling and the grant.
      //
      // These deliberately do NOT fall back to `process.env`, unlike every other entry here.
      // The repo's .env holds live Stripe credentials and dotenv has already loaded it by
      // this point, so deferring to it would (a) hand the test server a real secret key and
      // (b) leave the webhook verifying against a secret the tests cannot know, which is
      // exactly how the signature tests failed when this was first written. See the matching
      // block in helpers/test-utils.ts `restartExpress`; the two must agree.
      STRIPE_SECRET_KEY: E2E_STRIPE_SECRET_KEY,
      STRIPE_WEBHOOK_SECRET: E2E_STRIPE_WEBHOOK_SECRET,
      // Fixed like the Stripe values above, and for the same two reasons: every push endpoint
      // is a 503 without a public key, and the repo's .env holds live ones.
      VAPID_PUBLIC_KEY: E2E_VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY: E2E_VAPID_PRIVATE_KEY,
      VAPID_SUBJECT: "mailto:e2e@test.swarm.game",
    },
  });
  expressProcess.stdout?.on("data", (d) => process.stdout.write(`[express] ${d}`));
  expressProcess.stderr?.on("data", (d) => process.stderr.write(`[express:err] ${d}`));
  // A silent Express death shows up much later as ECONNREFUSED on every proxied /api call,
  // with nothing to say whether it crashed (exit code) or was killed (signal). Say so here.
  // (This process spawns from the main Playwright process, which outlives every worker, so
  // its pipes are safe — see `logFileStdio` in test-utils for the ones that were not.)
  expressProcess.on("exit", (code, signal) =>
    process.stderr.write(`[express:exit] code=${code} signal=${signal}\n`));

  await waitForPort(TEST_EXPRESS_PORT);
  console.log("[e2e] Express API server is up");

  // The first galaxy generates in bands after publish, so the world is not joinable for the
  // first ~1.7s. Wait it out here as well as in `resetModuleState`, or the very first spec of
  // a run races it. See `waitForSpawnableWorld`.
  await waitForSpawnableWorld();
  console.log("[e2e] World is spawnable");

  console.log("[e2e] Starting Vite dev server on port", TEST_VITE_PORT);
  const viteBin = resolve(ROOT, "client/node_modules/.bin/vite");
  viteProcess = spawn(viteBin, ["--port", String(TEST_VITE_PORT), "--strictPort"], {
    cwd: resolve(ROOT, "client"),
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      VITE_SPACETIMEDB_URL: `ws://127.0.0.1:${TEST_SPACETIMEDB_PORT}`,
      VITE_MODULE_NAME: TEST_DB_NAME,
      VITE_TEST_EXPRESS_PORT: String(TEST_EXPRESS_PORT),
    },
  });

  // Log vite output for debugging
  viteProcess.stdout?.on("data", (d) => process.stdout.write(`[vite] ${d}`));
  viteProcess.stderr?.on("data", (d) => process.stderr.write(`[vite:err] ${d}`));

  process.env.TEST_VITE_PID = String(viteProcess.pid);

  await waitForPort(TEST_VITE_PORT);
  console.log("[e2e] Vite dev server is up");

  // Write PIDs to a temp file for teardown (globalTeardown runs in a separate process)
  fs.writeFileSync(
    resolve(__dirname, ".e2e-pids.json"),
    JSON.stringify({
      spacetimedb: spacetimeProcess.pid,
      vite: viteProcess.pid,
      express: expressProcess.pid,
    })
  );
}

export default globalSetup;
