import { type Page } from "@playwright/test";
import { execSync, spawn, type ChildProcess } from "child_process";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import net from "net";
import os from "os";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_EXPRESS_PORT = 8081;
const TEST_DB_NAME = "swarm-mmo-test";
const SPACETIME_BIN = resolve(os.homedir(), ".local/bin/spacetime");
const WASM_PATH = resolve(__dirname, "../../../server/spacetimedb/target/wasm32-unknown-unknown/release/server.wasm");
const PID_FILE = resolve(__dirname, "../.e2e-pids.json");
const SERVICE_TOKEN_FILE = resolve(__dirname, "../.e2e-service-token");
const TEST_DATA_DIR = resolve(os.tmpdir(), "spacetimedb-e2e-test");
const SPACETIMEDB_LOG = resolve(__dirname, "../.e2e-spacetimedb.log");

/**
 * Send a piped child's output to the SpacetimeDB log file. An undrained pipe
 * fills after 64KB and blocks the child's next write, which wedges the server
 * (or Express) partway through the run. Same reason global-setup drains the
 * processes it starts.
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
      const socket = net.createConnection({ port, host: "127.0.0.1" });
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

/**
 * Kills the SpacetimeDB process and starts a fresh one.
 * This is more reliable than `spacetime publish -c` which hangs under load.
 */
export async function resetModuleState() {
  // Read current PIDs
  const pids = JSON.parse(fs.readFileSync(PID_FILE, "utf-8"));

  // Kill SpacetimeDB process
  try {
    process.kill(pids.spacetimedb, "SIGKILL");
  } catch { /* process already gone */ }

  // Wait for port to be free
  await new Promise((r) => setTimeout(r, 500));

  // Clean data dir
  if (fs.existsSync(TEST_DATA_DIR)) {
    fs.rmSync(TEST_DATA_DIR, { recursive: true });
  }
  fs.mkdirSync(TEST_DATA_DIR, { recursive: true });

  // Start fresh SpacetimeDB
  const spacetimeProcess = spawn(
    SPACETIME_BIN,
    ["start", "--listen-addr", `127.0.0.1:${TEST_SPACETIMEDB_PORT}`, "--in-memory", "--data-dir", TEST_DATA_DIR],
    { stdio: "pipe", detached: true }
  );
  drainToLog(spacetimeProcess);
  spacetimeProcess.unref();

  // Update PID file
  pids.spacetimedb = spacetimeProcess.pid;
  fs.writeFileSync(PID_FILE, JSON.stringify(pids));

  // Wait for SpacetimeDB to be ready
  await waitForPort(TEST_SPACETIMEDB_PORT);

  // A fresh in-memory instance mints a new signing key, so the token the CLI
  // cached for the killed instance no longer verifies ("401 Unauthorized:
  // TokenError(InvalidSignature)" on the pre-publish check). Mint a new
  // server-issued identity against this instance before publishing.
  execSync(
    `${SPACETIME_BIN} login --server-issued-login http://127.0.0.1:${TEST_SPACETIMEDB_PORT}`,
    { stdio: "pipe", timeout: 30000 }
  );

  // Publish module fresh (no -c needed since it's a new instance)
  execSync(
    `${SPACETIME_BIN} publish ${TEST_DB_NAME} --server http://127.0.0.1:${TEST_SPACETIMEDB_PORT} --bin-path "${WASM_PATH}"`,
    { stdio: "pipe", timeout: 30000 }
  );

  // The publisher identity changed with the re-login, so it now owns the fresh
  // database. Re-capture its token and restart Express with it, preserving the
  // "service identity == module owner" invariant global-setup establishes (only
  // the owner may read private tables / call service-only reducers).
  const ownerToken = captureOwnerToken();
  await restartExpress(pids, ownerToken);
}

/** Read the CLI's current login token and publish it to the shared token file. */
function captureOwnerToken(): string {
  const loginOut = execSync(`${SPACETIME_BIN} login show --token`, { encoding: "utf-8" });
  const match = loginOut.match(/is\s+(ey[A-Za-z0-9_\-.]+)/);
  const token = match ? match[1] : (process.env.SPACETIMEDB_TOKEN || "test-service-token");
  fs.writeFileSync(SERVICE_TOKEN_FILE, token);
  return token;
}

