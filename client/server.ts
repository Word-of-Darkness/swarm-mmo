import express from "express";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

import { config } from "dotenv";
import { Resend } from "resend";
import { DbConnection } from "./src/generated/index.js";
import httpProxy from "http-proxy";
import { createServer } from "http";
import Stripe from "stripe";
import crypto from "crypto";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import webpush from "web-push";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, "..", ".env") });

const PORT = parseInt(process.env.PORT || "8080", 10);
const SPACETIMEDB_URL = process.env.VITE_SPACETIMEDB_URL || "ws://localhost:3000";
const MODULE_NAME = process.env.VITE_MODULE_NAME || "swarm-mmo";
// Internal URL for proxying (HTTP, not WS) — used when SpacetimeDB is on private network
const SPACETIMEDB_INTERNAL_URL = process.env.SPACETIMEDB_INTERNAL_URL || SPACETIMEDB_URL.replace("wss://", "http://").replace("ws://", "http://");

// Stripe configuration
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "";
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || "";
const STRIPE_PRICE_ID = process.env.STRIPE_PRICE_ID || "";
const SERVICE_TOKEN = process.env.SPACETIMEDB_TOKEN || "";

const stripe = STRIPE_SECRET_KEY ? new Stripe(STRIPE_SECRET_KEY) : null;

// In-memory identity→token map. Populated on every client connect via /api/register-token.
// Not persisted — clients reconnect after restart and re-populate within seconds.
// Tokens live in the client's localStorage; this map only enables cross-device recovery.
const tokenMap = new Map<string, string>();

/** Store a player's auth token both in-memory and in SpacetimeDB (when available). */
function storeTokenForIdentity(identityHex: string, token: string): void {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return;
  if (!token || typeof token !== "string") return;
  tokenMap.set(identityHex.toLowerCase(), token);
  if (!serviceConn) return;
  serviceConn.reducers.setPlayerEmailToken({ identityHex, token }).catch((err: unknown) => {
    console.warn(`[auth] setPlayerEmailToken failed for ${identityHex.slice(0, 8)}:`, err);
  });
}

