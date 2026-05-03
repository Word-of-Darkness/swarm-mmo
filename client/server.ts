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

// Allowed origins for Stripe redirect URLs
const ALLOWED_ORIGINS = new Set([
  `http://localhost:${PORT}`,
  `http://localhost:5173`,
].filter(Boolean));

function getSafeOrigin(req: express.Request): string {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) return origin;
  // Derive origin from Host header (works behind reverse proxies like Railway)
  const host = req.headers.host;
  if (host) {
    // Ensure we always have a valid scheme
    if (host.includes("railway.app") || host.includes("swarm-mmo.com")) {
      return `https://${host}`;
    }
    const fwdProto = req.headers["x-forwarded-proto"];
    const proto = (Array.isArray(fwdProto) ? fwdProto[0] : fwdProto?.split(",")[0]?.trim()) || req.protocol || "https";
    return `${proto}://${host}`;
  }
  return `http://localhost:${PORT}`;
}

function storeVerificationCode(token: string, email: string, code: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("SpacetimeDB connection timeout"));
    }, 10000);

    let connection: DbConnection | null = null;
    connection = DbConnection.builder()
      .withUri(SPACETIMEDB_INTERNAL_URL)
      .withDatabaseName(MODULE_NAME)
      .withToken(token)
      .onConnect((_conn) => {
        _conn.reducers.requestMagicLink({ email, code });
        setTimeout(() => {
          clearTimeout(timeout);
          _conn.disconnect();
          resolve();
        }, 500);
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
      conn.reducers.registerService({});
      console.log("Service account connected to SpacetimeDB");
    })
    .onConnectError((_conn, err) => {
      console.error("Service account connection failed:", err);
      // Retry after 5 seconds
      setTimeout(connectServiceAccount, 5000);
    })
    .onDisconnect(() => {
      serviceConn = null;
      console.warn("Service account disconnected, reconnecting...");
      setTimeout(connectServiceAccount, 5000);
    })
    .build();
}

connectServiceAccount();

/** Get the identity hex string for a user by connecting with their token */
function getIdentityFromToken(token: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("SpacetimeDB connection timeout"));
    }, 10000);

    DbConnection.builder()
      .withUri(SPACETIMEDB_INTERNAL_URL)
      .withDatabaseName(MODULE_NAME)
      .withToken(token)
      .onConnect((conn) => {
        clearTimeout(timeout);
        const id = conn.identity?.toHexString();
        conn.disconnect();
        if (id && /^[0-9a-f]+$/i.test(id)) {
          resolve(id);
        } else {
          reject(new Error("Could not determine identity"));
        }
      })
      .onConnectError((_conn, err) => {
        clearTimeout(timeout);
        reject(new Error(String(err)));
      })
      .build();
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
  contentSecurityPolicy: false, // CSP would break inline styles; enable later with proper policy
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

    await storeVerificationCode(token, email, code);

    res.json({ success: true });
  } catch (err: unknown) {
    console.error("Verification email error:", err);
    res.status(500).json({
      error: "Failed to send verification email",
    });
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

// Serve static Vite build
app.use(express.static(resolve(__dirname, "dist")));

// WebSocket proxy — only allow safe SpacetimeDB routes
const proxy = httpProxy.createProxyServer({ ws: true, changeOrigin: true });

proxy.on("error", (err, _req, res) => {
  console.error("Proxy error:", err.message);
  if (res && "writeHead" in res) {
    (res as import("http").ServerResponse).writeHead(502, { "Content-Type": "text/plain" });
    (res as import("http").ServerResponse).end("Bad Gateway");
  }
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

// Only proxy WebSocket upgrades for allowed paths
server.on("upgrade", (req, socket, head) => {
  const url = req.url || "";
  // Allow: /v1/database/<name>/subscribe (client WebSocket)
  // Allow: /v1/identity (required by TS SDK)
  const isSubscribe = /^\/v1\/database\/[^/]+\/subscribe/.test(url);
  const isIdentity = url.startsWith("/v1/identity");
  if (isSubscribe || isIdentity) {
    proxy.ws(req, socket, head, { target: SPACETIMEDB_INTERNAL_URL });
  } else {
    socket.destroy();
  }
});

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Proxying SpacetimeDB at ${SPACETIMEDB_INTERNAL_URL}`);
});
