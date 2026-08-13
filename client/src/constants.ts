export const GRID_UNIT = 120;
// Galaxy disk radius in grid units (mirror of server-side GALAXY_RADIUS). Used to
// scale swarm speed by the source's distance from center (core slow, rim fast).
export const GALAXY_RADIUS = 256;
// New players spawn only within the outer spawn ring: beyond this fraction of the radius
// (mirror of server-side GALAXY_SPAWN_MIN_RADIUS_FRAC). This is also where neutral-planet
// probe counts start ramping toward the core. Swarm-speed scaling is flat across this outer
// band and only ramps within it (see `core_proximity`). frac = 1/√2 makes the ring exactly
// half the disk area: 1 − frac² = ½.
export const GALAXY_SPAWN_MIN_RADIUS_FRAC = Math.SQRT1_2;
// Camera zoom limits and the thresholds between the map's levels of detail, ordered
// from closest to furthest out:
//
//   MAX_ZOOM ............ 5       closest
//   COSMETIC_LOD_ZOOM ... 0.4     below it, per-body cosmetic skins stop drawing
//   PLANET_GAUGE_LOD .... 0.33    below it, the planet level gauge stops drawing
//   ZOOMED_OUT_GRID ..... 0.12    below it, the minimap: bodies become squares
//   GALAXY_VIEW_ZOOM .... 0.03    below it, the galaxy-cluster view: no planets
//   GALAXY_DISK_ZOOM .... 0.002   below it, the galaxy-disk view: one disk per galaxy
//   MIN_ZOOM ............ 0.0002  furthest out
//
// Each threshold implies the ones above it. GALAXY_VIEW_ZOOM and GALAXY_DISK_ZOOM are
// shared by the renderer (GameCanvas) and the subscription logic (db.ts) so the two stay
// in lock-step: what is not drawn at a level is not streamed either.
export const MIN_ZOOM = 0.0002;
export const MAX_ZOOM = 5;
export const ZOOMED_OUT_GRID_THRESHOLD = 0.12;
// Galaxy-cluster view: the whole world of galaxies is visible at once, so planets (far
// too many and sub-pixel at this scale) are neither drawn nor streamed — only suns and
// black holes are.
export const GALAXY_VIEW_ZOOM = 0.03;
// Galaxy-disk view: a galaxy is 512 grid units across, which at this zoom is about 120
// screen pixels, and the ~9 px between neighbouring suns is close enough to their 3 px
// floor that the cluster stops reading as separate dots. Below it each galaxy draws as a
// single filled disk coloured by whoever holds its black hole, over the background grid,
// and nothing streams at all.
//
// Set from the point the cluster stops resolving, not from the point the galaxy stops
// being large: at 0.005 a galaxy was still 300 px wide with 23 px between suns, so the
// disk replaced a cluster that was perfectly legible, and it did so while barely two
// galaxies fitted on screen.
export const GALAXY_DISK_ZOOM = 0.002;
// A border toll of 100: nothing crosses into that galaxy at any payload, and every floor
// below stops existing. Mirror of the server's `cross_galaxy_loss_pct` upper end, which a
// galaxy reaches either when nobody owns anything in it, or while it is still within its
// grace period (see `GALAXY_GRACE_PERIOD_MS` below) regardless of how much is claimed.
//
// The tolls themselves are NOT mirrored here — unlike every other balance number in this
// file. Each galaxy carries its own on `galaxy.crossLossPct`, computed server-side from
// how much of it is claimed; `crossLossPctFor` in gameLogic.ts is how the client reads it.
export const UNREACHABLE_LOSS_PCT = 100;
// The two anchors of the server's border-toll curve, and the claimed% → lost% rows the
// wiki quotes from it. Documentation only: nothing in the game reads these, because a
// launch reads the target galaxy's resolved toll off `galaxy.crossLossPct`. They exist so
// the prose can state the rule with numbers, and `borderToll.parity.test.ts` pins them
// against shared/border-toll.json, which the server generates from the curve itself.
export const CROSS_GALAXY_LOSS_ANCHOR_OWNED_PCT = 50;
export const CROSS_GALAXY_LOSS_ANCHOR_PCT = 90;
export const BORDER_TOLL_ROWS: ReadonlyArray<{ ownedPct: number; lossPct: number }> = [
  { ownedPct: 0, lossPct: 100 },
  { ownedPct: 10, lossPct: 99 },
  { ownedPct: 25, lossPct: 99 },
  { ownedPct: 50, lossPct: 90 },
  { ownedPct: 75, lossPct: 61 },
  { ownedPct: 90, lossPct: 29 },
  { ownedPct: 100, lossPct: 0 },
];
// Mirror of the server's GALAXY_GRACE_PERIOD_MS: how long a galaxy is unreachable
// (UNREACHABLE_LOSS_PCT) after `galaxy.createdAt`, before the border-toll curve above
// applies. Used to render the countdown on the black hole, the drag ring, and the
// zoomed-out disk view.
export const GALAXY_GRACE_PERIOD_MS = 5 * 24 * 60 * 60 * 1000;
export const BG_COLOR = "#08080f";
export const GRID_COLOR = "#1a1a30";
export const CYAN = "#00e5ff";
export const PINK = "#ff2d78";
export const NEUTRAL_COLOR = "#33334e";
export const NEUTRAL_RING = "#5c5c8c";
export const NEUTRAL_TEXT = "#7878b8";
export const TEXT_COLOR = "#c0c0d0";
export const FONT_FAMILY = "'Helvetica Neue', sans-serif";