// --- Startup environment validation ---
const REQUIRED_SECRETS = ["UNSUBSCRIBE_SECRET", "SPACETIMEDB_TOKEN"] as const;
const missing = REQUIRED_SECRETS.filter((key) => !process.env[key]);
if (STRIPE_SECRET_KEY && !STRIPE_WEBHOOK_SECRET) {
  missing.push("STRIPE_WEBHOOK_SECRET" as never);
}
if (STRIPE_SECRET_KEY && !STRIPE_PRICE_ID) {
  missing.push("STRIPE_PRICE_ID" as never);
}
if (missing.length > 0) {
  console.error(`FATAL: Missing required environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

// --- Web Push configuration ---
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || "";
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || "";
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:noreply@swarm-mmo.com";

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  console.log("Web Push configured with VAPID keys");
} else {
  console.warn("VAPID keys not configured — push notifications disabled");
}

// --- Push subscription helpers (stored in SpacetimeDB) ---
interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Fetch push subscriptions for a specific player from the private push_subscription table. */
async function fetchPushSubscriptions(identityHex: string): Promise<PushSubscriptionData[]> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return [];
  const url = `${SPACETIMEDB_INTERNAL_URL}/v1/database/${MODULE_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${SERVICE_TOKEN}`,
      "Content-Type": "text/plain",
    },
    body: `SELECT * FROM push_subscription WHERE identity = x'${identityHex}'`,
  });
  if (!res.ok) return [];
  const data = await res.json();
  const subs: PushSubscriptionData[] = [];
  if (Array.isArray(data) && data.length > 0 && Array.isArray(data[0].rows)) {
    // Handle both array-of-arrays and array-of-objects row formats
    const firstRow = data[0].rows[0];
    if (firstRow && !Array.isArray(firstRow) && typeof firstRow === "object") {
      // Object row format: each row is { col_name: value }
      for (const row of data[0].rows) {
        const p256dh = row.p256dh ?? row["p256dh"] ?? row.p_256_dh ?? row["p_256_dh"];
        const auth = row.auth ?? row["auth"];
        subs.push({
          endpoint: String(row.endpoint ?? row["endpoint"]),
          keys: { p256dh: String(p256dh), auth: String(auth) },
        });
      }
    } else {
      // Array row format: use schema elements for column indices
      const elements: Array<{ name: string | { some: string } }> = data[0].schema?.elements ?? [];
      const colIdx: Record<string, number> = {};
      for (let i = 0; i < elements.length; i++) {
        const n = elements[i].name;
        colIdx[typeof n === "object" && n !== null && "some" in n ? n.some : String(n)] = i;
      }
      // SpacetimeDB snake_cases "p256dh" to "p_256_dh"
      const p256dhIdx = colIdx["p256dh"] ?? colIdx["p_256_dh"];
      const authIdx = colIdx["auth"];
      const endpointIdx = colIdx["endpoint"];
      for (const row of data[0].rows) {
        if (Array.isArray(row)) {
          subs.push({
            endpoint: String(row[endpointIdx]),
            keys: { p256dh: String(row[p256dhIdx]), auth: String(row[authIdx]) },
          });
        }
      }
    }
  }
  return subs;
}

// --- Game log push notifications (subscription-based) ---
let logNotificationsReady = false;

function setupLogNotifications(conn: DbConnection) {
  if (!VAPID_PUBLIC_KEY) {
    console.warn("Push notifications disabled: no VAPID_PUBLIC_KEY");
    return;
  }

  conn.db.game_log.onInsert((_ctx, log) => {
    // Skip logs from initial subscription load
    if (!logNotificationsReady) return;

    if (!log.playerId) return;
    const playerHex = log.playerId.toHexString();
    console.log(`[Push] New game_log: type=${log.logType} player=${playerHex.slice(0, 8)}...`);
    fetchPushSubscriptions(playerHex).then((subs) => {
      if (subs.length === 0) {
        console.log(`[Push] No push subscriptions for player ${playerHex.slice(0, 8)}...`);
        return;
      }

      // Filter out subscriptions with invalid keys
      const validSubs = subs.filter((sub) => {
        try {
          const p256dhBytes = Buffer.from(sub.keys.p256dh, "base64url");
          const authBytes = Buffer.from(sub.keys.auth, "base64url");
          if (p256dhBytes.length !== 65) {
            console.error(`[Push] Invalid p256dh length: ${p256dhBytes.length} bytes (raw value: "${sub.keys.p256dh}")`);
            return false;
          }
          if (authBytes.length !== 16) {
            console.error(`[Push] Invalid auth length: ${authBytes.length} bytes (raw value: "${sub.keys.auth}")`);
            return false;
          }
          return true;
        } catch (e) {
          console.error(`[Push] Invalid subscription keys:`, e);
          return false;
        }
      });

      if (validSubs.length === 0) {
        console.log(`[Push] No valid subscriptions for player ${playerHex.slice(0, 8)}...`);
        return;
      }

      console.log(`[Push] Sending to ${validSubs.length} subscription(s)`);
      const logTitle = getLogTitle(log.logType);
      const payload = JSON.stringify({
        title: "SWARM",
        body: `${logTitle}: ${log.detail.split("|")[0]}`,
        tag: `swarm-log-${log.logId}`,
      });

      for (const sub of validSubs) {
        webpush.sendNotification(sub, payload).catch((err: { statusCode?: number; message?: string }) => {
          console.error(`[Push] sendNotification failed: ${err.message || err.statusCode}`);
          if (err.statusCode === 410 || err.statusCode === 404) {
            if (serviceConn) {
              serviceConn.reducers.unregisterPushSubscription({
                identityHex: playerHex,
                endpoint: sub.endpoint,
              }).catch(() => {});
            }
          }
        });
      }
    }).catch((err: unknown) => {
      console.error("[Push] fetchPushSubscriptions error:", err);
    });
  });
}

function getLogTitle(logType: string): string {
  switch (logType) {
    case "attacked": return "Planet under attack";
    case "conquered": return "Planet conquered";
    case "lost": return "Planet lost";
    case "alliance_request": return "Alliance request";
    case "alliance_accepted": return "Alliance accepted";
    case "alliance_rejected": return "Alliance rejected";
    case "supported": return "Planet supported";
    default: return "New event";
  }
}

// Allowed host patterns for Stripe redirect URLs (prevents open redirect via Host header)
const ALLOWED_HOST_PATTERNS = [
  /^localhost(:\d+)?$/,
  /\.railway\.app$/,
  /\.swarm-mmo\.com$/,
  /^swarm-mmo\.com$/,
];

function getSafeOrigin(req: express.Request): string {
  const host = req.headers.host;
  if (host && ALLOWED_HOST_PATTERNS.some((p) => p.test(host))) {
    const fwdProto = req.headers["x-forwarded-proto"];
    const proto = (Array.isArray(fwdProto) ? fwdProto[0] : fwdProto?.split(",")[0]?.trim()) || req.protocol || "http";
    return `${proto}://${host}`;
  }
  return `http://localhost:${PORT}`;
}

// --- Verification code store (persisted in SpacetimeDB) ---
const CODE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 5;

interface PendingCode {
  email: string;
  code: string;
  attempts: number;
  expiresAt: number;
}

interface EmailAccountRow {
  identity: string;
  token: string | null;
}

/** Store a verification code in SpacetimeDB via reducer. */
async function storePendingCode(identityHex: string, email: string, code: string): Promise<void> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) throw new Error("Invalid identity hex");
  if (!serviceConn) throw new Error("Service connection not ready");
  const expiresAtMs = Date.now() + CODE_EXPIRY_MS;
  // SpacetimeDB Timestamp is microseconds since epoch
  const expiresAtUs = BigInt(expiresAtMs) * BigInt(1000);
  await serviceConn.reducers.storePendingCode({ identityHex, email, code, expiresAtUs });
}

