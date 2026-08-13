// Every number the prose quotes, formatted for the locale, derived from the constants the
// client compiles.
//
// CLAUDE.md makes it a rule that a changed balance constant is grepped for and replaced
// across the wiki in the same change. Grepping fourteen pages was already easy to get
// wrong; with N locales it is fourteen times N. Prose reaches numbers only through this
// object, so retuning a constant moves every locale at once.
//
// Formatted here rather than at the call site because grouping is locale-dependent:
// 1,000 in English, 1'000 in Swiss German. A page that interpolated a bare number would
// read wrong in half the languages it shipped in.
//
// JSX-free: the content modules import this, and the Playwright specs import those.
import {
  BLACK_HOLE_COLLAPSE_THRESHOLD,
  BORDER_TOLL_ROWS,
  COLLAPSE_REWARD_CREDITS,
  COLLAPSE_SUN_CONTROL_PCT,
  COMMAND_CENTER_COST_CREDITS,
  COMMAND_CENTER_PERIOD_DAYS,
  CROSS_GALAXY_LOSS_ANCHOR_OWNED_PCT,
  CROSS_GALAXY_LOSS_ANCHOR_PCT,
  GALAXY_GRACE_PERIOD_MS,
  minPayloadFor,
  tieredThresholdFloor,
  MAX_LEVEL,
  MAX_LOGS_PER_PLAYER,
  MAX_UPGRADE_LEVEL,
  MEGAPROBE_COST,
  METEORITE_REWARD_CREDITS,
  METEORITE_SPAWN_INTERVAL_MS,
  QUEST_REWARD_CREDITS,
  REFERRAL_QUALIFY_TOTAL_ENERGY,
  REFERRAL_REWARD_CREDITS,
  SUN_RADIUS,
  SUPERPROBE_COST,
  TIERED_THRESHOLD_MAX,
  TIERED_THRESHOLD_MIN,
  upgradeCost,
} from "../../constants.js";
import { ACTION_CPU_COST, CPU_MAX, CPU_REGEN_PER_MIN, MAX_PRESETS } from "../../commandCenter.js";
import { bcp47, type Locale } from "../i18n/locales.js";

