import type { Plugin } from "vite";
import { resolve } from "path";
import { config } from "dotenv";
import { Resend } from "resend";

config({ path: resolve(__dirname, "..", ".env") });

/**
 * Vite plugin that adds a POST /api/send-verification-email endpoint.
 * Generates a 6-digit code, sends it via Resend, and returns the code
 * so the client can pass it to the SpacetimeDB reducer.
 *
 * Requires RESEND_API_KEY and RESEND_FROM_EMAIL env vars.
 */
export default function apiPlugin(): Plugin {
  return {
    name: "api-send-verification-email",
    configureServer(server) {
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

        if (!email || typeof email !== "string" || !email.includes("@")) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid email" }));
          return;
        }

        const apiKey = process.env.RESEND_API_KEY;
        const fromEmail = process.env.RESEND_FROM_EMAIL || "noreply@swarm.game";

        if (!apiKey) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "RESEND_API_KEY not configured" }));
          return;
        }

        // Generate 6-digit code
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

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code }));
        } catch (err: unknown) {
          console.error("Resend error:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: "Failed to send email",
              details: err instanceof Error ? err.message : String(err),
            })
          );
        }
      });
    },
  };
}