/** Fetch a pending verification code from SpacetimeDB. */
async function fetchPendingCode(identityHex: string): Promise<PendingCode | null> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return null;
  const url = `${SPACETIMEDB_INTERNAL_URL}/v1/database/${MODULE_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SERVICE_TOKEN}`, "Content-Type": "text/plain" },
    body: `SELECT * FROM pending_verification WHERE identity = x'${identityHex}'`,
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0 || !Array.isArray(data[0].rows) || data[0].rows.length === 0) {
    return null;
  }
  // Schema elements have shape: {name: {some: "col_name"}, ...} or {name: "col_name", ...}
  const elements: Array<{ name: string | { some: string } }> = data[0].schema?.elements ?? [];
  const colIdx: Record<string, number> = {};
  for (let i = 0; i < elements.length; i++) {
    const n = elements[i].name;
    const colName = typeof n === "object" && n !== null && "some" in n ? n.some : String(n);
    colIdx[colName] = i;
  }
  const row = data[0].rows[0];
  // Timestamp is serialized as [microseconds] array
  const rawExpiresAt = row[colIdx["expires_at"]];
  const expiresAtUs = BigInt(
    Array.isArray(rawExpiresAt) ? rawExpiresAt[0] : rawExpiresAt ?? 0
  );
  return {
    email: String(row[colIdx["email"]]),
    code: String(row[colIdx["code"]]),
    attempts: Number(row[colIdx["attempts"]]),
    expiresAt: Number(expiresAtUs / 1000n),
  };
}

/** Increment the attempts counter for a pending code. */
async function incrementPendingAttempts(identityHex: string): Promise<void> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return;
  if (!serviceConn) return;
  await serviceConn.reducers.incrementPendingAttempts({ identityHex });
}

/** Delete a pending verification code from SpacetimeDB. */
async function deletePendingCode(identityHex: string): Promise<void> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return;
  if (!serviceConn) return;
  await serviceConn.reducers.deletePendingCode({ identityHex });
}

function parseOptionString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value == null) return null;
  if (typeof value !== "object") return null;

  // Array form: Some(value) is sometimes serialized as [value], None as []
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    if (typeof value[0] === "string") return value[0];
    return null;
  }

  // Sum-type form: { some: ... }, { Some: ... }, or variant index { "0": ... }
  const obj = value as Record<string, unknown>;
  for (const key of ["some", "Some", "0"]) {
    if (!(key in obj)) continue;
    const inner = obj[key];
    if (inner == null) return null;
    if (typeof inner === "string") return inner;
    if (Array.isArray(inner)) {
      if (inner.length === 0) return null;
      if (typeof inner[0] === "string") return inner[0];
      return null;
    }
  }
  return null;
}

function parseIdentityHex(value: unknown): string | null {
  if (typeof value === "string") return value.replace(/^0x/i, "").toLowerCase();
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === "string") {
    return String(value[0]).replace(/^0x/i, "").toLowerCase();
  }
  return null;
}

/** Fetch all account rows for an email (identity + optional token). */
async function fetchEmailAccountRows(email: string): Promise<EmailAccountRow[]> {
  const url = `${SPACETIMEDB_INTERNAL_URL}/v1/database/${MODULE_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SERVICE_TOKEN}`, "Content-Type": "text/plain" },
    body: `SELECT identity, token FROM player_email WHERE email = '${email.replace(/'/g, "''")}'`,
  });
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0 || !Array.isArray(data[0].rows) || data[0].rows.length === 0) {
    return [];
  }

  const rows = data[0].rows as unknown[];
  const results: EmailAccountRow[] = [];
  const elements: Array<{ name: string | { some: string } }> = data[0].schema?.elements ?? [];
  const colIdx: Record<string, number> = {};
  for (let i = 0; i < elements.length; i++) {
    const n = elements[i].name;
    const colName = typeof n === "object" && n !== null && "some" in n ? n.some : String(n);
    colIdx[colName] = i;
  }

  for (const row of rows) {
    if (Array.isArray(row)) {
      const identity = parseIdentityHex(row[colIdx["identity"]]);
      const token = parseOptionString(row[colIdx["token"]]);
      if (identity) results.push({ identity, token });
      continue;
    }
    if (typeof row === "object" && row !== null) {
      const obj = row as Record<string, unknown>;
      const identity = parseIdentityHex(obj.identity ?? obj["identity"]);
      const token = parseOptionString(obj.token ?? obj["token"]);
      if (identity) results.push({ identity, token });
    }
  }

  return results;
}

/** Check if a player_email row exists for a given identity (used by register-token validation). */
async function fetchEmailAccountRows_byIdentity(identityHex: string): Promise<boolean> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return false;
  const url = `${SPACETIMEDB_INTERNAL_URL}/v1/database/${MODULE_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SERVICE_TOKEN}`, "Content-Type": "text/plain" },
    body: `SELECT identity FROM player_email WHERE identity = x'${identityHex}'`,
  });
  if (!res.ok) return false;
  const data = await res.json();
  return Array.isArray(data) && data.length > 0 && Array.isArray(data[0].rows) && data[0].rows.length > 0;
}

/** Return the first stored token for this email, optionally excluding an identity.
 *  We do NOT validate the token server-side because that requires opening a
 *  WebSocket connection which is unreliable from this Node process and adds
 *  latency. The client has retry/recovery if a returned token is rejected. */
async function fetchStoredTokenByEmail(email: string, excludeIdentity?: string): Promise<string | null> {
  const rows = await fetchEmailAccountRows(email);
  const exclude = excludeIdentity?.toLowerCase();
  for (const row of rows) {
    if (!row.token || row.token.length === 0) {
      console.log(`[auth] account ${row.identity.slice(0, 8)} has no stored token`);
      continue;
    }
    if (exclude && row.identity === exclude) continue;
    return row.token;
  }
  return null;
}

