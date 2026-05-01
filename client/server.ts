import express from "express";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { config } from "dotenv";
import { Resend } from "resend";
import { DbConnection } from "./src/generated/index.js";
import httpProxy from "http-proxy";
import { createServer } from "http";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, "..", ".env") });

const PORT = parseInt(process.env.PORT || "8080", 10);
const SPACETIMEDB_URL = process.env.VITE_SPACETIMEDB_URL || "ws://localhost:3000";
const MODULE_NAME = process.env.VITE_MODULE_NAME || "swarm-mmo";
// Internal URL for proxying (HTTP, not WS) — used when SpacetimeDB is on private network
const SPACETIMEDB_INTERNAL_URL = process.env.SPACETIMEDB_INTERNAL_URL || SPACETIMEDB_URL.replace("wss://", "http://").replace("ws://", "http://");

function storeVerificationCode(token: string, email: string, code: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("SpacetimeDB connection timeout"));
    }, 10000);

    DbConnection.builder()
      .withUri(SPACETIMEDB_INTERNAL_URL)
      .withDatabaseName(MODULE_NAME)
      .withToken(token)
      .onConnect((_conn) => {
        _conn.reducers.requestMagicLink({ email, code });
        setTimeout(() => {
          clearTimeout(timeout);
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

const app = express();
app.use(express.json());

// API endpoint
app.post("/api/send-verification-email", async (req, res) => {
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

  const code = String(Math.floor(100000 + Math.random() * 900000));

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