export function balance(locale: Locale) {
  const n = (value: number) => value.toLocaleString(bcp47(locale));
  return {
    /** Megaprobes that have to sit on a black hole before it can be collapsed. */
    collapseThreshold: n(BLACK_HOLE_COLLAPSE_THRESHOLD),
    /** Share of a galaxy's suns needed before its black hole can be taken. */
    collapseSunControlPct: n(COLLAPSE_SUN_CONTROL_PCT),
    /** Credits a collapse pays, on top of the prestige level. */
    collapseReward: n(COLLAPSE_REWARD_CREDITS),
    /**
     * The border toll, as a table of claimed% → lost%.
     *
     * The one number in this file the client does not compile from a constant. The toll
     * is a curve over how much of the target galaxy is claimed, evaluated server-side
     * per galaxy (`cross_galaxy_loss_pct`) and read off `galaxy.cross_loss_pct` at
     * runtime, so there is no client constant to derive it from. BORDER_TOLL_ROWS is
     * therefore written out, and `borderToll.parity.test.ts` pins it against
     * shared/border-toll.json, which the server generates from the curve itself.
     */
    borderToll: BORDER_TOLL_ROWS.map(({ ownedPct, lossPct }) => ({
      owned: n(ownedPct),
      loss: n(lossPct),
    })),
    /** The toll at the curve's anchor, which is the one figure the prose names inline. */
    crossGalaxyAnchorOwnedPct: n(CROSS_GALAXY_LOSS_ANCHOR_OWNED_PCT),
    crossGalaxyAnchorLossPct: n(CROSS_GALAXY_LOSS_ANCHOR_PCT),
    /** How long a new galaxy is unreachable from outside, before the border toll above applies. */
    gracePeriodDays: n(GALAXY_GRACE_PERIOD_MS / (24 * 60 * 60 * 1000)),

    /** The upgrade curve, spelled out term by term the way the prose reads it. */
    upgradeToLevel2: n(upgradeCost(1)),
    upgradeToLevel3: n(upgradeCost(2)),
    upgradeToLevel4: n(upgradeCost(3)),
    maxPlanetLevel: n(MAX_LEVEL),
    maxTechLevel: n(MAX_UPGRADE_LEVEL),

    /** Probes per super-probe, and super-probes per megaprobe. */
    superProbeCost: n(SUPERPROBE_COST),
    megaProbeCost: n(MEGAPROBE_COST),
    /** What a cross-galaxy attack needs to land one, at the curve's anchor toll. Every
     *  floor scales with the toll, so this is the anchor's figure and not a fixed one. */
    superProbeCostAtAnchor: n(minPayloadFor(SUPERPROBE_COST, CROSS_GALAXY_LOSS_ANCHOR_PCT)!),
    megaProbeCostAtAnchor: n(minPayloadFor(MEGAPROBE_COST, CROSS_GALAXY_LOSS_ANCHOR_PCT)!),

    /** How far a sun's bonus reaches, in grid units. */
    sunRadius: n(SUN_RADIUS),

    /** Automation threshold slider bounds, and the raised floor across a border. */
    thresholdMin: n(TIERED_THRESHOLD_MIN),
    thresholdMax: n(TIERED_THRESHOLD_MAX),
    thresholdMinAtAnchor: n(tieredThresholdFloor(SUPERPROBE_COST, CROSS_GALAXY_LOSS_ANCHOR_PCT)!),

    /*
     * The tech curve. Same shape as the planet upgrade curve, quoted term by term because
     * the prose walks a reader along it, and once at its total because that total is the
     * argument for why the last levels are a long-term goal.
     */
    techCostLevel1: n(upgradeCost(1)),
    techCostLevel2: n(upgradeCost(2)),
    techCostLevel3: n(upgradeCost(3)),
    techCostLevel5: n(upgradeCost(5)),
    techCostMaxLevel: n(upgradeCost(MAX_UPGRADE_LEVEL)),
    techRunTotal: n(
      Array.from({ length: MAX_UPGRADE_LEVEL }, (_, i) => upgradeCost(i + 1)).reduce(
        (sum, cost) => sum + cost,
        0,
      ),
    ),

    /** Credits: what things cost and what the free sources pay. */
    commandCentreCredits: n(COMMAND_CENTER_COST_CREDITS),
    commandCentreDays: n(COMMAND_CENTER_PERIOD_DAYS),

    /** Saved Command Center queries one player may keep. */
    commandPresets: n(MAX_PRESETS),

    /** Command Center CPU: the pool, how fast it refills, and what actions cost. */
    cpuMax: n(CPU_MAX),
    cpuRegenPerMin: n(CPU_REGEN_PER_MIN),
    /** Minutes from an empty pool to a full one. */
    cpuFullMinutes: n(CPU_MAX / CPU_REGEN_PER_MIN),
    cpuCostFlag: n(ACTION_CPU_COST.set_upgrade_auto),
    cpuCostRelay: n(ACTION_CPU_COST.relay_nearest_sun),
    cpuCostSend: n(ACTION_CPU_COST.send_nearest_sun),
    cpuCostNeutralPlanet: n(ACTION_CPU_COST.send_nearest_neutral_planet),
    cpuCostNeutralSun: n(ACTION_CPU_COST.send_nearest_neutral_sun),
    cpuCostPlayerPlanet: n(ACTION_CPU_COST.send_nearest_player_planet),
    /** Unclaimed planets one full pool takes. */
    cpuNeutralPlanetsPerPool: n(CPU_MAX / ACTION_CPU_COST.send_nearest_neutral_planet),
    /** A chosen player's planets one full pool takes. */
    cpuPlayerPlanetsPerPool: n(CPU_MAX / ACTION_CPU_COST.send_nearest_player_planet),
    referralReward: n(REFERRAL_REWARD_CREDITS),
    referralQualifyEnergy: n(REFERRAL_QUALIFY_TOTAL_ENERGY),
    questReward: n(QUEST_REWARD_CREDITS),
    meteoriteReward: n(METEORITE_REWARD_CREDITS),
    /** Minutes between meteorite landings in one galaxy. */
    meteoriteSpawnMinutes: n(METEORITE_SPAWN_INTERVAL_MS / 60_000),

    /** Log rows kept per player before the oldest are pruned. */
    logsKept: n(MAX_LOGS_PER_PLAYER),
  };
}

export type Balance = ReturnType<typeof balance>;