/** Resolves once nothing is listening on `port`. */
function waitForPortFree(port: number, timeout = 15000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const socket = net.createConnection({ port, host: "127.0.0.1" });
      socket.on("connect", () => {
        socket.destroy();
        if (Date.now() - start > timeout) {
          reject(new Error(`Timeout waiting for port ${port} to free up`));
          return;
        }
        setTimeout(probe, 200);
      });
      socket.on("error", () => {
        socket.destroy();
        resolve();
      });
    };
    probe();
  });
}

/**
 * Replace the Express test server with one holding `ownerToken`. Mirrors the
 * spawn in global-setup; the old process is killed first so the port frees up.
 *
 * Clearing the port is load-bearing, not politeness, and the recorded pid is not enough
 * to do it: `tsx` is a wrapper that runs `server.ts` in a child node process, and that
 * child is what binds 8081. Killing the wrapper leaves it listening. The new server then
 * dies on EADDRINUSE while `waitForPort` below is satisfied by the OLD one — which still
 * holds a token issued by the SpacetimeDB instance `resetModuleState` just killed. That
 * token no longer verifies, so its connection registers some other identity as the
 * service identity, and every service-gated reducer called with the owner token fails
 * "Not authorized" for the rest of the run. Hence the port sweep, the same one
 * global-setup uses to clear leftovers from a previous run.
 */
async function restartExpress(pids: { express?: number; [k: string]: unknown }, ownerToken: string) {
  if (pids.express) {
    try { process.kill(pids.express, "SIGKILL"); } catch { /* already gone */ }
  }
  try {
    execSync(`lsof -ti :${TEST_EXPRESS_PORT} | xargs kill -9`, { stdio: "pipe" });
  } catch { /* nothing listening */ }
  await waitForPortFree(TEST_EXPRESS_PORT);

  const clientDir = resolve(__dirname, "../..");
  const tsxBin = resolve(clientDir, "node_modules/.bin/tsx");
  const expressProcess = spawn(tsxBin, ["server.ts"], {
    cwd: clientDir,
    stdio: "pipe",
    detached: true,
    env: {
      ...process.env,
      PORT: String(TEST_EXPRESS_PORT),
      VITE_SPACETIMEDB_URL: `ws://127.0.0.1:${TEST_SPACETIMEDB_PORT}`,
      VITE_MODULE_NAME: TEST_DB_NAME,
      SPACETIMEDB_INTERNAL_URL: `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}`,
      SPACETIMEDB_TOKEN: ownerToken,
      UNSUBSCRIBE_SECRET: process.env.UNSUBSCRIBE_SECRET || "test-unsubscribe-secret",
      RESEND_API_KEY: process.env.RESEND_API_KEY || "",
      RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL || "noreply@test.swarm.game",
    },
  });
  drainToLog(expressProcess);
  expressProcess.unref();

  pids.express = expressProcess.pid;
  fs.writeFileSync(PID_FILE, JSON.stringify(pids));

  await waitForPort(TEST_EXPRESS_PORT);
  // Give the Express -> SpacetimeDB connection time to establish and register
  // itself as the service identity.
  await new Promise((r) => setTimeout(r, 2000));
}

/**
 * Enters the game as a guest player.
 * If freshIdentity is true, clears localStorage to get a new identity.
 * By default, reuses the existing token if available (fewer connections to SpacetimeDB).
 */