/** Escape HTML special characters to prevent injection in email templates. */
function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Fetch email recipients for world reset notifications via SQL JOIN.
 *  Returns only verified, non-unsubscribed players who have an email on file. */
async function fetchWorldResetRecipients(): Promise<string[]> {
  const url = `${SPACETIMEDB_INTERNAL_URL}/v1/database/${MODULE_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${SERVICE_TOKEN}`,
      "Content-Type": "text/plain",
    },
    body: "SELECT pe.email FROM player_email pe JOIN player p ON pe.identity = p.identity WHERE p.verified = true AND p.email_unsubscribed = false",
  });
  if (!res.ok) {
    console.error(`[email] Failed to fetch recipients: ${res.status} ${res.statusText}`);
    return [];
  }
  return parseEmailRows(await res.json());
}

function parseEmailRows(data: unknown): string[] {
  const emails: string[] = [];
  if (Array.isArray(data) && data.length > 0 && Array.isArray((data as Array<{rows?: unknown[]}>)[0].rows)) {
    for (const row of (data as Array<{rows: unknown[]}>)[0].rows) {
      const email = Array.isArray(row) ? String(row[0]) : String((row as Record<string, unknown>).email ?? "");
      if (email) emails.push(email);
    }
  }
  return emails;
}

/** Helper: create a temporary SpacetimeDB connection, run a callback, then disconnect. */
function withTempConnection<T>(token: string, fn: (conn: DbConnection) => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("SpacetimeDB connection timeout"));
    }, 10000);

    // SpacetimeDB SDK requires ws(s):// for the URI; normalize from the
    // potentially http(s):// internal URL.
    const wsUri = SPACETIMEDB_INTERNAL_URL
      .replace(/^https:\/\//i, "wss://")
      .replace(/^http:\/\//i, "ws://");

    DbConnection.builder()
      .withUri(wsUri)
      .withDatabaseName(MODULE_NAME)
      .withToken(token)
      .onConnect((conn) => {
        clearTimeout(timeout);
        try {
          const result = fn(conn);
          // Give reducer calls time to dispatch before disconnecting
          setTimeout(() => {
            conn.disconnect();
            resolve(result);
          }, 500);
        } catch (err) {
          conn.disconnect();
          reject(err);
        }
      })
      .onConnectError((_conn, err) => {
        clearTimeout(timeout);
        reject(new Error(String(err)));
      })
      .build();
  });
}

// --- Service connection for admin operations (premium status updates) ---
let serviceConn: DbConnection | null = null;
// Tracks which (worldNumber) we have already sent reset emails for, to avoid
// duplicate sends if game_state fires multiple events for the same win.
const worldResetEmailsSent = new Set<number>();

function connectServiceAccount(): void {
  if (!SERVICE_TOKEN) {
    console.warn("SERVICE_TOKEN not configured — premium features disabled");
    return;
  }
  DbConnection.builder()
    .withUri(SPACETIMEDB_INTERNAL_URL)
    .withDatabaseName(MODULE_NAME)
    .withToken(SERVICE_TOKEN)
    .onConnect((conn) => {
      serviceConn = conn;
      conn.reducers.registerService({}).catch((err: unknown) => {
        console.error("registerService reducer failed (module may be outdated):", err);
      });

      // Subscribe to game_state, player, and game_log tables
      conn.subscriptionBuilder()
        .onApplied(() => {
          console.log("Service subscriptions applied");
          logNotificationsReady = true;
        })
        .subscribe([
          "SELECT * FROM game_state",
          "SELECT * FROM player",
          "SELECT * FROM game_log",
        ]);

      // Watch for GameState updates (world resets)
      conn.db.game_state.onUpdate((_ctx, _oldState, newState) => {
        // Only fire when a winner is announced (not when winner is cleared on reset)
        if (newState.winnerIdentity === null || newState.winnerIdentity === undefined) {
          return;
        }
        if (worldResetEmailsSent.has(newState.worldNumber)) return;
        worldResetEmailsSent.add(newState.worldNumber);
        console.log(`[email] game_state winner announced for World ${newState.worldNumber} — sending reset emails`);
        sendWorldResetEmails(conn, newState.winnerName, newState.worldNumber);
      });

      // Handle first-ever win (insert, not update). Note: onInsert also fires for
      // existing rows when the subscription snapshot is applied, so we must guard
      // against re-sending on reconnect.
      conn.db.game_state.onInsert((_ctx, newState) => {
        if (newState.winnerIdentity === null || newState.winnerIdentity === undefined) {
          return;
        }
        if (worldResetEmailsSent.has(newState.worldNumber)) return;
        worldResetEmailsSent.add(newState.worldNumber);
        console.log(`[email] game_state winner first-insert for World ${newState.worldNumber} — sending reset emails`);
        sendWorldResetEmails(conn, newState.winnerName, newState.worldNumber);
      });

      // Push notifications for new game logs
      setupLogNotifications(conn);

      console.log("Service account connected to SpacetimeDB");
    })
    .onConnectError((_conn, err) => {
      console.error("Service account connection failed:", err);
      // Retry after 5 seconds
      setTimeout(connectServiceAccount, 5000);
    })
    .onDisconnect(() => {
      serviceConn = null;
      logNotificationsReady = false;
      console.warn("Service account disconnected, reconnecting...");
      setTimeout(connectServiceAccount, 5000);
    })
    .build();
}

