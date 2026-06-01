import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function globalTeardown() {
  const pidsFile = resolve(__dirname, ".e2e-pids.json");

  if (fs.existsSync(pidsFile)) {
    const pids = JSON.parse(fs.readFileSync(pidsFile, "utf-8"));

    if (pids.vite) {
      console.log("[e2e] Stopping Vite (pid:", pids.vite, ")");
      try {
        process.kill(pids.vite, "SIGTERM");
      } catch {
        // already dead
      }
    }

    if (pids.express) {
      console.log("[e2e] Stopping Express (pid:", pids.express, ")");
      try {
        process.kill(pids.express, "SIGTERM");
      } catch {
        // already dead
      }
    }

    if (pids.spacetimedb) {
      console.log("[e2e] Stopping SpacetimeDB (pid:", pids.spacetimedb, ")");
      try {
        process.kill(pids.spacetimedb, "SIGTERM");
      } catch {
        // already dead
      }
    }

    fs.unlinkSync(pidsFile);
  }

  // Remove the captured service token file.
  const tokenFile = resolve(__dirname, ".e2e-service-token");
  if (fs.existsSync(tokenFile)) {
    try {
      fs.unlinkSync(tokenFile);
    } catch {
      // ignore
    }
  }
}

export default globalTeardown;