export async function enterGame(page: Page, { freshIdentity = false } = {}) {
  // Give each browser context a unique fingerprint. Without this, every context
  // on the same machine computes the same FingerprintJS visitorId, and the
  // server's one-guest-per-fingerprint cap would reject all but the first guest.
  const fp = "test" + Array.from({ length: 28 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  await page.addInitScript((value) => {
    (window as unknown as { __testFingerprint?: string }).__testFingerprint = value;
  }, fp);
  await page.goto("/");
  if (freshIdentity) {
    await page.evaluate(() => localStorage.clear());
    await page.goto("/");
  }

  // The app only auto-connects when a token is already stored (see App.tsx);
  // without one it parks on the landing screen, so waiting for a canvas that
  // cannot appear would burn 10s of the test's 60s budget for nothing.
  const autoConnects = await page.evaluate(() => !!localStorage.getItem("spacetimedb_token"));
  if (autoConnects) {
    try {
      await page.locator("canvas").waitFor({ state: "visible", timeout: 10000 });
      return;
    } catch {
      // Auto-connect stalled, fall through to the PLAY button.
    }
  }

  const playBtn = page.getByRole("button", { name: "PLAY" });
  if (await playBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await playBtn.click();
  }

  // Wait for canvas with reasonable timeout
  try {
    await page.locator("canvas").waitFor({ state: "visible", timeout: 20000 });
  } catch {
    // Connection may have stalled — reload and retry once
    await page.reload();
    await page.waitForTimeout(1000);
    try {
      await page.locator("canvas").waitFor({ state: "visible", timeout: 10000 });
      return;
    } catch {
      // Still no canvas, click PLAY again
    }
    const retryBtn = page.getByRole("button", { name: "PLAY" });
    if (await retryBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await retryBtn.click();
    }
    await page.locator("canvas").waitFor({ state: "visible", timeout: 20000 });
  }
}

/**
 * Gets the SpacetimeDB auth token stored in the browser.
 */
export async function getToken(page: Page): Promise<string> {
  return (await page.evaluate(() => localStorage.getItem("spacetimedb_token"))) || "";
}

/**
 * Reads the SpacetimeDB service token used by the Express test server. The
 * same token is injected into the Express process by global-setup, so calling
 * service reducers with it resolves to the registered service identity.
 */
export function getServiceToken(): string {
  // Prefer the owner token captured by global-setup (publisher identity, which
  // can read private tables and is registered as the service identity).
  try {
    const tokenPath = resolve(__dirname, "../.e2e-service-token");
    const token = fs.readFileSync(tokenPath, "utf-8").trim();
    if (token) return token;
  } catch {
    // fall through
  }
  if (process.env.SPACETIMEDB_TOKEN) return process.env.SPACETIMEDB_TOKEN;
  try {
    const envPath = resolve(__dirname, "../../../.env");
    const contents = fs.readFileSync(envPath, "utf-8");
    const match = contents.match(/^\s*SPACETIMEDB_TOKEN\s*=\s*(.+)\s*$/m);
    if (match) return match[1].replace(/^["']|["']$/g, "").trim();
  } catch {
    // fall through
  }
  return "test-service-token";
}

/**
 * Seeds a pending verification code directly via the service-only
 * store_pending_code reducer over the SpacetimeDB HTTP API. This bypasses the
 * Resend email dependency so the verification flow can be tested end-to-end.
 * Returns true on success.
 */
export async function seedPendingCode(identityHex: string, email: string, code: string): Promise<boolean> {
  const url = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/call/store_pending_code`;
  const expiresAtUs = (Date.now() + 10 * 60 * 1000) * 1000; // now + 10 minutes
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${getServiceToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([identityHex, email, code, expiresAtUs]),
  });
  const text = await res.text();
  // An empty 200 means the reducer committed successfully. A non-empty body or
  // a non-2xx status indicates an authorization or argument error.
  return res.ok && text.trim() === "";
}

/**
 * Forces a meteorite into `galaxyId` via the service-only `spawn_meteorite` reducer,
 * so a test does not have to wait out the 15-minute spawn cadence. `lifetimeMs` of 0
 * uses the standard one-hour lifetime. Returns true on success.
 */
export async function spawnMeteorite(galaxyId: number | string, lifetimeMs = 0): Promise<boolean> {
  const url = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/call/spawn_meteorite`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${getServiceToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([Number(galaxyId), lifetimeMs]),
  });
  const text = await res.text();
  const ok = res.ok && text.trim() === "";
  // The reducer's own errors ("No such galaxy", "Could not place a meteorite") come back
  // in the body. Surfacing them beats debugging a bare `false` in the spec.
  if (!ok) console.warn(`[spawn_meteorite] ${res.status}: ${text}`);
  return ok;
}

/**
 * Makes a direct API call to the Express test server.
 */
export async function apiCall(path: string, body: object): Promise<Response> {
  return fetch(`http://127.0.0.1:${TEST_EXPRESS_PORT}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * Gets the identity hex from the SpacetimeDB token by connecting temporarily.
 */
export async function getIdentityFromPage(page: Page): Promise<string> {
  return page.evaluate(() => {
    // The app stores identity in the connection
    const token = localStorage.getItem("spacetimedb_token");
    if (!token) return "";
    // Read it from the app's state if available
    return (window as unknown as { __testIdentity?: string }).__testIdentity || "";
  });
}