async function sendWorldResetEmails(_conn: DbConnection, winnerName: string, worldNumber: number) {
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL || "noreply@swarm.game";
  if (!apiKey) {
    console.warn("RESEND_API_KEY not configured — skipping world reset emails");
    return;
  }

  const resend = new Resend(apiKey);

  // Fetch emails directly via SQL JOIN — avoids identity encoding issues
  const recipients = await fetchWorldResetRecipients();
  console.log(`[email] sendWorldResetEmails: ${recipients.length} recipients for World ${worldNumber}`);

  let sentCount = 0;
  for (const email of recipients) {
    const unsubscribeToken = createUnsubscribeToken(email);
    const unsubscribeUrl = `${process.env.PUBLIC_URL || "http://localhost:8080"}/api/unsubscribe?token=${unsubscribeToken}`;

    try {
      const safeWinner = escapeHtml(winnerName);
      await resend.emails.send({
        from: fromEmail,
        to: email,
        subject: `SWARM - ${safeWinner} won World ${worldNumber}! New world starting...`,
        headers: {
          "List-Unsubscribe": `<${unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
        html: `<div style="font-family:sans-serif;max-width:500px;margin:0 auto;padding:32px;background:#08080f;color:#fff;border-radius:12px;">
          <h2 style="color:#00e5ff;margin:0 0 16px;">SWARM</h2>
          <p style="color:#ccc;margin:0 0 12px;"><strong>${safeWinner}</strong> has achieved dominance and won World ${worldNumber}!</p>
          <p style="color:#ccc;margin:0 0 24px;">A new world is starting. All players receive fresh planets and a new chance to conquer.</p>
          <p style="color:#ccc;margin:0 0 24px;"><a href="https://www.swarm-mmo.com" style="color:#00e5ff;text-decoration:underline;">Jump back in and claim your territory!</a></p>
          <hr style="border:none;border-top:1px solid #333;margin:24px 0;">
          <p style="color:#556;font-size:0.75rem;margin:0;"><a href="${unsubscribeUrl}" style="color:#556;">Unsubscribe from world notifications</a></p>
        </div>`,
      });
      sentCount++;
    } catch (err) {
      console.error(`Failed to send world reset email to ${email}:`, err);
    }
  }
  console.log(`[email] World ${worldNumber} reset emails: sent=${sentCount}/${recipients.length}`);
}

connectServiceAccount();

/** Get the identity hex string for a user by connecting with their token */
function getIdentityFromToken(token: string): Promise<string> {
  return withTempConnection(token, (conn) => {
    const id = conn.identity?.toHexString();
    if (id && /^[0-9a-f]+$/i.test(id)) {
      return id;
    }
    throw new Error("Could not determine identity");
  });
}

const app = express();
app.set("trust proxy", 1); // Trust first proxy (Railway, etc.)

// Stripe webhook needs raw body — must be registered BEFORE express.json()
app.post("/api/stripe-webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if (!stripe || !STRIPE_WEBHOOK_SECRET) {
    res.status(500).json({ error: "Stripe not configured" });
    return;
  }

  const sig = req.headers["stripe-signature"];
  if (!sig) {
    res.status(400).json({ error: "Missing stripe-signature header" });
    return;
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, STRIPE_WEBHOOK_SECRET);
  } catch (err: unknown) {
    console.error("Webhook signature verification failed:", err);
    res.status(400).json({ error: "Invalid signature" });
    return;
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const identityHex = session.metadata?.identity_hex;
        if (identityHex && serviceConn) {
          serviceConn.reducers.setPlayerPremium({ identityHex, premium: true });
        }
        break;
      }
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const identityHex = subscription.metadata?.identity_hex;
        if (identityHex && serviceConn) {
          serviceConn.reducers.setPlayerPremium({ identityHex, premium: false });
        }
        break;
      }
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        const identityHex = subscription.metadata?.identity_hex;
        if (identityHex && serviceConn) {
          const isActive = ["active", "trialing"].includes(subscription.status);
          serviceConn.reducers.setPlayerPremium({ identityHex, premium: isActive });
        }
        break;
      }
    }
    res.json({ received: true });
  } catch (err) {
    console.error("Webhook handler error:", err);
    res.status(500).json({ error: "Webhook handler failed" });
  }
});

app.use(express.json());

// Security headers
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      connectSrc: ["'self'", "wss:", "ws:"],
      imgSrc: ["'self'", "data:"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
}));

// Rate limiting: verification emails (most abuse-prone)
const emailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 requests per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Try again later." },
});

// Rate limiting: general API calls
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 requests per IP per minute
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Try again later." },
});

// API endpoint: register auth token for multi-device login.
// Client calls this on every connect so the Express server can persist the token in SpacetimeDB.
app.post("/api/register-token", apiLimiter, async (req, res) => {
  const { token, identity } = req.body;
  if (!token || typeof token !== "string" || !identity || typeof identity !== "string") {
    res.json({ ok: false });
    return;
  }
  if (!/^[0-9a-f]+$/i.test(identity)) {
    res.json({ ok: false });
    return;
  }
  // Only store if this identity actually has a player_email row (i.e. is verified).
  // This prevents attackers from poisoning tokens for arbitrary identities.
  const hasEmail = await fetchEmailAccountRows_byIdentity(identity);
  if (hasEmail) {
    storeTokenForIdentity(identity, token);
  }
  res.json({ ok: true });
});

// API endpoint
app.post("/api/send-verification-email", emailLimiter, async (req, res) => {
  const { email, token } = req.body;

  if (!email || typeof email !== "string" || !email.includes("@")) {
    res.status(400).json({ error: "Invalid email" });
    return;
  }

  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "Authentication token required" });
    return;
  }

  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL || "noreply@swarm.game";

  if (!apiKey) {
    res.status(500).json({ error: "RESEND_API_KEY not configured" });
    return;
  }

  const code = String(crypto.randomInt(100000, 1000000));

  try {
    // Resolve identity from token and persist it for multi-device login
    const identity = await getIdentityFromToken(token);
    storeTokenForIdentity(identity, token);

    const resend = new Resend(apiKey);
    await resend.emails.send({
      from: fromEmail,
      to: email,
      subject: "Your SWARM verification code",
      html: `<div style="font-family:sans-serif;max-width:400px;margin:0 auto;padding:32px;background:#08080f;color:#fff;border-radius:12px;">
        <h2 style="color:#00e5ff;margin:0 0 16px;">SWARM</h2>
        <p style="color:#99a;margin:0 0 24px;">Enter this code to verify your email:</p>
        <div style="font-size:2rem;font-weight:bold;letter-spacing:0.3em;color:#00e5ff;text-align:center;padding:16px;background:#111;border-radius:8px;">${code}</div>
        <p style="color:#556;font-size:0.8rem;margin:24px 0 0;">This code expires in 10 minutes.</p>
      </div>`,
    });

    // Store code in SpacetimeDB keyed by identity
    await storePendingCode(identity, email, code);

    res.json({ success: true });
  } catch (err: unknown) {
    console.error("Verification email error:", err);
    res.status(500).json({
      error: "Failed to send verification email",
    });
  }
});

// --- Verify Code ---
app.post("/api/verify-code", apiLimiter, async (req, res) => {
  const { code, token } = req.body;

  if (!code || typeof code !== "string" || code.length !== 6) {
    res.status(400).json({ error: "Invalid code" });
    return;
  }

  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "Authentication token required" });
    return;
  }

  try {
    const identity = await getIdentityFromToken(token);
    storeTokenForIdentity(identity, token);
    const pending = await fetchPendingCode(identity);

    if (!pending) {
      res.status(400).json({ error: "No pending verification. Request a new code." });
      return;
    }

    if (Date.now() > pending.expiresAt) {
      await deletePendingCode(identity);
      res.status(400).json({ error: "Code expired. Request a new code." });
      return;
    }

    if (pending.attempts >= MAX_ATTEMPTS) {
      await deletePendingCode(identity);
      res.status(400).json({ error: "Too many attempts. Request a new code." });
      return;
    }

    if (pending.code !== code) {
      await incrementPendingAttempts(identity);
      res.status(400).json({ error: "Invalid code" });
      return;
    }

    // Code is valid — call service reducer to verify the email
    if (!serviceConn) {
      res.status(500).json({ error: "Service unavailable. Try again later." });
      return;
    }

    await deletePendingCode(identity);

    const currentIdentity = identity.toLowerCase();
    const emailAccounts = await fetchEmailAccountRows(pending.email);
    const otherAccounts = emailAccounts.filter((a) => a.identity !== currentIdentity);
    console.log(
      `[auth] verify-code email=${pending.email} currentIdentity=${currentIdentity.slice(0, 8)} ` +
      `accounts=${emailAccounts.length} other=${otherAccounts.length} ` +
      `withToken=${otherAccounts.filter((a) => !!a.token).length}`
    );

    // Existing account login flow: return stored token if available so both devices share identity.
    if (otherAccounts.length > 0) {
      // 1. Check SpacetimeDB player_email.token
      let existingToken = await fetchStoredTokenByEmail(pending.email, currentIdentity);

      // 2. Fall back to in-memory token map (works even before module is published)
      if (!existingToken) {
        for (const account of otherAccounts) {
          const mapped = tokenMap.get(account.identity);
          if (mapped) {
            existingToken = mapped;
            console.log(`[auth] Found in-memory token for ${account.identity.slice(0, 8)}`);
            break;
          }
        }
      }

      if (existingToken) {
        res.json({ success: true, token: existingToken });
        return;
      }

      // No stored token (e.g. other device hasn't loaded the page yet).
      // Fall through to verify_email migration so the user can still log in.
      console.warn(
        `[auth] No stored token for existing account on email ${pending.email}; ` +
        `falling back to verify_email migration`
      );
    }

    // Fresh registration, same-identity verify, or stale-account migration fallback.
    await serviceConn.reducers.verifyEmail({ identityHex: identity, email: pending.email, token });

    res.json({ success: true });
  } catch (err: unknown) {
    console.error("Verify code error:", err);
    res.status(500).json({ error: "Verification failed" });
  }
});

// --- Stripe: Create Checkout Session ---
app.post("/api/create-checkout-session", apiLimiter, async (req, res) => {
  if (!stripe || !STRIPE_PRICE_ID) {
    res.status(500).json({ error: "Stripe not configured" });
    return;
  }

  const { token } = req.body;
  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "Authentication token required" });
    return;
  }

  try {
    const identityHex = await getIdentityFromToken(token);

    // Search for existing Stripe customer with this identity
    const existingCustomers = await stripe.customers.search({
      query: `metadata["identity_hex"]:"${identityHex}"`,
    });

    let customerId: string;
    if (existingCustomers.data.length > 0) {
      customerId = existingCustomers.data[0].id;
    } else {
      const customer = await stripe.customers.create({
        metadata: { identity_hex: identityHex },
      });
      customerId = customer.id;
    }

    const origin = getSafeOrigin(req);
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      line_items: [{ price: STRIPE_PRICE_ID, quantity: 1 }],
      allow_promotion_codes: true,
      success_url: `${origin}/?premium=success`,
      cancel_url: `${origin}/?premium=cancelled`,
      subscription_data: {
        metadata: { identity_hex: identityHex },
      },
      metadata: { identity_hex: identityHex },
    });

    res.json({ url: session.url });
  } catch (err: unknown) {
    console.error("Create checkout session error:", err);
    res.status(500).json({ error: "Failed to create checkout session" });
  }
});

// --- Stripe: Create Customer Portal Session ---
app.post("/api/create-portal-session", apiLimiter, async (req, res) => {
  if (!stripe) {
    res.status(500).json({ error: "Stripe not configured" });
    return;
  }

  const { token } = req.body;
  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "Authentication token required" });
    return;
  }

  try {
    const identityHex = await getIdentityFromToken(token);

    // Find the Stripe customer for this identity
    const existingCustomers = await stripe.customers.search({
      query: `metadata["identity_hex"]:"${identityHex}"`,
    });

    if (existingCustomers.data.length === 0) {
      res.status(404).json({ error: "No subscription found" });
      return;
    }

    const origin = getSafeOrigin(req);
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: existingCustomers.data[0].id,
      return_url: origin,
    });

    res.json({ url: portalSession.url });
  } catch (err: unknown) {
    console.error("Create portal session error:", err);
    res.status(500).json({ error: "Failed to create portal session" });
  }
});

// --- Email Unsubscribe ---
const UNSUBSCRIBE_SECRET = process.env.UNSUBSCRIBE_SECRET!;

function createUnsubscribeToken(email: string): string {
  const hmac = crypto.createHmac("sha256", UNSUBSCRIBE_SECRET);
  hmac.update(email);
  return Buffer.from(email).toString("base64url") + "." + hmac.digest("hex");
}

function verifyUnsubscribeToken(token: string): string | null {
  const dotIdx = token.lastIndexOf(".");
  if (dotIdx < 0) return null;
  const emailB64 = token.slice(0, dotIdx);
  const signature = token.slice(dotIdx + 1);
  if (!/^[0-9a-f]+$/i.test(signature)) return null;
  let email: string;
  try {
    email = Buffer.from(emailB64, "base64url").toString("utf-8");
  } catch {
    return null;
  }
  const hmac = crypto.createHmac("sha256", UNSUBSCRIBE_SECRET);
  hmac.update(email);
  const expected = hmac.digest("hex");
  if (signature.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"))) {
    return null;
  }
  return email;
}

/** Look up a player's identity hex by their email via SQL. */
async function findIdentityByEmail(email: string): Promise<string | null> {
  const url = `${SPACETIMEDB_INTERNAL_URL}/v1/database/${MODULE_NAME}/sql`;
  const safeEmail = email.replace(/'/g, "''");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${SERVICE_TOKEN}`,
      "Content-Type": "text/plain",
    },
    body: `SELECT identity FROM player_email WHERE email = '${safeEmail}'`,
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0 || !Array.isArray(data[0].rows) || data[0].rows.length === 0) {
    return null;
  }
  const row = data[0].rows[0];
  const raw = Array.isArray(row) ? row[0] : (row as Record<string, unknown>).identity;
  // Handle various identity serializations
  if (typeof raw === "string") {
    return raw.replace(/^0x/i, "").toLowerCase();
  }
  if (Array.isArray(raw) && raw.length === 1 && typeof raw[0] === "string") {
    return String(raw[0]).replace(/^0x/i, "").toLowerCase();
  }
  console.error(`[email] findIdentityByEmail unexpected identity format: ${JSON.stringify(raw)}`);
  return null;
}

app.get("/api/unsubscribe", async (req, res) => {
  const token = req.query.token;
  if (!token || typeof token !== "string") {
    res.status(400).send("<h1>Invalid link</h1>");
    return;
  }

  const email = verifyUnsubscribeToken(token);
  if (!email) {
    res.status(400).send("<h1>Invalid or expired link</h1>");
    return;
  }

  if (!serviceConn) {
    res.status(500).send("<h1>Service unavailable, try again later</h1>");
    return;
  }

  const identityHex = await findIdentityByEmail(email);
  if (!identityHex) {
    res.status(400).send("<h1>Account not found</h1>");
    return;
  }

  serviceConn.reducers.setEmailUnsubscribed({ identityHex, unsubscribed: true }).catch((err: unknown) => {
    console.error("Failed to unsubscribe player:", err);
  });

  res.send(`<html><body style="font-family:sans-serif;background:#08080f;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
    <div style="text-align:center;">
      <h1 style="color:#00e5ff;">Unsubscribed</h1>
      <p>You will no longer receive world reset emails.</p>
      <p style="color:#556;font-size:0.85rem;">You can re-subscribe from your in-game settings.</p>
    </div>
  </body></html>`);
});

// --- Push Notification Endpoints ---
app.get("/api/push/vapid-public-key", (_req, res) => {
  if (!VAPID_PUBLIC_KEY) {
    res.status(503).json({ error: "Push notifications not configured" });
    return;
  }
  res.json({ key: VAPID_PUBLIC_KEY });
});

app.post("/api/push/subscribe", apiLimiter, async (req, res) => {
  if (!VAPID_PUBLIC_KEY) {
    res.status(503).json({ error: "Push notifications not configured" });
    return;
  }

  if (!serviceConn) {
    res.status(503).json({ error: "Service unavailable" });
    return;
  }

  const { token, subscription } = req.body;
  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "Authentication token required" });
    return;
  }
  if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
    res.status(400).json({ error: "Invalid push subscription" });
    return;
  }

  try {
    const identityHex = await getIdentityFromToken(token);
    await serviceConn.reducers.registerPushSubscription({
      identityHex,
      endpoint: subscription.endpoint,
      p256Dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    });
    res.json({ success: true });
  } catch (err) {
    console.error("Push subscribe error:", err);
    res.status(500).json({ error: "Failed to subscribe" });
  }
});

