// Server-rendered /leaderboard, built from live game data via the SpacetimeDB SQL
// endpoint and cached briefly so crawlers don't hammer the DB. Ranking is delegated
// to the pure functions in ../leaderboard so the page and the in-game panel stay in
// sync. Imported only by the Express server (config is injected, not read from env).
import express from "express";
import { renderPage, escapeHtml } from "./layout.js";
import { playLink } from "./components.js";
import {
  rankPlayers,
  rankClans,
  type RankPlayerInput,
  type RankClanInput,
  type RankMemberInput,
} from "../leaderboard.js";

const TOP_N = 100;

export interface LeaderboardConfig {
  /** http(s):// base URL of the SpacetimeDB instance (SQL is POSTed here). */
  internalUrl: string;
  /** SpacetimeDB module/database name. */
  moduleName: string;
  /** Service bearer token with read access. */
  serviceToken: string;
  /** Cache TTL in ms (default 5 min). */
  ttlMs?: number;
  /** Per-query deadline in ms (default 5 s). */
  timeoutMs?: number;
}

/** Normalize a SpacetimeDB Identity cell (hex string or `[hex]`) to lowercase hex. */
function toHex(value: unknown): string | null {
  if (typeof value === "string") return value.replace(/^0x/i, "").toLowerCase();
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === "string") {
    return String(value[0]).replace(/^0x/i, "").toLowerCase();
  }
  return null;
}

/** Coerce a numeric cell (number or precision-preserving string) to a number. */
function toNum(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value) || 0;
  if (Array.isArray(value) && value.length === 1) return toNum(value[0]);
  return 0;
}

/** Coerce a boolean cell (SpacetimeDB emits true/false; be lenient anyway). */
function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === "true";
}

/** Map a SpacetimeDB SQL response into column-keyed row objects. */
function decodeRows(data: unknown): Record<string, unknown>[] {
  if (!Array.isArray(data) || data.length === 0) return [];
  const first = data[0] as { schema?: { elements?: Array<{ name: unknown }> }; rows?: unknown[] };
  if (!Array.isArray(first.rows)) return [];

  const elements = first.schema?.elements ?? [];
  const cols: string[] = elements.map((e) => {
    const n = e.name;
    return typeof n === "object" && n !== null && "some" in n
      ? String((n as { some: unknown }).some)
      : String(n);
  });

  const out: Record<string, unknown>[] = [];
  for (const row of first.rows) {
    if (!Array.isArray(row)) {
      if (row && typeof row === "object") out.push(row as Record<string, unknown>);
      continue;
    }
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i];
    out.push(obj);
  }
  return out;
}