// The floating surface over the map: the radial-menu caption, the selection readout,
// the quest panel and the toast are all this one thing. `drawOverlayBlock` in
// GameCanvas is its canvas twin and draws the same values. Secondary text on a
// surface is TEXT_COLOR; there is no third level.
export const SURFACE_BG = "rgba(8, 8, 15, 0.82)";
export const SURFACE_BORDER = "rgba(255, 255, 255, 0.15)";
export const SURFACE_RADIUS = 6;
export const SURFACE_TEXT = "#e8e8f2";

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

/**
 * The same colour at a given alpha, for the few places that need a translucent stop
 * inside a gradient rather than a globalAlpha over a solid fill.
 *
 * Player colours are hsl() strings from hueToColor and the fixed ones are #rrggbb, so
 * both forms are handled; anything else is returned unchanged, which degrades to a
 * fully opaque stop rather than an invalid colour the canvas would ignore.
 */
export function withAlpha(color: string, alpha: number): string {
  const hsl = /^hsl\(\s*([\d.]+)[,\s]+([\d.]+)%[,\s]+([\d.]+)%\s*\)$/.exec(color);
  if (hsl) return `hsla(${hsl[1]}, ${hsl[2]}%, ${hsl[3]}%, ${alpha})`;
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  return color;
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
export const LOG_TYPE_BH_ATTACKED = "bh_attacked";
export const LOG_TYPE_BH_CONQUERED = "bh_conquered";
export const LOG_TYPE_BH_LOST = "bh_lost";
export const LOG_TYPE_BH_SUPPORTED = "bh_supported";
export const LOG_TYPE_BH_INCOMING = "bh_incoming";
export const LOG_TYPE_COMMAND = "command";
export const LOG_TYPE_METEORITE = "meteorite";
export const LOG_TYPE_REFERRAL = "referral";
/**
 * How many log rows the server keeps per player before pruning the oldest. Mirror of
 * MAX_LOGS_PER_PLAYER in server/spacetimedb/src/lib.rs, and like
 * METEORITE_SPAWN_INTERVAL_MS below it drives no client behaviour: it exists so the wiki
 * can quote the cap through `balance()` instead of hand-typing it in five languages.
 */
export const MAX_LOGS_PER_PLAYER = 50;

// Meteorites: temporary planets that pay whoever holds them when they expire.
// Mirrors of the server constants of the same names. METEORITE_LIFETIME_MS is only
// used to scale the countdown ring — the server's `expires_at` is the real deadline —
// and METEORITE_SPAWN_INTERVAL_MS only so the wiki can quote the cadence through
// `balance()`. Neither drives any client behaviour.
export const METEORITE_REWARD_CREDITS = 1;
export const METEORITE_LIFETIME_MS = 60 * 60 * 1000;
export const METEORITE_SPAWN_INTERVAL_MS = 20 * 60 * 1000;
export const METEORITE_COLOR = "#ffb648";

// Tutorial quests. Completion lives in the server's `player_quest` table; the kinds below
// mirror the server `QUEST_*` constants and are matched on `quest_kind`.
export const QUEST_REWARD_CREDITS = 10;
export const QUEST_CONQUER_PLANET = 0;
export const QUEST_UPGRADE_PLANET = 1;
export const QUEST_CONQUER_SUN = 2;

/**
 * Where the game lives. "/" is the server-rendered landing page, so the SPA is served
 * from here, and a load at this path means the visitor already pressed Play (see
 * App.tsx). Shared with the server-rendered pages through src/ssr/site.ts.
 */
export const PLAY_PATH = "/play";

// Referral links: share `/?ref=<code>`, get paid when an invited player reaches
// REFERRAL_QUALIFY_TOTAL_ENERGY lifetime energy. Mirrors of the server constants of the
// same names.
export const REFERRAL_REWARD_CREDITS = 100;
export const REFERRAL_QUALIFY_TOTAL_ENERGY = 1000;
export const REFERRAL_CODE_LEN = 6;
/** localStorage key holding a captured `?ref=` code until the guest account is created. */
export const REFERRAL_CODE_KEY = "swarm_referral_code";

/**
 * localStorage key holding `"1"` once the player has turned the load-time tip off.
 *
 * Absent means tips are on, so a first-time visitor gets one without anything having been
 * written. Exported rather than module-local to `tips.ts` because the Playwright helper
 * seeds it to keep the modal out of every other spec's way.
 */
export const TIPS_HIDDEN_KEY = "swarm_tips_hidden";

/**
 * Mirror of the server `sanitize_referral_code`. Same alphabet
 * (REFERRAL_CODE_ALPHABET, no I/O/0/1), same length, same case-insensitivity.
 *
 * Used to drop junk before it reaches localStorage. The server re-validates, so being
 * wrong here only costs a wasted round trip, never a bad attribution.
 */
export function isValidReferralCode(code: string): boolean {
  const c = code.trim().toUpperCase();
  // Length checked against the constant rather than baked into the pattern, so raising
  // REFERRAL_CODE_LEN cannot leave this silently rejecting every new code.
  return c.length === REFERRAL_CODE_LEN && /^[A-HJ-NP-Z2-9]+$/.test(c);
}

/** The link a player shares. Mirrors the `?ref=` param read in App.tsx. */
export function referralLink(origin: string, code: string): string {
  return `${origin}/?ref=${code}`;
}

// Credits per Command Center period, and the days each purchase grants (mirrors of
// server COMMAND_CENTER_COST_CREDITS / COMMAND_CENTER_PERIOD_DAYS). Renewing before
// expiry extends the period rather than restarting it.
export const COMMAND_CENTER_COST_CREDITS = 100;
export const COMMAND_CENTER_PERIOD_DAYS = 30;
// Feature id for the Command Center in `feature_subscription`
// (mirror of server FEATURE_COMMAND_CENTER).
export const FEATURE_COMMAND_CENTER = 1;

export const MAX_LEVEL = 10;

// Grid units around a sun in which its owner's (and their clan's) tech bonuses apply.
// Mirror of server SUN_RADIUS. Every "is this body near a friendly sun" test measures
// against this one value — it used to be declared separately in three modules.
export const SUN_RADIUS = 8;

// Ordinary probes consumed per super-probe when a planet swarm attacks a sun
// (mirror of server SUPERPROBE_COST). A sun attack must field at least one.
export const SUPERPROBE_COST = 100;

/**
 * Probes one super-probe costs at `level` of the Conversion tech: 0.5% off per level, so
 * 50 at level 100. Never below one probe. Mirror of server `superprobe_cost_at_conversion`.
 *
 * Only applies when the swarm launches from inside a friendly sun's radius, like every
 * other tech bonus — callers decide that; this only prices the level.
 */
export function superProbeCostAtConversion(level: number): number {
  const l = Math.min(Math.max(level, 0), MAX_UPGRADE_LEVEL);
  return Math.max(1, Math.round(SUPERPROBE_COST * (1 - 0.005 * l)));
}

// Super-probes consumed per megaprobe when a sun swarm attacks a black hole
// (mirror of server MEGAPROBE_COST). A black-hole attack must field at least one.
export const MEGAPROBE_COST = 100;

// Lowest attack-automation threshold for a tier-up relay before the cross-galaxy
// correction below (mirror of server TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN/MAX).
export const TIERED_THRESHOLD_MIN = 100;
export const TIERED_THRESHOLD_MAX = 10000;
// Super-probe garrison at which an automated sun relaunches at its target sun (mirror of
// server SUN_ATTACK_AUTO_THRESHOLD). A sun→sun relay converts nothing, so one super-probe
// is a whole unit and it fires as soon as it has one; the border correction on top of this
// lives in `relayThresholdRange`.
export const SUN_ATTACK_AUTO_THRESHOLD = 1;
// Threshold range for a planet→planet attack automation, which converts nothing (mirrors
// of server ATTACK_AUTOMATION_THRESHOLD_MIN/MAX). Equal to the tiered pair above today,
// and kept separate for exactly that reason: the server checks a different constant for
// each, so collapsing them here would hide the day one of them is retuned.
export const ATTACK_THRESHOLD_MIN = 100;
export const ATTACK_THRESHOLD_MAX = 10000;

/**
 * The smallest payload a source must field for at least ONE unit to survive the border
 * AND convert, given a tier-up conversion costing `unitCost` per unit.
 *
 * Within a galaxy (`lossPct` 0) that is just `unitCost`. Across a border the toll is taken
 * at launch and the conversion floors on arrival, so the two compound: `unitCost` probes
 * crossing a 90% border arrive as a tenth of `unitCost`, which converts to zero and is
 * lost outright. Rounds up, so the floor is never one probe short.
 *
 * `null` at UNREACHABLE_LOSS_PCT: nothing arrives at any payload, so there is no floor.
 *
 * Mirror of server `min_payload_for`.
 */
export function minPayloadFor(unitCost: number, lossPct: number): number | null {
  if (lossPct <= 0) return unitCost;
  if (lossPct >= UNREACHABLE_LOSS_PCT) return null;
  return Math.ceil((unitCost * 100) / (100 - lossPct));
}

/**
 * The lowest legal threshold for a tier-up attack automation. An automation drains its
 * source in full on every firing, so a threshold below the payload floor burns the whole
 * output on a timer and delivers nothing. Mirror of server `tiered_threshold_floor`.
 */
export function tieredThresholdFloor(unitCost: number, lossPct: number): number | null {
  const floor = minPayloadFor(unitCost, lossPct);
  return floor === null ? null : Math.max(TIERED_THRESHOLD_MIN, floor);
}

// Megaprobes the black hole's owner needs before they may collapse it
// (mirror of server BLACK_HOLE_COLLAPSE_THRESHOLD).
export const BLACK_HOLE_COLLAPSE_THRESHOLD = 1000;

// Percent of a galaxy's suns the collapser (or a clan ally) must hold before its black
// hole may be collapsed (mirror of server COLLAPSE_SUN_CONTROL_PCT). 100 = every sun.
// Unowned/neutral suns never count as held. Integer percent, matching the server, so
// the two agree exactly.
export const COLLAPSE_SUN_CONTROL_PCT = 100;

// Credits paid for a collapse, on top of the prestige level
// (mirror of server COLLAPSE_REWARD_CREDITS).
export const COLLAPSE_REWARD_CREDITS = 100;

/** Friendly suns needed to collapse a galaxy holding `totalSuns` suns, rounded up.
 *  Mirror of server `collapse_required_friendly_suns`. */
export function requiredFriendlySuns(totalSuns: number): number {
  return Math.ceil((totalSuns * COLLAPSE_SUN_CONTROL_PCT) / 100);
}

/**
 * Whether holding `friendly` of a galaxy's `total` suns clears the collapse requirement.
 * The one gate every client-side collapse indicator goes through.
 *
 * `total === 0` is refused rather than trivially satisfied, which is the part that has no
 * server counterpart. `count_galaxy_sun_control` always sees every sun row; a client counts
 * only what it has subscribed, so a galaxy whose suns have not streamed in yet reports 0 and
 * `requiredFriendlySuns(0)` is 0 — the gate would open on an empty cache and the server would
 * reject the click. See "a partial sun cache can open the collapse gate early" in
 * gameLogic.test.ts, and `updateGalaxySunSubscription` in db.ts for the subscription that
 * fills the count in.
 *
 * The cost is that a galaxy which genuinely holds no suns reads as un-collapsible here while
 * the server would allow it. Generation always places suns, so that galaxy does not exist.
 */
export function sunControlMet(friendly: number, total: number): boolean {
  return total > 0 && friendly >= requiredFriendlySuns(total);
}

/** Energy an owned sun grants its owner per production tick: 1 plus one per galaxy the
 *  owner has collapsed. This is the whole prestige reward — collapsing grants no energy
 *  directly. Mirror of server `sun_energy_per_tick`. */
export function sunEnergyPerTick(collapseCount: number): number {
  return 1 + collapseCount;
}

// Tech upgrade ceiling and base price (mirrors of server MAX_UPGRADE_LEVEL /
// UPGRADE_COST_PER_LEVEL).
export const MAX_UPGRADE_LEVEL = 100;
export const UPGRADE_COST_PER_LEVEL = 100;

/** Energy to buy the tech step FROM `level` to `level + 1`: 100·(L+1)² — 100, 400, 900,
 *  1600, … Mirror of server `tech_step_cost_quadratic`.
 *
 *  NOT `upgradeCost` above, which is the PLANET probe curve 100·L². The two produce the
 *  same sequence but are indexed one level apart and are denominated differently
 *  (energy vs probes), so importing the wrong one silently yields plausible numbers.
 *
 *  The server keeps the old linear curve live until the re-pricing migration runs, and
 *  the client cannot see that (private) marker. Mirroring only the quadratic curve is
 *  deliberate: during the brief gap the panel over-states the price, which disables a
 *  button the server would have allowed — the safe direction to be wrong in. */
export function techStepCost(level: number): number {
  const n = Math.min(level, MAX_UPGRADE_LEVEL) + 1;
  return UPGRADE_COST_PER_LEVEL * n * n;
}

/** Total energy spent reaching `level` from 0: 100·L(L+1)(2L+1)/6 — what a re-spec
 *  refunds. Mirror of server `tech_cumulative_quadratic`, using the same operation order
 *  (divide by 6 last) so the two agree exactly. Max 33,835,000, far inside
 *  Number.MAX_SAFE_INTEGER. */
export function techCumulativeCost(level: number): number {
  const l = Math.min(level, MAX_UPGRADE_LEVEL);
  return UPGRADE_COST_PER_LEVEL * ((l * (l + 1) * (2 * l + 1)) / 6);
}

/** Drawn radius of every planet, in world px.
 *
 *  Planets used to grow with their level, 12 px at level 1 up to 40 px at level 10. At the
 *  bottom of that range the body could not hold what was drawn inside it: the probe font
 *  is `max(12, r · 0.55)`, so a four-digit garrison came out wider than the 24 px body it
 *  sat in. The level moved to the ten-slot gauge inside the rim (see planetGauge.ts), which
 *  leaves one size to serve every planet. 38 against a sun's 48 keeps the two apart on
 *  radius, and the widest thing a planet draws, the meteorite ring at `r + 8`, still clears
 *  half a grid cell so neighbouring bodies never touch.
 *
 *  Copied by hand into the three ported renderers (client/public/scene.js,
 *  client/scripts/og-scene.mjs, itch/index.html) and baked into public/og-image.png, so
 *  moving it means moving those and regenerating the art. */
export const PLANET_RADIUS = 38;

/** Drawn radius of a sun's body, in world px. Pinned, not derived.
 *
 *  It used to be `min(GRID_UNIT · 0.95, radiusForLevel(MAX_LEVEL) + 8)`, meaning "the
 *  biggest planet plus 8". With one planet size that derivation would quietly move the sun
 *  to 46 and shrink every halo, arc, hit radius and ring measured off it. The pair was
 *  tuned together at 48 against a planet's 38, so both are literals now. 48 also stays
 *  inside a grid cell, which is what the old `min()` guarded. */
export const SUN_BODY_RADIUS_PX = 48;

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

/** Production interval in ms, one minute at base speed. Mirror of server
 *  `PROBE_PRODUCTION_INTERVAL_MS`. */
export const PRODUCTION_INTERVAL_MS = 60000;

/**
 * Effective production interval for a planet whose owner holds `constructionLevel`
 * levels of the Construction tech, applied only inside a friendly sun's radius:
 * `PRODUCTION_INTERVAL_MS / (1 + 0.005·level)`, i.e. +0.5% production per level.
 *
 * Mirror of the interval half of server `effective_interval_and_rate`. Lives here as one
 * function rather than inline at each call site: the coefficient was previously written
 * out four times across the client and three of them said 0.01, so a level-100 planet's
 * probe count read 33% high in the planet menu, the production clock and the Command
 * Center — enough for the client to offer an upgrade the server then refused.
 *
 * Callers decide whether the planet is near a friendly sun; this only prices the tech.
 */
export function constructionInterval(constructionLevel: number): number {
  if (constructionLevel <= 0) return PRODUCTION_INTERVAL_MS;
  return Math.floor(PRODUCTION_INTERVAL_MS / (1 + 0.005 * constructionLevel));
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