app.post("/api/push/unsubscribe", apiLimiter, async (req, res) => {
  if (!serviceConn) {
    res.status(503).json({ error: "Service unavailable" });
    return;
  }

  const { token, endpoint } = req.body;
  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "Authentication token required" });
    return;
  }
  if (!endpoint || typeof endpoint !== "string") {
    res.status(400).json({ error: "Endpoint required" });
    return;
  }

  try {
    const identityHex = await getIdentityFromToken(token);
    await serviceConn.reducers.unregisterPushSubscription({ identityHex, endpoint });
    res.json({ success: true });
  } catch (err) {
    console.error("Push unsubscribe error:", err);
    res.status(500).json({ error: "Failed to unsubscribe" });
  }
});

// Serve static Vite build
app.use(express.static(resolve(__dirname, "dist")));

// WebSocket proxy — only allow safe SpacetimeDB routes
const proxy = httpProxy.createProxyServer({
  ws: true,
  changeOrigin: true,
  proxyTimeout: 0,
  timeout: 0,
});

proxy.on("error", (err, _req, res) => {
  console.error("Proxy error:", err.message);
  if (res && "writeHead" in res) {
    (res as import("http").ServerResponse).writeHead(502, { "Content-Type": "text/plain" });
    (res as import("http").ServerResponse).end("Bad Gateway");
  }
});

