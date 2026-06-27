export const GRID_UNIT = 120;
// Galaxy disk radius in grid units (mirror of server-side GALAXY_RADIUS). Used to
// scale swarm speed by the source's distance from center (core slow, rim fast).
export const GALAXY_RADIUS = 256;
export const BG_COLOR = "#08080f";
export const GRID_COLOR = "#1a1a30";
export const CYAN = "#00e5ff";
export const PINK = "#ff2d78";
export const NEUTRAL_COLOR = "#33334e";
export const NEUTRAL_RING = "#5c5c8c";
export const NEUTRAL_TEXT = "#7878b8";
export const TEXT_COLOR = "#c0c0d0";
export const FONT_FAMILY = "'Helvetica Neue', sans-serif";

// Strategic-map relation palette (self / ally / enemy). Shared by entity squares
// and movement lines so the colors stay in sync.
export const STRATEGIC_SELF_COLOR = "#3388ff";
export const STRATEGIC_ALLY_COLOR = "#33ff88";
export const STRATEGIC_ENEMY_COLOR = "#ff3333";

export type StrategicRelation = "self" | "ally" | "enemy";

export function strategicColor(relation: StrategicRelation): string {
  switch (relation) {
    case "self":
      return STRATEGIC_SELF_COLOR;
    case "ally":
      return STRATEGIC_ALLY_COLOR;
    case "enemy":
      return STRATEGIC_ENEMY_COLOR;
  }
}

export function hueToColor(hue: number): string {
  return `hsl(${hue}, 80%, 60%)`;
}

// Log type constants (must match server-side LOG_TYPE_* values)
export const LOG_TYPE_ATTACKED = "attacked";
export const LOG_TYPE_CONQUERED = "conquered";
export const LOG_TYPE_LOST = "lost";
export const LOG_TYPE_CLAN_INVITE = "clan_invite";
export const LOG_TYPE_CLAN_JOINED = "clan_joined";
export const LOG_TYPE_CLAN_KICKED = "clan_kicked";
export const LOG_TYPE_SUPPORTED = "supported";
export const LOG_TYPE_SUN_ATTACKED = "sun_attacked";
export const LOG_TYPE_SUN_CONQUERED = "sun_conquered";
export const LOG_TYPE_SUN_LOST = "sun_lost";
export const LOG_TYPE_SUN_SUPPORTED = "sun_supported";
export const LOG_TYPE_INCOMING = "incoming";
export const LOG_TYPE_SUN_INCOMING = "sun_incoming";

export const MAX_LEVEL = 10;

// Ordinary probes consumed per super-probe when a planet swarm attacks a sun
// (mirror of server SUPERPROBE_COST). A sun attack must field at least one.
export const SUPERPROBE_COST = 1000;

const MIN_PLANET_RADIUS = 12;
const MAX_PLANET_RADIUS = 40;

export function radiusForLevel(level: number): number {
  if (level <= 1 || MAX_LEVEL <= 1) return MIN_PLANET_RADIUS;
  const progress = (Math.min(level, MAX_LEVEL) - 1) / (MAX_LEVEL - 1);
  return MIN_PLANET_RADIUS + progress * (MAX_PLANET_RADIUS - MIN_PLANET_RADIUS);
}

// Probes produced per minute (base speed) for a planet of this level: level L
// makes L probes/min. There is no capacity — counts grow without bound. Mirror of
// server `production_per_tick`.
export function productionPerTick(level: number): number {
  if (level <= 0) return 0;
  return level;
}

// Probes required to upgrade a planet FROM `level` to the next: 100·L². Mirror of
// server `upgrade_cost`.
export function upgradeCost(level: number): number {
  return 100 * level * level;
}

// Void (shrinking-zone endgame) render colors.
export const VOID_RING_COLOR = "#ff2d2d";
export const VOID_FILL_COLOR = "rgba(120, 0, 0, 0.32)";

/** Format a future duration (ms remaining) as a short countdown like "2d 3h",
 * "5h 12m", "8m 30s", or "12s". Clamps to "0s" once elapsed. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

/** Format a past timestamp (ms since epoch) as a short relative string. */
export function formatTimeAgo(ms: number): string {
  const now = Date.now();
  const diff = Math.max(0, now - ms);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