export function createLeaderboardRouter(config: LeaderboardConfig): express.Router {
  const router = express.Router();
  const sqlUrl = `${config.internalUrl}/v1/database/${config.moduleName}/sql`;
  const ttlMs = config.ttlMs ?? 5 * 60 * 1000;
  let cache: { html: string; expires: number } | null = null;

  async function query(sql: string): Promise<Record<string, unknown>[]> {
    const res = await fetch(sqlUrl, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${config.serviceToken}`,
        "Content-Type": "text/plain",
      },
      body: sql,
      // Bounded so a stalled DB can't pile up sockets behind the cache miss.
      signal: AbortSignal.timeout(config.timeoutMs ?? 5000),
    });
    if (!res.ok) throw new Error(`SQL ${res.status} ${res.statusText}`);
    return decodeRows(await res.json());
  }

  async function buildHtml(): Promise<string> {
    const [playerRows, clanRows, memberRows] = await Promise.all([
      query("SELECT identity, username, total_energy, eliminated FROM player WHERE eliminated = false"),
      query("SELECT clan_id, name FROM clan"),
      query("SELECT clan_id, player_id FROM clan_member"),
    ]);

    const players: RankPlayerInput[] = playerRows
      .map((r) => {
        const identity = toHex(r.identity);
        return identity
          ? {
              identity,
              username: typeof r.username === "string" ? r.username : "",
              totalEnergy: toNum(r.total_energy),
              eliminated: toBool(r.eliminated),
            }
          : null;
      })
      .filter((p): p is RankPlayerInput => p !== null);

    const clans: RankClanInput[] = clanRows.map((r) => ({
      id: toNum(r.clan_id),
      name: typeof r.name === "string" ? r.name : "",
    }));

    const members: RankMemberInput[] = memberRows
      .map((r) => {
        const playerId = toHex(r.player_id);
        return playerId ? { clanId: toNum(r.clan_id), playerId } : null;
      })
      .filter((m): m is RankMemberInput => m !== null);

    const rankedPlayers = rankPlayers(players, clans, members).slice(0, TOP_N);
    const rankedClans = rankClans(players, clans, members).slice(0, TOP_N);
    return renderBody(rankedPlayers, rankedClans);
  }

  router.get("/leaderboard", async (_req, res) => {
    const now = Date.now();
    if (cache && cache.expires > now) {
      res.type("html").send(cache.html);
      return;
    }
    try {
      const html = await buildHtml();
      cache = { html, expires: now + ttlMs };
      res.type("html").send(html);
    } catch (err) {
      console.error("Leaderboard render failed:", err instanceof Error ? err.message : err);
      // Never 500 for a crawler — serve a valid page with an updating notice, and
      // briefly cache it so a DB blip doesn't turn into a fetch storm.
      const html = renderBody([], [], true);
      cache = { html, expires: now + 30 * 1000 };
      res.type("html").send(html);
    }
  });

  return router;
}

function renderBody(
  players: Array<{ username: string; energy: number; clanName: string | null }>,
  clans: Array<{ name: string; members: number; energy: number }>,
  updating = false,
): string {
  const notice = updating
    ? `<p class="muted">Live standings are updating &mdash; check back in a moment.</p>`
    : "";

  const playerRows =
    players
      .map((p, i) => {
        const clan = p.clanName ? `<span class="muted">[${escapeHtml(p.clanName)}]</span> ` : "";
        return `<tr><td class="rank">${i + 1}</td><td>${clan}${escapeHtml(p.username)}</td><td class="num">${p.energy.toLocaleString("en-US")}</td></tr>`;
      })
      .join("\n") ||
    `<tr><td colspan="3" class="muted">No players yet.</td></tr>`;

  const clanRows =
    clans
      .map(
        (c, i) =>
          `<tr><td class="rank">${i + 1}</td><td>${escapeHtml(c.name)}</td><td class="num">${c.members.toLocaleString("en-US")}</td><td class="num">${c.energy.toLocaleString("en-US")}</td></tr>`,
      )
      .join("\n") || `<tr><td colspan="4" class="muted">No clans yet.</td></tr>`;

  const body = `
<h1>Swarm MMO Leaderboard</h1>
<p class="lead">The top commanders and clans in Swarm MMO, ranked by lifetime energy earned.</p>
<p>Rankings update continuously as players capture suns, win galaxies, and grow their empires. Think you can crack the top 100? ${playLink({ label: "Play now", variant: "cta" })}</p>
${notice}
<h2>Top Players</h2>
<table>
<thead><tr><th class="rank">#</th><th>Player</th><th class="num">Energy</th></tr></thead>
<tbody>
${playerRows}
</tbody>
</table>
<h2>Top Clans</h2>
<table>
<thead><tr><th class="rank">#</th><th>Clan</th><th class="num">Members</th><th class="num">Energy</th></tr></thead>
<tbody>
${clanRows}
</tbody>
</table>
<p class="muted">New here? Read the <a href="/wiki">Swarm MMO Wiki</a> to learn how energy, suns, and black holes work.</p>`;

  return renderPage({
    title: "Leaderboard — Swarm MMO",
    description:
      "Live Swarm MMO leaderboard: the top players and clans ranked by lifetime energy in this free browser-based space strategy MMO.",
    canonicalPath: "/leaderboard",
    bodyHtml: body,
  });
}