// Enable TCP keep-alive on proxied WebSocket connections to prevent Railway from dropping idle sockets
proxy.on("open", (proxySocket) => {
  proxySocket.setKeepAlive(true, 30000);
});

proxy.on("proxyReqWs", (_proxyReq, _req, socket) => {
  socket.setKeepAlive(true, 30000);
});

// Proxy allowed SpacetimeDB HTTP routes (identity endpoint required by TS SDK)
app.all("/v1/identity/{*splat}", (req, res) => {
  proxy.web(req, res, { target: SPACETIMEDB_INTERNAL_URL });
});

// SPA fallback
app.get("/{*splat}", (_req, res) => {
  res.sendFile(resolve(__dirname, "dist", "index.html"));
});

const server = createServer(app);
// Disable server-level socket timeout to keep WebSocket connections alive
server.keepAliveTimeout = 0;
server.headersTimeout = 0;

// Only proxy WebSocket upgrades for allowed paths
server.on("upgrade", (req, socket, head) => {
  const url = req.url || "";
  // Allow: /v1/database/<name>/subscribe (client WebSocket)
  // Allow: /v1/identity (required by TS SDK)
  const isSubscribe = /^\/v1\/database\/[^/]+\/subscribe/.test(url);
  const isIdentity = url.startsWith("/v1/identity");
  if (isSubscribe || isIdentity) {
    socket.setKeepAlive(true, 30000);
    proxy.ws(req, socket, head, { target: SPACETIMEDB_INTERNAL_URL });
  } else {
    socket.destroy();
  }
});

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Proxying SpacetimeDB at ${SPACETIMEDB_INTERNAL_URL}`);
});

// Graceful shutdown on SIGTERM (Railway sends this when stopping containers)
process.on("SIGTERM", () => {
  console.log("SIGTERM received, shutting down gracefully...");
  server.close();
  if (serviceConn) serviceConn.disconnect();
  process.exit(0);
});
