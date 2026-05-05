import { DbConnection } from "./generated";
import { GRID_UNIT } from "./constants";

const HEX_RE = /^[0-9a-f]+$/i;
function assertHex(value: string): string {
  if (!HEX_RE.test(value)) throw new Error("Invalid hex identity");
  return value;
}
function assertInt(value: number): number {
  if (!Number.isFinite(value)) throw new Error("Invalid numeric value for SQL");
  return Math.floor(value);
}

// In production with the proxy, connect to the same host the page was served from
const SPACETIMEDB_URL = import.meta.env.VITE_SPACETIMEDB_URL || 
  (typeof window !== "undefined" && window.location.protocol === "https:" 
    ? `wss://${window.location.host}` 
    : "ws://localhost:3000");
const MODULE_NAME = import.meta.env.VITE_MODULE_NAME || "swarm-mmo";
const TOKEN_KEY = "spacetimedb_token";

const CHUNK_SIZE = 64; // grid units per chunk — larger chunks = fewer subscription queries

let conn: DbConnection | null = null;
let onConnectedCb: ((c: DbConnection) => void) | null = null;
let onTokenInvalidCb: (() => void) | null = null;
let currentChunkKeys = new Set<string>();
let activeSubscriptionHandle: { unsubscribe(): void } | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 1000; // start at 1s, exponential backoff
const MAX_RECONNECT_DELAY = 30000;
let tokenRetryCount = 0;
const MAX_TOKEN_RETRIES = 3;

export function getConnection(): DbConnection | null {
  return conn;
}

export function hasToken(): boolean {
  return !!localStorage.getItem(TOKEN_KEY);
}

export function onConnected(cb: (c: DbConnection) => void) {
  onConnectedCb = cb;
  if (conn) cb(conn);
}

export function onTokenInvalid(cb: () => void) {
  onTokenInvalidCb = cb;
}

let connectedIdentity: string = "";

export function getConnectedIdentity(): string {
  return connectedIdentity;
}

export function connect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  const token = localStorage.getItem(TOKEN_KEY) || undefined;

  conn = DbConnection.builder()
    .withUri(SPACETIMEDB_URL)
    .withDatabaseName(MODULE_NAME)
    .withToken(token)
    .onConnect((_conn, identity, newToken) => {
      connectedIdentity = identity.toHexString();
      localStorage.setItem(TOKEN_KEY, newToken);
      reconnectDelay = 1000; // reset backoff on successful connect
      tokenRetryCount = 0; // reset token retry counter
      // Reset chunk state so viewport re-subscribes after reconnect
      currentChunkKeys = new Set<string>();
      activeSubscriptionHandle = null;
      // Initial subscription: leaderboard + automations (always global)
      const identityHex = assertHex(identity.toHexString());
      _conn.subscriptionBuilder()
        .onApplied(() => {
          if (onConnectedCb) onConnectedCb(_conn);
        })
        .subscribe([
          "SELECT * FROM player WHERE eliminated = false",
          `SELECT * FROM attack_automation WHERE owner_id = x'${identityHex}'`,
          `SELECT * FROM upgrade_automation WHERE owner_id = x'${identityHex}'`,
          `SELECT * FROM game_log WHERE player_id = x'${identityHex}'`,
        ]);
    })
    .onDisconnect(() => {
      console.warn("Disconnected from SpacetimeDB, reconnecting...");
      scheduleReconnect();
    })
    .onConnectError((_conn, err) => {
      console.error("Connection error:", err);
      // If token is invalid (e.g. from a different SpacetimeDB instance), clear it and retry
      // But retry a few times first in case the server is just restarting
      if (err.toString().includes("Failed to verify token")) {
        tokenRetryCount++;
        if (tokenRetryCount >= MAX_TOKEN_RETRIES) {
          localStorage.removeItem(TOKEN_KEY);
          tokenRetryCount = 0;
          if (onTokenInvalidCb) {
            onTokenInvalidCb();
          }
          // Reconnect with cleared token so user gets a fresh identity
          scheduleReconnect();
        } else {
          scheduleReconnect();
        }
      } else {
        scheduleReconnect();
      }
    })
    .build();
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
    connect();
  }, reconnectDelay);
}

/**
 * Update chunk subscriptions based on the current viewport.
 * Call this from the render loop when the camera changes.
 */
let lastSubCamX = NaN;
let lastSubCamY = NaN;
let lastSubZoom = NaN;

