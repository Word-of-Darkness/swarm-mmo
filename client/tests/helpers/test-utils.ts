import { type Page } from "@playwright/test";
import { execSync, spawn } from "child_process";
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
const SERVER_DIR = resolve(__dirname, "../../../server/spacetimedb");
const PID_FILE = resolve(__dirname, "../.e2e-pids.json");
const TEST_DATA_DIR = resolve(os.tmpdir(), "spacetimedb-e2e-test");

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
  } catch {}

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
  spacetimeProcess.unref();

  // Update PID file
  pids.spacetimedb = spacetimeProcess.pid;
  fs.writeFileSync(PID_FILE, JSON.stringify(pids));

  // Wait for SpacetimeDB to be ready
  await waitForPort(TEST_SPACETIMEDB_PORT);

  // Publish module fresh (no -c needed since it's a new instance)
  execSync(
    `${SPACETIME_BIN} publish ${TEST_DB_NAME} --server http://127.0.0.1:${TEST_SPACETIMEDB_PORT} --bin-path "${WASM_PATH}"`,
    { stdio: "pipe", timeout: 30000 }
  );

  // Wait for Express server to reconnect (it retries every 5s)
  await new Promise((r) => setTimeout(r, 6000));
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

  // Check if app auto-connects with existing token (shows canvas directly)
  try {
    await page.locator("canvas").waitFor({ state: "visible", timeout: 10000 });
    return;
  } catch {
    // Not auto-connected, try PLAY button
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
