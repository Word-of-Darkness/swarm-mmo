import type { Plugin } from "vite";
import { resolve } from "path";
import { config } from "dotenv";
import { Resend } from "resend";
import { DbConnection } from "./src/generated";
import Stripe from "stripe";
import webpush from "web-push";
import crypto from "crypto";

config({ path: resolve(__dirname, "..", ".env") });

const SPACETIMEDB_URL = process.env.VITE_SPACETIMEDB_URL || "ws://localhost:3000";
const MODULE_NAME = process.env.VITE_MODULE_NAME || "swarm-mmo";
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "";
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || "";
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || "";
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:noreply@swarm-mmo.com";

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || "";
const STRIPE_PRICE_ID = process.env.STRIPE_PRICE_ID || "";
const SPACETIMEDB_TOKEN = process.env.SPACETIMEDB_TOKEN || "";

const stripe = STRIPE_SECRET_KEY ? new Stripe(STRIPE_SECRET_KEY) : null;

// --- Verification code store (persisted in SpacetimeDB) ---
const CODE_EXPIRY_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const SPACETIMEDB_HTTP_URL = SPACETIMEDB_URL.replace("wss://", "http://").replace("ws://", "http://");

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

function parseOptionString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value == null) return null;
  if (typeof value !== "object") return null;

  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    if (typeof value[0] === "string") return value[0];
    return null;
  }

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

async function fetchEmailAccountRows(email: string): Promise<EmailAccountRow[]> {
  const url = `${SPACETIMEDB_HTTP_URL}/v1/database/${MODULE_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SPACETIMEDB_TOKEN}`, "Content-Type": "text/plain" },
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

async function storePendingCode(identityHex: string, email: string, code: string): Promise<void> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) throw new Error("Invalid identity hex");
  const expiresAtUs = BigInt(Date.now() + CODE_EXPIRY_MS) * 1000n;
  const url = `${SPACETIMEDB_HTTP_URL}/v1/database/${MODULE_NAME}/sql`;
  await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SPACETIMEDB_TOKEN}`, "Content-Type": "text/plain" },
    body: `DELETE FROM pending_verification WHERE identity = x'${identityHex}'`,
  });
  const res = await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SPACETIMEDB_TOKEN}`, "Content-Type": "text/plain" },
    body: `INSERT INTO pending_verification (identity, email, code, attempts, expires_at) VALUES (x'${identityHex}', '${email.replace(/'/g, "''")}', '${code}', 0, ${expiresAtUs})`,
  });
  if (!res.ok) throw new Error(`Failed to store verification code: ${res.status}`);
}

async function fetchPendingCode(identityHex: string): Promise<PendingCode | null> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return null;
  const url = `${SPACETIMEDB_HTTP_URL}/v1/database/${MODULE_NAME}/sql`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SPACETIMEDB_TOKEN}`, "Content-Type": "text/plain" },
    body: `SELECT * FROM pending_verification WHERE identity = x'${identityHex}'`,
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0 || !Array.isArray(data[0].rows) || data[0].rows.length === 0) return null;
  const elements: Array<{ name: string }> = data[0].schema?.elements ?? [];
  const colIdx: Record<string, number> = {};
  for (let i = 0; i < elements.length; i++) colIdx[elements[i].name] = i;
  const row = data[0].rows[0];
  const expiresAtUs = BigInt(row[colIdx["expires_at"]]);
  return {
    email: String(row[colIdx["email"]]),
    code: String(row[colIdx["code"]]),
    attempts: Number(row[colIdx["attempts"]]),
    expiresAt: Number(expiresAtUs / 1000n),
  };
}

async function incrementPendingAttempts(identityHex: string): Promise<void> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return;
  const url = `${SPACETIMEDB_HTTP_URL}/v1/database/${MODULE_NAME}/sql`;
  await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SPACETIMEDB_TOKEN}`, "Content-Type": "text/plain" },
    body: `UPDATE pending_verification SET attempts = attempts + 1 WHERE identity = x'${identityHex}'`,
  });
}