export function updateChunkSubscriptions(
  camX: number,
  camY: number,
  viewWidth: number,
  viewHeight: number,
  zoom: number
) {
  if (!conn) return;

  // Skip if camera hasn't moved enough to change chunk boundaries
  const chunkPixels = CHUNK_SIZE * GRID_UNIT;
  const moveDist = Math.abs(camX - lastSubCamX) + Math.abs(camY - lastSubCamY);
  const zoomChanged = zoom !== lastSubZoom;
  if (!zoomChanged && moveDist < chunkPixels * 0.25) return;
  lastSubCamX = camX;
  lastSubCamY = camY;
  lastSubZoom = zoom;

  const halfW = viewWidth / 2 / zoom;
  const halfH = viewHeight / 2 / zoom;

  // Viewport bounds in grid units (camera is in pixels)
  const left = (camX - halfW) / GRID_UNIT;
  const right = (camX + halfW) / GRID_UNIT;
  const top = (camY - halfH) / GRID_UNIT;
  const bottom = (camY + halfH) / GRID_UNIT;

  // Chunk indices with 1-chunk buffer
  const minCX = Math.floor(left / CHUNK_SIZE) - 1;
  const maxCX = Math.floor(right / CHUNK_SIZE) + 1;
  const minCY = Math.floor(top / CHUNK_SIZE) - 1;
  const maxCY = Math.floor(bottom / CHUNK_SIZE) + 1;

  const neededChunks = new Set<string>();
  for (let cx = minCX; cx <= maxCX; cx++) {
    for (let cy = minCY; cy <= maxCY; cy++) {
      neededChunks.add(`${cx},${cy}`);
    }
  }

  // Find new chunks to subscribe
  const toAdd: string[] = [];
  for (const key of neededChunks) {
    if (!currentChunkKeys.has(key)) {
      toAdd.push(key);
    }
  }

  if (toAdd.length === 0 && neededChunks.size === currentChunkKeys.size) return;

  // Build a single bounding-box query covering the entire viewport (uses btree index on position_x)
  const allChunks = [...neededChunks];
  let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;
  for (const key of allChunks) {
    const [cx, cy] = key.split(",").map(Number);
    const x0 = cx * CHUNK_SIZE;
    const y0 = cy * CHUNK_SIZE;
    gMinX = Math.min(gMinX, x0);
    gMaxX = Math.max(gMaxX, x0 + CHUNK_SIZE);
    gMinY = Math.min(gMinY, y0);
    gMaxY = Math.max(gMaxY, y0 + CHUNK_SIZE);
  }
  const sMinX = assertInt(gMinX);
  const sMaxX = assertInt(gMaxX);
  const sMinY = assertInt(gMinY);
  const sMaxY = assertInt(gMaxY);
  const queries = [
    // Planets in viewport
    `SELECT * FROM planet WHERE position_x >= ${sMinX} AND position_x < ${sMaxX} AND position_y >= ${sMinY} AND position_y < ${sMaxY}`,
    // Swarms with source in viewport
    `SELECT * FROM swarm WHERE source_x >= ${sMinX} AND source_x < ${sMaxX} AND source_y >= ${sMinY} AND source_y < ${sMaxY}`,
    // Swarms with target in viewport
    `SELECT * FROM swarm WHERE target_x >= ${sMinX} AND target_x < ${sMaxX} AND target_y >= ${sMinY} AND target_y < ${sMaxY}`,
    // Players (non-eliminated) with home in wider viewport area
    `SELECT * FROM player WHERE eliminated = false AND home_x >= ${sMinX - CHUNK_SIZE} AND home_x < ${sMaxX + CHUNK_SIZE} AND home_y >= ${sMinY - CHUNK_SIZE} AND home_y < ${sMaxY + CHUNK_SIZE}`,
  ];

  // Keep old subscription alive until new one has applied to avoid flickering
  const oldHandle = activeSubscriptionHandle;
  activeSubscriptionHandle = conn.subscriptionBuilder()
    .onApplied(() => {
      // New data is in — safe to drop the old subscription
      if (oldHandle) {
        try { oldHandle.unsubscribe(); } catch (_) { /* ignore */ }
      }
    })
    .onError((ctx) => {
      console.warn("Chunk subscription error:", ctx.event);
      activeSubscriptionHandle = null;
      // On error, still clean up old handle
      if (oldHandle) {
        try { oldHandle.unsubscribe(); } catch (_) { /* ignore */ }
      }
    })
    .subscribe(queries) as any;

  currentChunkKeys = neededChunks;
}