async function deletePendingCode(identityHex: string): Promise<void> {
  if (!/^[0-9a-f]+$/i.test(identityHex)) return;
  const url = `${SPACETIMEDB_HTTP_URL}/v1/database/${MODULE_NAME}/sql`;
  await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${SPACETIMEDB_TOKEN}`, "Content-Type": "text/plain" },
    body: `DELETE FROM pending_verification WHERE identity = x'${identityHex}'`,
  });
}

/**
 * Vite plugin that adds API endpoints for the dev server.
 */
export default function apiPlugin(): Plugin {
  let serviceConn: DbConnection | null = null;

  function connectServiceAccount(): void {
    if (!SPACETIMEDB_TOKEN) return;
    DbConnection.builder()
      .withUri(SPACETIMEDB_URL)
      .withDatabaseName(MODULE_NAME)
      .withToken(SPACETIMEDB_TOKEN)
      .onConnect((conn) => {
        serviceConn = conn;
        conn.reducers.registerService({});
      })
      .onConnectError(() => {
        setTimeout(connectServiceAccount, 5000);
      })
      .onDisconnect(() => {
        serviceConn = null;
        setTimeout(connectServiceAccount, 5000);
      })
      .build();
  }

  function getIdentityFromToken(token: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timeout")), 10000);
      DbConnection.builder()
        .withUri(SPACETIMEDB_URL)
        .withDatabaseName(MODULE_NAME)
        .withToken(token)
        .onConnect((conn) => {
          clearTimeout(timeout);
          const id = conn.identity?.toHexString();
          if (id) resolve(id);
          else reject(new Error("Could not determine identity"));
        })
        .onConnectError((_conn, err) => {
          clearTimeout(timeout);
          reject(new Error(String(err)));
        })
        .build();
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async function fetchStoredTokenByEmail(email: string, excludeIdentity?: string): Promise<string | null> {
    const rows = await fetchEmailAccountRows(email);
    const exclude = excludeIdentity?.toLowerCase();

    for (const row of rows) {
      if (!row.token || row.token.length === 0) continue;
      if (exclude && row.identity === exclude) continue;

      try {
        const tokenIdentity = (await getIdentityFromToken(row.token)).toLowerCase();
        if (tokenIdentity !== row.identity) {
          continue;
        }
        return row.token;
      } catch {
        continue;
      }
    }

    return null;
  }

  return {
    name: "api-plugin",
    configureServer(server) {
      connectServiceAccount();

      // --- Send verification email ---
      server.middlewares.use("/api/send-verification-email", async (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(chunk as Buffer);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString());
        const email = body?.email;
        const token = body?.token;

        if (!email || typeof email !== "string" || !email.includes("@")) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid email" }));
          return;
        }

        if (!token || typeof token !== "string") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Authentication token required" }));
          return;
        }

        const apiKey = process.env.RESEND_API_KEY;
        const fromEmail = process.env.RESEND_FROM_EMAIL || "noreply@swarm.game";

        if (!apiKey) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "RESEND_API_KEY not configured" }));
          return;
        }

        const code = String(crypto.randomInt(100000, 1000000));

        try {
          const identity = await getIdentityFromToken(token);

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

          await storePendingCode(identity, email, code);

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true }));
        } catch (err: unknown) {
          console.error("Verification email error:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: "Failed to send verification email",
              details: err instanceof Error ? err.message : String(err),
            })
          );
        }
      });

      // --- Verify code ---
      server.middlewares.use("/api/verify-code", async (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(chunk as Buffer);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString());
        const code = body?.code;
        const token = body?.token;

        if (!code || typeof code !== "string" || code.length !== 6) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid code" }));
          return;
        }

        if (!token || typeof token !== "string") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Authentication token required" }));
          return;
        }

        try {
          const identity = await getIdentityFromToken(token);
          const pending = await fetchPendingCode(identity);

          if (!pending) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "No pending verification. Request a new code." }));
            return;
          }

          if (Date.now() > pending.expiresAt) {
            await deletePendingCode(identity);
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Code expired. Request a new code." }));
            return;
          }

          if (pending.attempts >= MAX_ATTEMPTS) {
            await deletePendingCode(identity);
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Too many attempts. Request a new code." }));
            return;
          }

          if (pending.code !== code) {
            await incrementPendingAttempts(identity);
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Invalid code" }));
            return;
          }

          if (!serviceConn) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Service unavailable. Try again later." }));
            return;
          }

          const currentIdentity = identity.toLowerCase();
          const emailAccounts = await fetchEmailAccountRows(pending.email);
          const otherAccounts = emailAccounts.filter((a) => a.identity !== currentIdentity);

          // Verify the email. When the email already belongs to another
          // account, verify_email creates an identity_link aliasing this
          // device to that primary account. This device keeps its own
          // identity but acts as the primary.
          await serviceConn.reducers.verifyEmail({ identityHex: identity, email: pending.email, token });
          await deletePendingCode(identity);

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true, linked: otherAccounts.length > 0 }));
        } catch (err: unknown) {
          console.error("Verify code error:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Verification failed" }));
        }
      });

      // --- Stripe: Create Checkout Session ---
      server.middlewares.use("/api/create-checkout-session", async (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        if (!stripe || !STRIPE_PRICE_ID) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Stripe not configured" }));
          return;
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(chunk as Buffer);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString());
        const token = body?.token;

        if (!token || typeof token !== "string") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Authentication token required" }));
          return;
        }

        try {
          const identityHex = await getIdentityFromToken(token);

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

          const origin = req.headers.origin || req.headers.referer?.replace(/\/$/, "") || "http://localhost:5173";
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

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ url: session.url }));
        } catch (err: unknown) {
          console.error("Create checkout session error:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Failed to create checkout session" }));
        }
      });

      // --- Stripe: Webhook ---
      server.middlewares.use("/api/stripe-webhook", async (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        if (!stripe || !STRIPE_WEBHOOK_SECRET) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Stripe not configured" }));
          return;
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(chunk as Buffer);
        }
        const rawBody = Buffer.concat(chunks);
        const sig = req.headers["stripe-signature"];

        if (!sig) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Missing stripe-signature header" }));
          return;
        }

        let event: Stripe.Event;
        try {
          event = stripe.webhooks.constructEvent(rawBody, sig, STRIPE_WEBHOOK_SECRET);
        } catch (err: unknown) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid signature" }));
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
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ received: true }));
        } catch (err) {
          console.error("Webhook handler error:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Webhook handler failed" }));
        }
      });

      // --- Stripe: Create Portal Session ---
      server.middlewares.use("/api/create-portal-session", async (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        if (!stripe) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Stripe not configured" }));
          return;
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(chunk as Buffer);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString());
        const token = body?.token;

        if (!token || typeof token !== "string") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Authentication token required" }));
          return;
        }

        try {
          const identityHex = await getIdentityFromToken(token);

          const existingCustomers = await stripe.customers.search({
            query: `metadata["identity_hex"]:"${identityHex}"`,
          });

          if (existingCustomers.data.length === 0) {
            res.writeHead(404, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "No subscription found" }));
            return;
          }

          const origin = req.headers.origin || req.headers.referer?.replace(/\/$/, "") || "http://localhost:5173";
          const portalSession = await stripe.billingPortal.sessions.create({
            customer: existingCustomers.data[0].id,
            return_url: origin,
          });

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ url: portalSession.url }));
        } catch (err: unknown) {
          console.error("Create portal session error:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Failed to create portal session" }));
        }
      });

      // --- Push: VAPID public key ---
      server.middlewares.use("/api/push/vapid-public-key", (_req, res) => {
        if (!VAPID_PUBLIC_KEY) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Push notifications not configured" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ key: VAPID_PUBLIC_KEY }));
      });

      // --- Push: Subscribe ---
      server.middlewares.use("/api/push/subscribe", async (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        if (!VAPID_PUBLIC_KEY) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Push notifications not configured" }));
          return;
        }
        if (!serviceConn) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Service unavailable" }));
          return;
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(chunk as Buffer);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString());
        const { token, subscription } = body;

        if (!token || typeof token !== "string") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Authentication token required" }));
          return;
        }
        if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid push subscription" }));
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
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true }));
        } catch (err) {
          console.error("Push subscribe error:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Failed to subscribe" }));
        }
      });

      // --- Push: Unsubscribe ---
      server.middlewares.use("/api/push/unsubscribe", async (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        if (!serviceConn) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Service unavailable" }));
          return;
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(chunk as Buffer);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString());
        const { token, endpoint } = body;

        if (!token || typeof token !== "string") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Authentication token required" }));
          return;
        }
        if (!endpoint || typeof endpoint !== "string") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Endpoint required" }));
          return;
        }

        try {
          const identityHex = await getIdentityFromToken(token);
          await serviceConn.reducers.unregisterPushSubscription({ identityHex, endpoint });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true }));
        } catch (err) {
          console.error("Push unsubscribe error:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Failed to unsubscribe" }));
        }
      });
    },
  };
}
