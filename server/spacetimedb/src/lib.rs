use std::collections::{HashMap, HashSet};
use spacetimedb::rand::Rng;
use spacetimedb::{reducer, table, Identity, ReducerContext, ScheduleAt, SpacetimeType, Table, TimeDuration, Timestamp};

#[derive(SpacetimeType, Clone, Debug, PartialEq)]
pub struct Vec2 {
    pub x: i32,
    pub y: i32,
}

const PROBE_PRODUCTION_INTERVAL_MS: u64 = balance::PROBE_PRODUCTION_INTERVAL_MS;
const MAX_LEVEL: u32 = balance::MAX_LEVEL;
/// Ordinary probes consumed per super-probe when a planet swarm attacks a sun.
/// Conversion happens on arrival; any sub-`SUPERPROBE_COST` remainder is lost.
const SUPERPROBE_COST: u32 = balance::SUPERPROBE_COST;
/// Super-probe garrison at which an automated sun relaunches at its target.
const SUN_ATTACK_AUTO_THRESHOLD: u32 = balance::SUN_ATTACK_AUTO_THRESHOLD;
/// Default probe count at which planet attack-automation fires (it then sends
/// everything). Players may override this per-automation within
/// `[ATTACK_AUTOMATION_THRESHOLD_MIN, ATTACK_AUTOMATION_THRESHOLD_MAX]`. Mirrors the
/// `AttackAutomation::threshold` default; now only referenced from tests that
/// exercise the default-threshold behavior.
#[allow(dead_code)]
const ATTACK_AUTOMATION_THRESHOLD: u32 = balance::ATTACK_AUTOMATION_THRESHOLD;
const ATTACK_AUTOMATION_THRESHOLD_MIN: u32 = balance::ATTACK_AUTOMATION_THRESHOLD_MIN;
const ATTACK_AUTOMATION_THRESHOLD_MAX: u32 = balance::ATTACK_AUTOMATION_THRESHOLD_MAX;
/// Threshold range for the "tiered" attack automations whose payload converts 100:1
/// into the next unit on arrival — planet→sun (probes → super-probes) and sun→black-hole
/// (super-probes → megaprobes). The floor is one full conversion (anything less arrives
/// as zero and is wasted); the ceiling is 100 of the next tier.
const TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN: u32 = balance::TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN;
const TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX: u32 = balance::TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX;
/// Super-probes consumed per megaprobe when a sun swarm attacks a black hole.
/// Conversion happens on arrival; any sub-`MEGAPROBE_COST` remainder is lost.
const MEGAPROBE_COST: u32 = balance::MEGAPROBE_COST;
/// Megaprobe garrison the black hole's owner needs before they may collapse it.
/// Mirrored client-side as `BLACK_HOLE_COLLAPSE_THRESHOLD` in client/src/constants.ts.
const BLACK_HOLE_COLLAPSE_THRESHOLD: u32 = balance::BLACK_HOLE_COLLAPSE_THRESHOLD;
/// Percent of a galaxy's suns the collapser (or a clan ally) must hold before its black
/// hole may be collapsed. 100 = every single sun; lower values make it a supermajority
/// rule (the requirement always rounds UP — see `required_friendly_suns_at_pct`).
/// Unowned/neutral suns never count as held.
///
/// This is what makes a collapse a *self*-collapse: you cannot destroy a galaxy you have
/// not already conquered, so there is no way to farm prestige off someone else's galaxy
/// from the safety of your own. It is an integer percent rather than an `f64` so the
/// TypeScript mirror reproduces it exactly.
///
/// Watch this after deploy: if live data shows the win never fires because a single
/// enemy or forgotten neutral sun always blocks it, lowering this to ~90 is the
/// one-constant fix. Mirrored as `COLLAPSE_SUN_CONTROL_PCT` in client/src/constants.ts.
const COLLAPSE_SUN_CONTROL_PCT: u32 = balance::COLLAPSE_SUN_CONTROL_PCT;
/// The two anchors of the border toll curve: a galaxy that is
/// `CROSS_GALAXY_LOSS_ANCHOR_POP` claimed destroys `CROSS_GALAXY_LOSS_ANCHOR_PCT` of a
/// swarm crossing into it. An unclaimed galaxy destroys all of it, a fully claimed one none.
/// See `cross_galaxy_loss_pct` for the curve these two points fix, `owned_fraction_of` for
/// what "claimed" counts, and `Galaxy.cross_loss_pct` for where the resolved number is kept.
/// Applies to every tier (probes, super-probes, megaprobes).
const CROSS_GALAXY_LOSS_ANCHOR_PCT: u32 = balance::CROSS_GALAXY_LOSS_ANCHOR_PCT;
const CROSS_GALAXY_LOSS_ANCHOR_POP: f64 = balance::CROSS_GALAXY_LOSS_ANCHOR_POP;
/// What each body is worth when measuring how claimed a galaxy is (`owned_fraction_of`),
/// roughly what it costs to take one. A galaxy holds ~7'250 planets, ~150 suns and exactly
/// one black hole, so at these weights the black hole alone is ~82% of a galaxy, the suns
/// ~12% and every planet together ~6%: the toll tracks who holds the core, not who has
/// swept the rim.
const PLANET_CLAIM_WEIGHT: u64 = balance::PLANET_CLAIM_WEIGHT;
const SUN_CLAIM_WEIGHT: u64 = balance::SUN_CLAIM_WEIGHT;
const BLACK_HOLE_CLAIM_WEIGHT: u64 = balance::BLACK_HOLE_CLAIM_WEIGHT;
/// How long a freshly created galaxy is closed to outside attack: `Galaxy.cross_loss_pct`
/// stays at 100 (refused outright, see `border_toll`) until this much time has passed since
/// `Galaxy.created_at`. After that, the toll reverts to the normal `cross_galaxy_loss_pct`
/// curve. Mirrored as `GALAXY_GRACE_PERIOD_MS` in client/src/constants.ts (used to render
/// the countdown on the black hole, the drag ring, and the zoomed-out disk view).
const GALAXY_GRACE_PERIOD_MS: u64 = balance::GALAXY_GRACE_PERIOD_DAYS * 24 * 3_600_000;
/// Claimed-percentages the wiki's border-toll table has a row for. Lives beside the
/// anchors rather than in the test module so that retuning the curve and re-reading what
/// the prose promises are the same edit; `border_toll_fixture_is_current` turns these into
/// shared/fixtures/border-toll.json, which the TypeScript prose is pinned against. Nothing in the
/// running module reads it, hence the gate.
#[cfg(test)]
const BORDER_TOLL_WIKI_ROWS: [u32; 7] = balance::BORDER_TOLL_WIKI_ROWS;
/// Empty gap (grid units) between two galaxy disks — three galaxy diameters of void.
/// Sized so `GALAXY_MIN_SEPARATION` lands at 4 diameters; see there.
const GALAXY_MARGIN: i32 = 1536;
/// Minimum distance between two galaxy centers. Being `2*GALAXY_RADIUS + GALAXY_MARGIN`,
/// it guarantees the disks never overlap (mirrors `SUN_MIN_SEPARATION`). At 2048 GU this
/// is twice the old spacing: the void between galaxies is the main brake on intergalactic
/// aggression, since travel time is linear in distance (~8.5 h at best rim speed) and a
/// crossing swarm also pays the target galaxy's border toll at launch.
const GALAXY_MIN_SEPARATION: i32 = 2 * GALAXY_RADIUS + GALAXY_MARGIN;
/// A joining player triggers a brand-new galaxy when no existing galaxy has a smaller
/// claimed fraction (`owned_fraction_of`) than this. Because that fraction is weighted by
/// body, a galaxy whose black hole has been taken is past this on the black hole alone and
/// stops accepting spawns, whatever share of its planets is still neutral.
const GALAXY_OCCUPANCY_FULL: f64 = 0.5;
/// The galaxy-capacity maintenance loop pre-emptively spins up a fresh galaxy once the
/// readiest existing galaxy passes this claimed fraction — comfortably below
/// GALAXY_OCCUPANCY_FULL so the new galaxy has usually finished generating (and become
/// spawnable) before the current one fills up. Keeps joins from ever hitting the
/// "world is being generated" wait during normal play. A galaxy that loses its black hole
/// crosses this in one step, so the replacement is provisioned as soon as a core falls.
const GALAXY_PREP_THRESHOLD: f64 = 0.35;
/// How often the galaxy-capacity maintenance reducer re-checks whether a new galaxy is
/// needed.
///
/// The check is not cheap — it walks every planet of every ready galaxy
/// (`ready_galaxy_fractions`) and, below GALAXY_PREP_THRESHOLD, also builds the spawn
/// rejection grids for one galaxy at a time (`galaxy_has_spawn_room`). It runs whether or
/// not anyone is online, so the interval is the whole idle cost of the world: at 2 s that
/// was 43k transactions and 43k full planet walks a day to answer a question that changes
/// a few times a week.
///
/// The ceiling is set by the client's join retry budget, not by the game: a player who
/// finds no spawn room retries every GUEST_RETRY_MS for GUEST_MAX_RETRIES (~80 s, see
/// client/src/App.tsx), and the retry can only succeed once this loop has noticed and
/// provisioned a galaxy. Worst case here is one full interval to notice plus a couple of
/// seconds to generate, so 30 s leaves the retry window roughly half spare. Raising it
/// further means raising GUEST_MAX_RETRIES with it.
///
/// Ordinary play never reaches that path: GALAXY_PREP_THRESHOLD provisions the next galaxy
/// at 35% occupancy, long before any ring saturates.
const GALAXY_MAINTENANCE_INTERVAL_MS: u64 = 30_000;
const PLAYER_SPAWN_SPACING: i32 = 24; // grid units
// A new player must not spawn within this many grid units of any planet already
// owned by another player. The home-spacing check above only guards a player's
// single home tile, but an established ("huge") player owns planets spread far
// from their home — newcomers kept landing inside that territory, with no room
// to compete, and quit. This carves out an enemy-free bubble for every spawn.
const SPAWN_ENEMY_CLEAR_RADIUS: i32 = 20;
/// How far from a galaxy's centre `homes_near_galaxy` reads player homes. A spawn candidate
/// lies within GALAXY_RADIUS of the centre and a home rejects one only within
/// PLAYER_SPAWN_SPACING, so nothing beyond the sum can affect the search.
/// `a_home_outside_the_search_window_never_rejects_a_candidate` holds this against the
/// rejection grid itself, so shrinking it fails a test rather than silently spawning
/// players on top of each other.
const SPAWN_HOME_SEARCH_REACH: i32 = GALAXY_RADIUS + PLAYER_SPAWN_SPACING;
const NOISE_FREQUENCY: f64 = 0.1;   // controls cluster size,  lower = larger clusters, higher = smaller tighter clusters
const MAX_SPAWN_PROBABILITY: f64 = 0.5; // cap spawn chance even in densest cluster cores to create gaps

// ── Galaxy generation ─────────────────────────────────────────────────────────
// The world is a finite spiral galaxy, generated up front (see process_galaxy_gen):
// dense core thinning into spiral arms toward the rim. GALAXY_RADIUS is THE scale
// knob — everything that scales with the galaxy is derived from it.
const GALAXY_RADIUS: i32 = balance::GALAXY_RADIUS; // disk radius (grid units); hard cutoff
const GALAXY_RADIAL_SCALE_FRAC: f64 = 0.4;  // exp falloff scale = frac * GALAXY_RADIUS
const GALAXY_ARMS_MIN: u32 = 3;             // arm count is picked from world_seed in [MIN, MAX]
const GALAXY_ARMS_MAX: u32 = 7;
// Spiral arms follow a logarithmic spiral with a constant pitch angle (as real galaxies
// do), using the SKIRT spiral-arm perturbation: ridge ∝ sin^(2N)[ (m/2)(ln(r/r0)/tan p − θ) ].
const GALAXY_ARM_PITCH_TAN: f64 = 0.30;     // tan(pitch angle); ~16.7° — smaller = more tightly wound
const GALAXY_ARM_INNER_RADIUS: f64 = 40.0;  // r0 reference radius for the log spiral (grid units)
const GALAXY_ARM_WINDING_N: i32 = 2;        // arm sharpness exponent N; higher = narrower arms
const GALAXY_ARM_FLOOR: f64 = 0.05;         // residual density between arms (0..1)
const GALAXY_BULGE_SCALE_FRAC: f64 = 0.14;  // central-bulge scale = frac * GALAXY_RADIUS (brightens/fills the core)
const GALAXY_MIN_DENSITY: f64 = 0.02;       // below this a cell stays empty — carves arm gaps & voids (low enough to keep arm tips dense)
// New players spawn ONLY within the outer "spawn ring": radius >= frac * GALAXY_RADIUS.
// This same radius is where neutral-planet probe counts stop being flat: probes hold at
// their low rim values across the whole ring and only start ramping toward the core INSIDE
// it (see `initial_neutral_probe_count` / `core_proximity`). So the spawn ring reaches
// inward exactly to where neutral defenses begin to climb — a single knob for both. Swarm
// speed is likewise flat across this outer band.
// frac = 1/√2 makes the ring exactly half the disk area (treating the galaxy as a circle):
// ring_area / disk_area = (R² − (frac·R)²) / R² = 1 − frac² = 1 − ½ = ½.
const GALAXY_SPAWN_MIN_RADIUS_FRAC: f64 = balance::GALAXY_SPAWN_MIN_RADIUS_FRAC;
const NEUTRAL_PROBE_RIM_MIN: u32 = balance::NEUTRAL_PROBE_RIM_MIN; // initial neutral probe lower bound at the galaxy rim
const NEUTRAL_PROBE_CORE_MIN: u32 = balance::NEUTRAL_PROBE_CORE_MIN; // initial neutral probe lower bound at the core (0,0)
const NEUTRAL_PROBE_RIM_MAX: u32 = balance::NEUTRAL_PROBE_RIM_MAX; // initial neutral probe upper bound at the galaxy rim
const NEUTRAL_PROBE_CORE_MAX: u32 = balance::NEUTRAL_PROBE_CORE_MAX; // initial neutral probe upper bound at the core (0,0)
// Suns follow the SAME density field as planets (denser core, along the arms), just rarer:
// per cell, a sun spawns with probability galaxy_density * SUN_DENSITY_FACTOR. SUN_HASH_SALT
// makes the sun roll independent of the planet roll.
const SUN_DENSITY_FACTOR: f64 = 0.04;       // sun candidates per planet-density unit (then thinned by SUN_MIN_SEPARATION)
const SUN_HASH_SALT: u64 = 0x53554E5F53414C54;
const GALAXY_GEN_BAND_ROWS: i32 = 16;       // rows of the disk generated per scheduled tick
const GALAXY_GEN_TICK_MS: u64 = 50;         // delay between generation bands
const GUEST_DECAY_NEVER_ACTIVE_MS: u64 = 3_600_000; // 1 hour
const GUEST_DECAY_INACTIVE_MS: u64 = 7 * 24 * 3_600_000; // 7 days
const GUEST_DECAY_CHECK_INTERVAL_MS: u64 = 3_600_000; // 1 hour

// ── Meteorites ────────────────────────────────────────────────────────────────
// A meteorite is a temporary planet that pays whoever holds it when it expires. It is
// one of four in-world credit sources, alongside the tutorial quests
// (QUEST_REWARD_CREDITS), referrals (REFERRAL_REWARD_CREDITS) and galaxy collapses
// (COLLAPSE_REWARD_CREDITS). Placement is uniform over the whole disk and the garrison
// comes from `initial_neutral_probe_count`, so a rim meteorite costs 1-5 probes and a
// core one up to 1000.
const METEORITE_SPAWN_INTERVAL_MS: u64 = balance::METEORITE_SPAWN_INTERVAL_MINUTES * 60 * 1000;
const METEORITE_LIFETIME_MS: u64 = balance::METEORITE_LIFETIME_MINUTES * 60 * 1000;
const METEORITE_REWARD_CREDITS: u64 = balance::METEORITE_REWARD_CREDITS;
/// Steady state is LIFETIME/INTERVAL = 3 per galaxy; the cap is only a drift guard.
const METEORITE_MAX_PER_GALAXY: usize = 6;
/// Placement is rejection-sampled against occupied cells. A galaxy is mostly empty
/// space, so this many tries effectively never runs out.
const METEORITE_PLACEMENT_ATTEMPTS: u32 = 32;

/// Credits paid to the player who collapses a galaxy. Collapsing still pays no energy;
/// the income reward is prestige (`Player.collapse_count`, which permanently raises the
/// collapser's per-sun income, see `sun_energy_per_tick` / `grant_collapse_prestige`).
/// This is the credit half of the same prize, and the largest in-world credit source.
/// Mirrored client-side as COLLAPSE_REWARD_CREDITS in client/src/constants.ts.
const COLLAPSE_REWARD_CREDITS: u64 = balance::COLLAPSE_REWARD_CREDITS;

// Sun constants
const SUN_RADIUS: i32 = balance::SUN_RADIUS;
// Minimum distance between two suns. Set above 2*SUN_RADIUS so two suns' influence
// radii never overlap — no planet can ever be inside two suns' radius at once, so sun
// effects (production, travel) can never stack.
const SUN_MIN_SEPARATION: i32 = 2 * SUN_RADIUS + 1;
const SUN_PRODUCTION_INTERVAL_MS: u64 = 60_000;
const MAX_UPGRADE_LEVEL: u32 = balance::MAX_UPGRADE_LEVEL;
const UPGRADE_COST_PER_LEVEL: u64 = balance::UPGRADE_COST_PER_LEVEL;

// Premium-currency ("credits") prices. Credits are bought with real money via
// one-time Stripe Checkout (see client/server.ts) and spent on cosmetics and
// upgrade re-specs. All tunable.
/// Credits charged to reset (re-spec) all of a player's tech upgrades at once.
const UPGRADE_RESET_COST_CREDITS: u64 = balance::UPGRADE_RESET_COST_CREDITS;
/// Credits charged per player-initiated recolor. The free spawn color is exempt.
const SET_COLOR_COST_CREDITS: u64 = balance::SET_COLOR_COST_CREDITS;

// ── Referral links ────────────────────────────────────────────────────────────
// A player shares `https://www.swarm-mmo.com/?ref=<code>`. Whoever follows it and
// creates a brand-new account is attributed to them, and once that account has earned
// REFERRAL_QUALIFY_TOTAL_ENERGY lifetime energy the referrer is paid.
/// Lifetime energy an invited player must earn before their referrer is paid. Sun income
/// is `sun_energy_per_tick` (1 + collapse_count) per owned sun per
/// SUN_PRODUCTION_INTERVAL_MS, so at prestige 0 with one sun this is 1000 minutes of
/// holding it. That cost is the whole anti-farming defence, which is why there is no cap
/// on how many invites one account may be paid for.
/// Mirrored client-side as REFERRAL_QUALIFY_TOTAL_ENERGY in client/src/constants.ts.
const REFERRAL_QUALIFY_TOTAL_ENERGY: u64 = balance::REFERRAL_QUALIFY_TOTAL_ENERGY;
/// Credits paid to the referrer when an invited player qualifies.
/// Mirrored client-side as REFERRAL_REWARD_CREDITS in client/src/constants.ts.
const REFERRAL_REWARD_CREDITS: u64 = balance::REFERRAL_REWARD_CREDITS;
/// How often `process_referral_rewards` re-checks the unpaid referrals.
const REFERRAL_CHECK_INTERVAL_MS: u64 = 60_000;
/// Length of a generated invite code. With a 32-glyph alphabet, 6 characters is 1.07e9
/// codes — collisions are handled by retry in `generate_referral_code` regardless.
/// Mirrored client-side as REFERRAL_CODE_LEN in client/src/constants.ts.
const REFERRAL_CODE_LEN: usize = balance::REFERRAL_CODE_LEN;
/// No I, O, 0 or 1: a code gets read aloud and retyped.
/// Mirrored client-side by the character class in `isValidReferralCode`.
const REFERRAL_CODE_ALPHABET: &[u8] = balance::REFERRAL_CODE_ALPHABET;

// ── Tutorial quests ───────────────────────────────────────────────────────────
// Three one-off objectives that walk a new player through taking a planet, upgrading it
// and taking a sun. Completion is stored in `player_quest` and evaluated server-side (see
// `evaluate_quests`); each pays QUEST_REWARD_CREDITS once per account.
// Mirrored client-side as QUESTS in client/src/QuestPanel.tsx.
const QUEST_CONQUER_PLANET: u8 = balance::QUEST_CONQUER_PLANET;
const QUEST_UPGRADE_PLANET: u8 = balance::QUEST_UPGRADE_PLANET;
const QUEST_CONQUER_SUN: u8 = balance::QUEST_CONQUER_SUN;
const QUEST_KINDS: [u8; 3] = [QUEST_CONQUER_PLANET, QUEST_UPGRADE_PLANET, QUEST_CONQUER_SUN];
/// Credits paid for each quest. Mirrored client-side as QUEST_REWARD_CREDITS in
/// client/src/constants.ts.
const QUEST_REWARD_CREDITS: u64 = balance::QUEST_REWARD_CREDITS;
/// Planets a player must own for QUEST_CONQUER_PLANET: their home planet plus one taken.
const QUEST_CONQUER_PLANET_COUNT: u32 = 2;
/// Planet level that completes QUEST_UPGRADE_PLANET.
const QUEST_UPGRADE_PLANET_LEVEL: u32 = 2;

/// Credit price of a skin (animation), keyed by animation id. Index 0 ("None")
/// is free and never purchased. Tunable per skin.
fn skin_price_credits(animation_id: u8) -> u64 {
    balance::skin_price_credits(animation_id)
}

/// Number of available entity animation styles (must match the client
/// `ANIMATIONS` registry length). Index 0 is "None"; non-zero styles are
/// purchased with credits. Bump this when adding a new style.
const ANIMATION_COUNT: u8 = balance::ANIMATION_COUNT;

// ── Feature subscriptions ─────────────────────────────────────────────────────
// Unlike skins (owned forever, tracked in `player_unlock`), a feature is rented
// for a fixed period. Access is a timestamp comparison at call time, so there is
// no expiry job: a lapsed row simply stops granting access, and it keeps the
// record that this player once paid. The Command Center offers two plans, a
// month and a single day, both extending the same `FeatureSubscription` row.
/// `FeatureSubscription.feature_id` for the Command Center panel.
const FEATURE_COMMAND_CENTER: u32 = balance::FEATURE_COMMAND_CENTER;
/// Credits charged for the month plan. Mirrored client-side as
/// `COMMAND_CENTER_COST_CREDITS` in client/src/constants.ts.
const COMMAND_CENTER_COST_CREDITS: u64 = balance::COMMAND_CENTER_COST_CREDITS;
/// Days granted by the month plan. Mirrored client-side as `COMMAND_CENTER_PERIOD_DAYS`.
const COMMAND_CENTER_PERIOD_DAYS: u64 = balance::COMMAND_CENTER_PERIOD_DAYS;
/// Credits charged for the single-day plan. Mirrored client-side as
/// `COMMAND_CENTER_DAY_COST_CREDITS`.
const COMMAND_CENTER_DAY_COST_CREDITS: u64 = balance::COMMAND_CENTER_DAY_COST_CREDITS;
/// Days granted by the single-day plan. Mirrored client-side as
/// `COMMAND_CENTER_DAY_PERIOD_DAYS`.
const COMMAND_CENTER_DAY_PERIOD_DAYS: u64 = balance::COMMAND_CENTER_DAY_PERIOD_DAYS;
const SUBSCRIPTION_PERIOD_MS_PER_DAY: u64 = 24 * 60 * 60 * 1000;

// ── Command Center CPU ────────────────────────────────────────────────────────
//
// A command applies one action to every body that matches it, so the panel's reach
// grows with the empire while a click stays a click. CPU is what a batch spends: a
// per-player pool, charged per body the action actually changes, priced per action so
// taking unclaimed ground costs more than setting a flag. The pool refills on its own,
// which is what turns "how often can I sweep" into a real question.
//
// Mirrored client-side in client/src/commandCenter.ts, and pinned against drift by
// shared/fixtures/cpu-costs.json.

/// A full pool.
const CPU_MAX: u32 = balance::CPU_MAX;
/// Points regained per minute. `CPU_MAX / CPU_REGEN_PER_MIN` = 120 minutes from empty
/// to full.
const CPU_REGEN_PER_MIN: u32 = balance::CPU_REGEN_PER_MIN;
/// Milliseconds per regained point. The pool advances in whole points, so this is the
/// unit `apply_cpu_regen` consumes and the remainder it preserves.
const CPU_REGEN_INTERVAL_MS: u64 = 60_000 / CPU_REGEN_PER_MIN as u64;

// ── Burst-rate meter (anti-bot) ────────────────────────────────────────────────
//
// A per-account budget of reducer CALLS, spent one token per world-changing call and
// refilled on a timer. It exists because nothing else caps how fast a client may call a
// reducer: the Express layer's `express-rate-limit` never sees the WebSocket path, and a
// script holding a valid token could call `launch_swarm` as fast as the socket allowed.
//
// This is NOT the Command Center's CPU pool and shares no state or code with it. CPU is a
// priced gameplay mechanic — players rent it, the wiki quotes its numbers, and
// `action_cpu_cost` is a balance table. This is an abuse guard whose numbers get tuned
// against live traffic. `apply_action_regen` below is deliberately a near-duplicate of
// `apply_cpu_regen`'s arithmetic rather than a shared generic helper: folding them together
// would mean every future tightening of the anti-bot budget silently re-prices a rented
// feature, and vice versa. Leave the duplication alone.
//
// A batch is one call. `run_command` pays a single token for the Apply no matter how many
// bodies it touches, and its continuations pay nothing at all (see `allow_action`).
//
// What it counts is actions that LANDED. A reducer that charges a token and then rejects the
// call rolls the charge back with the rest of its transaction, so a refused action is free —
// see the rollback note on `allow_action` for why that is the intended reading and not a
// hole to plug.

/// Calls a player may fire back to back before the gate bites. Sized so no single human
/// gesture can reach it: the bulk reducers mean the largest gesture in the game is one call.
const ACTION_BUDGET_MAX: u32 = 50;
/// Milliseconds per regained token — 3.3 calls/s sustained, a full bucket in 18 s from
/// empty. The bucket advances in whole tokens, so this is the unit `apply_action_regen`
/// consumes and the remainder it preserves.
const ACTION_REGEN_INTERVAL_MS: u64 = 500;
/// How long actions are refused after the 1st, 2nd, 3rd and 4th-or-later trip.
const ACTION_LOCKOUT_MS: [u64; 4] = [5_000, 30_000, 120_000, 600_000];
/// A player whose last trip is older than this starts the ladder again at the first step,
/// so one bad afternoon does not follow an honest account around forever.
const ACTION_VIOLATION_DECAY_MS: u64 = 3_600_000;

/// Bodies one bulk reducer call may act on. Matches `COMMAND_BATCH_SIZE`, the per-
/// transaction write budget the Command Center already proved out; the client chunks a
/// larger selection into several calls.
const BULK_MAX_BODIES: usize = balance::BULK_MAX_BODIES;

// Log type constants (must match client-side LOG_TYPE_* values)
const LOG_TYPE_ATTACKED: &str = balance::LOG_TYPE_ATTACKED;
const LOG_TYPE_CONQUERED: &str = balance::LOG_TYPE_CONQUERED;
const LOG_TYPE_LOST: &str = balance::LOG_TYPE_LOST;
const LOG_TYPE_CLAN_INVITE: &str = balance::LOG_TYPE_CLAN_INVITE;
const LOG_TYPE_CLAN_JOINED: &str = balance::LOG_TYPE_CLAN_JOINED;
const LOG_TYPE_CLAN_KICKED: &str = balance::LOG_TYPE_CLAN_KICKED;
const MAX_CLAN_NAME_LENGTH: usize = balance::MAX_CLAN_NAME_LENGTH;
const MAX_CLAN_MEMBERS: usize = balance::MAX_CLAN_MEMBERS;
/// Clan member roles. The owner is identified by `Clan.leader`, not by a role.
const CLAN_ROLE_MEMBER: u8 = balance::CLAN_ROLE_MEMBER;
const CLAN_ROLE_LEADER: u8 = balance::CLAN_ROLE_LEADER;
const LOG_TYPE_SUPPORTED: &str = balance::LOG_TYPE_SUPPORTED;
const LOG_TYPE_SUN_ATTACKED: &str = balance::LOG_TYPE_SUN_ATTACKED;
const LOG_TYPE_SUN_CONQUERED: &str = balance::LOG_TYPE_SUN_CONQUERED;
const LOG_TYPE_SUN_LOST: &str = balance::LOG_TYPE_SUN_LOST;
const LOG_TYPE_SUN_SUPPORTED: &str = balance::LOG_TYPE_SUN_SUPPORTED;
const LOG_TYPE_INCOMING: &str = balance::LOG_TYPE_INCOMING;
const LOG_TYPE_SUN_INCOMING: &str = balance::LOG_TYPE_SUN_INCOMING;
// Black-hole combat. A black hole is the win objective, so losing one has to be as
// legible as losing a planet — these were the only fights in the game that told nobody.
const LOG_TYPE_BH_ATTACKED: &str = balance::LOG_TYPE_BH_ATTACKED;
const LOG_TYPE_BH_CONQUERED: &str = balance::LOG_TYPE_BH_CONQUERED;
const LOG_TYPE_BH_LOST: &str = balance::LOG_TYPE_BH_LOST;
const LOG_TYPE_BH_SUPPORTED: &str = balance::LOG_TYPE_BH_SUPPORTED;
const LOG_TYPE_BH_INCOMING: &str = balance::LOG_TYPE_BH_INCOMING;
/// One line per Command Center run, summarizing what the batch touched.
const LOG_TYPE_COMMAND: &str = balance::LOG_TYPE_COMMAND;
/// Written to the holder of a meteorite when its hour is up and the credit is paid.
const LOG_TYPE_METEORITE: &str = balance::LOG_TYPE_METEORITE;
/// Written to a referrer when somebody they invited crosses the energy bar and the
/// credits are paid.
const LOG_TYPE_REFERRAL: &str = balance::LOG_TYPE_REFERRAL;

#[table(accessor = player, public)]
pub struct Player {
    #[primary_key]
    pub identity: Identity,
    pub username: String,
    #[index(btree)]
    pub username_lower: String,
    pub color: u16,
    #[index(btree)]
    pub home_x: i32,
    pub home_y: i32,
    #[index(btree)]
    pub eliminated: bool,
    pub verified: bool,
    pub planet_count: u32,
    pub sun_count: u32,

    /// Cosmetic animation style applied to this player's entities. 0 = none;
    /// non-zero styles are owned via `PlayerUnlock`. Indexes the client `ANIMATIONS` registry.
    pub animation: u8,

    /// Retired. Lifetime energy now lives on `PlayerScore`, because writing it here
    /// rewrote a row every client is subscribed to, once a minute per sun owner. This
    /// column keeps whatever it last held: dropping a column is a data-destroying schema
    /// change and the publish scripts deliberately never pass `--delete-data`, the same
    /// reason `SunProductionSchedule.sun_id` is still here.
    ///
    /// Still READ, in one place: `total_energy_of` falls back to it when a player has no
    /// `player_score` row yet, which is every pre-split player until `migration_update`
    /// runs or their next sun payout. Nothing writes it any more, so it can only go stale
    /// downwards, and the fallback is only consulted when there is nothing newer.
    pub total_energy: u64,

    /// Galaxies this player has collapsed (prestige). Permanently raises their per-sun
    /// energy income to `1 + collapse_count` per production tick (`sun_energy_per_tick`)
    /// — this is the entire reward for a win; collapsing grants no energy directly.
    /// Public so the leaderboard and player card can show it. Survives respawn,
    /// elimination and `reset_world`, like energy and tech.
    ///
    /// `#[default(0)]` is required by SpacetimeDB to add a column to an existing
    /// table without a manual migration — it backfills every pre-existing row, which
    /// is exactly the value a player who has never collapsed should have.
    #[default(0)]
    pub collapse_count: u32,
}

/// Owner-only companion to `Player`. These fields are read only for the caller's
/// own row and are never needed to render another player, so each client
/// subscribes to just its own row (`WHERE identity = <self>`) — exactly the
/// owner-scoped pattern already used by `game_log` / `player_upgrade`. Because no
/// client subscribes to the whole table, an update to one row fans out only to
/// that single owning client, never to the `SELECT * FROM player WHERE
/// eliminated = false` subscribers. Moving the churny writes here (the 60 s
/// `touch_active` heartbeat, energy/credits spend, unread markers) is what stops
/// the public `player` row from re-broadcasting to everyone.
///
/// `public` (not private) is required: SpacetimeDB clients cannot subscribe to a
/// truly private table at all. This matches the codebase's existing owner-scoped
/// tables, whose scoping is enforced by the client's `WHERE` clause.
#[table(accessor = player_private, public)]
pub struct PlayerPrivate {
    #[primary_key]
    pub identity: Identity,
    pub last_active: Timestamp,
    pub has_interacted: bool,
    pub last_seen_log_id: u64,
    pub email_unsubscribed: bool,
    pub last_seen_chat_id: u64,
    pub last_seen_clan_chat_id: u64,
    /// Energy earned from owned suns (1 per sun per production tick). Spent on
    /// individual tech upgrades (see `PlayerUpgrade` / `upgrade_player_tech`).
    pub energy: u64,
    /// Premium currency balance. Bought with real money (one-time Stripe
    /// Checkout, granted by `grant_credits`) and spent on skins, recolors, and
    /// upgrade re-specs.
    pub credits: u64,
    /// Language the player reads the game in, as a BCP 47 tag.
    ///
    /// Only the asynchronous emails need this: everything rendered in the browser reads
    /// the locale from the client, but the new-galaxy announcement is composed with no
    /// request in scope, so the preference has to be stored.
    ///
    /// `None` means unset, and unset means English.
    ///
    /// Option rather than String because the default has to be const-evaluable for
    /// SpacetimeDB to backfill existing rows at publish time, and an empty String is not
    /// (it allocates). `None` is, so this column is self-migrating and the publish scripts
    /// never need `--clear-database`.
    #[default(None::<String>)]
    pub locale: Option<String>,

    /// Command Center CPU as of `cpu_tick_ms`. Materialized lazily on spend rather than
    /// by a scheduled loop, the same way a planet's probes are: a per-player regen job
    /// would rewrite every private row every minute to move a number nobody is looking
    /// at. `cpu_available` is what turns the stored pair into the value now.
    #[default(0u32)]
    pub cpu: u32,
    /// Millis since the epoch that `cpu` is stamped at. Zero reads as an elapsed of all
    /// of time, which clamps to a full pool — so the column default hands every existing
    /// player a full bar and a new one starts full too, with no migration.
    ///
    /// The literal is suffixed because SpacetimeDB encodes the default from the literal's
    /// inferred type: a bare `0` is serialized as four bytes and the schema extractor then
    /// rejects the column with "data too short for u64".
    #[default(0u64)]
    pub cpu_tick_ms: u64,
}

/// Lifetime energy earned, split out of `player` for the same reason `PlayerPrivate` was:
/// to keep a column that changes on a timer off a row the whole world is subscribed to.
///
/// `player` is public and every client holds `SELECT * FROM player WHERE eliminated =
/// false`, so writing `total_energy` there fanned one full player row — two strings and
/// ten scalars — out to every connected client every SUN_PRODUCTION_INTERVAL_MS, once per
/// sun owner. That is owners x clients messages a minute for a number nothing but the
/// leaderboard reads, and on the receiving side it drove a rebuild of the client's whole
/// player map on every event.
///
/// Unlike the other owner-scoped tables here, a client subscribes to ALL of this one, but
/// only while the leaderboard panel is open (`setLeaderboardSubscription`). Ranking needs
/// everyone's number; nothing else on screen needs any of them.
///
/// Monotonic, like the column it replaces: never decremented, survives respawn,
/// elimination and `reset_world`, and a tech re-spec must never inflate it.
///
/// A missing row reads as zero — see `total_energy_of`, which falls back to the retired
/// column so a player who has earned nothing since the split still ranks correctly.
#[table(accessor = player_score, public)]
pub struct PlayerScore {
    #[primary_key]
    pub identity: Identity,
    pub total_energy: u64,
}

/// Burst-rate meter, one row per account, keyed on the PRIMARY identity so a player on
/// three linked devices shares one budget instead of getting three.
///
/// Deliberately its own table rather than four more columns on `PlayerPrivate` beside
/// `cpu`. Two reasons: this is abuse bookkeeping and not a balance number, and every
/// world-changing call writes it, so keeping it off the private row stops a per-action
/// write from re-broadcasting energy and credits to the owning client.
///
/// `public` for the same reason every owner-scoped table here is: SpacetimeDB clients
/// cannot subscribe to a truly private table at all, and the client needs
/// `locked_until_ms` to tell the player why their clicks stopped landing. Scoped by the
/// client's own `WHERE identity = <self>`, like `player_private` and `game_log`.
///
/// A missing row means a full bucket. Because this table is new rather than four columns
/// grafted onto an existing one, nothing has to be backfilled and no column needs a
/// `#[default(...)]`: `action_meter` constructs a fresh row at `ACTION_BUDGET_MAX`
/// explicitly, instead of leaning on the "zero tick reads as full" trick `cpu` is stuck
/// with.
///
/// NOT cleared by elimination, respawn, `restart_player` or `reset_world`, and that is
/// deliberate — a botter must not be able to wipe their own violation history by pressing
/// Restart. Do not add it to `release_player_assets`.
#[table(accessor = player_action_meter, public)]
pub struct PlayerActionMeter {
    #[primary_key]
    pub identity: Identity,
    /// Tokens left as of `tick_ms`. Materialized lazily on spend, like `cpu`.
    pub tokens: u32,
    /// Millis since the epoch that `tokens` is stamped at.
    pub tick_ms: u64,
    /// Trips of the gate, escalating the lockout through `ACTION_LOCKOUT_MS`. Decays back
    /// to zero after `ACTION_VIOLATION_DECAY_MS` of good behaviour.
    pub violations: u32,
    /// Millis since the epoch until which every gated reducer refuses this account. Zero
    /// means not locked out.
    pub locked_until_ms: u64,
    /// Millis since the epoch of the most recent trip, for the decay above.
    pub last_trip_ms: u64,
}

#[table(accessor = player_email, private)]
pub struct PlayerEmail {
    #[primary_key]
    pub identity: Identity,
    pub email: String,
    /// Retired. This once held a device's auth token so a second device could recover a
    /// valid one, but multi-device login moved to `identity_link` aliasing and the last
    /// reader went with it. Nothing writes anything but `None` now, and
    /// `migrate_clear_email_tokens` blanks the rows that predate that. The column itself
    /// stays until the next wipe: dropping a column is a data-destroying schema change and
    /// the publish scripts deliberately never pass `--delete-data`.
    pub token: Option<String>,
}

#[table(accessor = pending_verification, private)]
pub struct PendingVerification {
    #[primary_key]
    pub identity: Identity,
    pub email: String,
    pub code: String,
    pub attempts: u32,
    pub expires_at: Timestamp,
}

/// Maps a client-supplied browser fingerprint to the guest account created on
/// that device. Enforces "one guest account per fingerprint": `play_as_guest`
/// refuses to create a second guest for a fingerprint that already owns a live
/// player. Private — clients never read other devices' fingerprints.
///
/// A match is never proof of ownership, so it grants nothing: the device is refused and
/// asked for an email rather than being linked to the account it matched (see `guest_entry`).
#[table(accessor = guest_fingerprint, private)]
pub struct GuestFingerprint {
    #[primary_key]
    pub fingerprint: String,
    pub identity: Identity,
}

#[table(accessor = push_subscription, private)]
pub struct PushSubscription {
    #[primary_key]
    #[auto_inc]
    pub sub_id: u64,
    #[index(btree)]
    pub identity: Identity,
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
}

/// Per-player log subscription preferences, keyed by primary identity.
///
/// `disabled_types` is a comma-separated list of `log_type` values the player has
/// unsubscribed from. Suppressed types are never written to `game_log` (see
/// `insert_log`), so they neither appear in the Logs panel nor trigger a push
/// notification. No row → every type subscribed (the default).
#[table(accessor = log_preference, public)]
pub struct LogPreference {
    #[primary_key]
    pub identity: Identity,
    pub disabled_types: String,
}

/// Maps a device identity to the canonical "primary" identity of an account.
///
/// A player may sign in on multiple devices via email verification. Each device
/// keeps its own distinct SpacetimeDB identity (derived from its auth token),
/// but every game action resolves to the account's primary identity through
/// `acting_identity`. Public so each client can read its own link row (filtered
/// by `identity`) to learn which identity owns its assets for subscriptions.
#[table(accessor = identity_link, public)]
pub struct IdentityLink {
    #[primary_key]
    pub identity: Identity,
    #[index(btree)]
    pub primary_identity: Identity,
}

#[table(accessor = planet, public, index(accessor = planet_pos, btree(columns = [position_x, position_y])))]
pub struct Planet {
    #[primary_key]
    #[auto_inc]
    pub planet_id: u64,
    /// Deliberately NOT indexed. SpacetimeDB cannot index-filter an `Option` column
    /// (`owner_id().filter(&Some(id))` does not compile) and its SQL cannot compare one
    /// either, so a btree here is unreachable from both Rust and every subscription —
    /// which is the whole reason `owner_key` below exists. It carried one for a while, at
    /// a 33-byte key per planet in memory and in every snapshot, serving nothing.
    pub owner_id: Option<Identity>,
    /// Position is indexed by the `planet_pos` composite above, not per column. A btree on
    /// `(position_x, position_y)` answers everything a btree on `(position_x)` can — a
    /// leading-column range is a prefix scan, which is the shape the index primitive takes
    /// — and answers an exact cell as a point lookup, which the single column cannot.
    pub position_x: i32,
    pub position_y: i32,
    pub probe_count: u32,
    pub level: u32,
    pub last_update_tick: Timestamp,
    /// Galaxy this planet belongs to.
    #[index(btree)]
    pub galaxy_id: u64,
    /// Mirror of `owner_id` with `Identity::ZERO` standing in for `None`, so a client
    /// can subscribe to just its own planets. It exists only because SpacetimeDB SQL
    /// cannot compare an `Option` column at all: `WHERE owner_id = x'..'` is rejected
    /// outright. Never read this for game logic — `owner_id` is the truth. Kept in step
    /// by `put_planet` / `insert_planet`, the only writers of this table.
    ///
    /// Declared last, with a default, so adding it is a non-breaking migration; existing
    /// rows are then corrected by `migrate_backfill_owner_key`.
    #[index(btree)]
    #[default(Identity::ZERO)]
    pub owner_key: Identity,
}

#[table(accessor = swarm, public, index(accessor = swarm_source, btree(columns = [source_x, source_y])), index(accessor = swarm_target, btree(columns = [target_x, target_y])))]
pub struct Swarm {
    #[primary_key]
    #[auto_inc]
    pub swarm_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    /// Endpoints are indexed by the `swarm_source` / `swarm_target` composites above, not
    /// per column; see `Planet.position_x` for why the composite is the whole story.
    pub source_x: i32,
    pub source_y: i32,
    pub target_x: i32,
    pub target_y: i32,
    /// Indexed for the "under attack" lookup, and so the client can subscribe to
    /// swarms inbound at its own planets with a join rather than by position.
    #[index(btree)]
    pub target_planet_id: u64,
    pub probe_count: u32,
    pub launch_time: Timestamp,
    pub arrival_time: Timestamp,
    /// Non-zero when this swarm targets a sun instead of a planet. On arrival its
    /// probes convert at SUPERPROBE_COST:1 into super-probes and fight the sun.
    /// 0 = "targets a planet". Indexed for the same reason as `target_planet_id`.
    #[index(btree)]
    pub target_sun_id: u64,
}

#[table(accessor = swarm_arrival_schedule, scheduled(process_swarm_arrival))]
pub struct SwarmArrivalSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub swarm_id: u64,
}

/// Balance scalars, generated from shared/balance.json. Every value below that reads
/// `balance::X` is authored there and nowhere else; the doc comment stays here.
mod balance;
/// Generates `balance.rs` from the same JSON, and fails while it is stale.
#[cfg(test)]
mod balance_codegen;
mod launch_spec;
mod migrations;

use launch_spec::{
    arriving_units, loss_free_payload, payload_floor, payload_to_deliver, relay_stored_threshold,
    relay_targets_upper_tier, relay_threshold_range, same_tier, unit_cost, LaunchKind,
};

#[table(accessor = attack_automation, public)]
pub struct AttackAutomation {
    #[primary_key]
    pub source_planet_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    pub target_planet_id: u64,
    /// Non-zero when this planet auto-attacks a sun instead of a planet. A planet
    /// has one auto-target: setting a sun target clears any planet target and
    /// vice-versa (the row's PK is `source_planet_id`).
    pub target_sun_id: u64,
    /// Probe count at which this automation fires (player-configurable, 10..=1000).
    pub threshold: u32,
}

#[table(accessor = upgrade_automation, public)]
pub struct UpgradeAutomation {
    #[primary_key]
    pub planet_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
}

#[table(accessor = service_config, private)]
pub struct ServiceConfig {
    #[primary_key]
    pub key: String,
    pub service_identity: Identity,
}

/// One row per fully-processed Stripe checkout session. The webhook can be
/// delivered more than once (Stripe guarantees at-least-once), so `grant_credits`
/// records the session id and no-ops on any redelivery — a purchase is granted
/// exactly once. Private: clients never read it.
#[table(accessor = processed_purchase, private)]
pub struct ProcessedPurchase {
    #[primary_key]
    pub session_id: String,
    pub timestamp: Timestamp,
}

/// One row per completed one-time data migration, keyed by a stable name.
///
/// `migration_update` runs on EVERY deploy (see scripts/publish-*.sh), so historically
/// each migration had to be "self-draining" — it deleted the source rows it read. A
/// migration that cannot drain (because players immediately recreate the state it
/// touched) guards itself with `migration_done` / `mark_migration_done` instead.
///
/// For the tech re-pricing this row does double duty: it is also the switch that flips
/// the live tech cost curve from linear to quadratic (see `tech_step_cost`). That is
/// deliberate — it collapses "has the migration run?" and "which prices are live?" into
/// one fact, so they can never disagree. Private: clients never read it.
#[table(accessor = applied_migration, private)]
pub struct AppliedMigration {
    #[primary_key]
    pub name: String,
    pub applied_at: Timestamp,
}

#[table(accessor = planet_automation_schedule, scheduled(process_planet_automation))]
pub struct PlanetAutomationSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    #[index(btree)]
    pub planet_id: u64,
}

#[table(accessor = guest_decay_schedule, scheduled(process_guest_decay))]
pub struct GuestDecaySchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
}

/// Drives the periodic galaxy-capacity check (`process_galaxy_maintenance`). A single
/// repeating row at GALAXY_MAINTENANCE_INTERVAL_MS, armed by `ensure_world_loops`.
#[table(accessor = galaxy_maintenance_schedule, scheduled(process_galaxy_maintenance))]
pub struct GalaxyMaintenanceSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
}



/// A galaxy: a spiral disk of radius GALAXY_RADIUS centered at (center_x, center_y),
/// with one black hole at its center. The whole world is many of these, placed so their
/// disks never overlap (see `create_galaxy`). Each carries its own generation `seed`.
#[table(accessor = galaxy, public)]
pub struct Galaxy {
    #[primary_key]
    #[auto_inc]
    pub galaxy_id: u64,
    pub center_x: i32,
    pub center_y: i32,
    /// Per-galaxy spiral seed (deterministic layout). Was `GameState.world_seed`.
    pub seed: u64,
    /// Up-front generation finished — players may spawn here.
    pub ready: bool,
    /// Percentage of a swarm destroyed at this galaxy's border, derived from how much of
    /// the galaxy is claimed (see `cross_galaxy_loss_pct`). 100 means unreachable: no
    /// launch from outside is accepted at all. Held at 100 for `GALAXY_GRACE_PERIOD_MS`
    /// after `created_at` regardless of claimed fraction — see `refresh_border_tolls`.
    ///
    /// The resolved percentage is stored rather than its ingredients, and that is what
    /// makes the client able to show it: the toll comes out of a float `powf` over a walk
    /// of every planet in the galaxy, which the client can do neither cheaply nor
    /// bit-identically. Every other balance number here is mirrored in
    /// client/src/constants.ts; this one deliberately is not — the client reads this
    /// column, which it already subscribes to in full (`SELECT * FROM galaxy`).
    ///
    /// Written only by `process_galaxy_maintenance`, so it is at most
    /// GALAXY_MAINTENANCE_INTERVAL_MS stale. The default is the pre-curve flat toll, which
    /// keeps existing rows behaving as they did for the one tick after a deploy; a galaxy
    /// created after this shipped starts at 100, since a galaxy still being generated has
    /// no owners.
    #[default(90u32)]
    pub cross_loss_pct: u32,
    /// When this galaxy was created (`create_galaxy`), which is what `cross_loss_pct`'s
    /// grace period counts from.
    ///
    /// Appended at the END of the table on purpose. SpacetimeDB auto-migrates a new column
    /// added last; putting one in the middle reads as a column REORDER, which it refuses to
    /// publish without a hand-written migration. Keep new columns here.
    ///
    /// Existing rows default to `Timestamp::UNIX_EPOCH`, which reads as "created long ago"
    /// and so correctly skips the grace period for every galaxy that predates it.
    #[default(Timestamp::UNIX_EPOCH)]
    pub created_at: Timestamp,
}

/// The contested garrison at a galaxy's center. Fed by super-probe swarms that convert
/// MEGAPROBE_COST:1 into megaprobes on arrival; combat flips ownership like a sun. When
/// its owner holds BLACK_HOLE_COLLAPSE_THRESHOLD megaprobes they may collapse the galaxy.
#[table(accessor = black_hole, public)]
pub struct BlackHole {
    #[primary_key]
    pub galaxy_id: u64,
    pub position_x: i32, // = galaxy center
    pub position_y: i32,
    pub owner_id: Option<Identity>,
    pub probe_count: u32, // megaprobe garrison
}

/// A temporary planet worth METEORITE_REWARD_CREDITS to whoever owns it at `expires_at`.
///
/// The body itself is an ordinary `planet` row — capturable, launchable, reinforceable —
/// so most existing mechanics apply to it unchanged. This row adds the deadline, and the
/// two rules that follow from it: a meteorite produces nothing (`effective_interval_and_rate`)
/// and cannot be upgraded (`do_upgrade_planet`). `planet_id` is the primary key, the same
/// one-row-per-planet shape as `upgrade_automation`.
///
/// Position is duplicated from the planet on purpose. Clients subscribe to planets one
/// viewport chunk at a time and drop them entirely below galaxy zoom, whereas this table
/// is small enough to subscribe to whole — so the client can mark a meteorite on the map
/// from anywhere, which is the only reason anyone finds one inside its hour.
#[table(accessor = meteorite, public)]
pub struct Meteorite {
    #[primary_key]
    pub planet_id: u64,
    #[index(btree)]
    pub galaxy_id: u64,
    pub position_x: i32,
    pub position_y: i32,
    pub expires_at: Timestamp,
}

/// Drives meteorite spawning. A single repeating row at METEORITE_SPAWN_INTERVAL_MS
/// (armed by `ensure_world_loops`); each tick seeds one meteorite per ready galaxy.
#[table(accessor = meteorite_spawn_schedule, scheduled(process_meteorite_spawn))]
pub struct MeteoriteSpawnSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
}

/// One-shot per meteorite, fired at its `expires_at` to pay out and remove it.
#[table(accessor = meteorite_expiry_schedule, scheduled(process_meteorite_expiry))]
pub struct MeteoriteExpirySchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    #[index(btree)]
    pub planet_id: u64,
}

/// A player's shareable invite code, the `<code>` in `.../?ref=<code>`. Same shape as
/// `guest_fingerprint`: the opaque token is the primary key, because that is the lookup
/// redemption performs, and the account it resolves to is an indexed column.
///
/// Issued on demand by `ensure_referral_code` rather than at account creation. Most
/// players never open the invite UI, so most accounts never need a row, and generating
/// lazily also means the deploy needs no backfill for existing accounts.
///
/// Codes are never rotated. A link outlives the session that created it — it sits in
/// somebody's chat history — so reissuing one would silently break every copy already
/// shared.
///
/// `public` so the owner can read their own code; the client subscribes
/// `WHERE identity = <self>`, the owner-scoped pattern `player_private` uses.
#[table(accessor = referral_code, public)]
pub struct ReferralCode {
    #[primary_key]
    pub code: String,
    #[index(btree)]
    pub identity: Identity,
    pub created_at: Timestamp,
}

/// One row per invited player, written by the brand-new-account branch of
/// `play_as_guest_inner` when the client arrives carrying a valid code.
///
/// The invitee is the primary key. That single fact carries three invariants: a player is
/// referred at most once ever, the relationship cannot be re-attributed later, and the
/// payout has a natural idempotency marker with nowhere else to hide.
///
/// `paid` is indexed because `process_referral_rewards` sweeps this table every minute
/// and only ever wants the unpaid rows. Without the index that sweep would scan a table
/// which only ever grows; with it, the cost tracks the pending set, which drains as
/// rewards land. `Player.eliminated` carries a btree index for the same reason.
///
/// `public` so a referrer can count their own invites; the client subscribes
/// `WHERE referrer = <self>`.
#[table(accessor = referral, public)]
pub struct Referral {
    #[primary_key]
    pub invitee: Identity,
    #[index(btree)]
    pub referrer: Identity,
    pub created_at: Timestamp,
    #[index(btree)]
    pub paid: bool,
}

/// Drives `process_referral_rewards`. A single repeating row at REFERRAL_CHECK_INTERVAL_MS,
/// the same shape as `meteorite_spawn_schedule`.
#[table(accessor = referral_check_schedule, scheduled(process_referral_rewards))]
pub struct ReferralCheckSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
}

/// Scheduled driver that generates one galaxy a horizontal band at a time so a single
/// reducer never has to evaluate the whole disk (which would blow the energy budget).
#[table(accessor = galaxy_gen_schedule, scheduled(process_galaxy_gen))]
pub struct GalaxyGenSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    /// Next LOCAL row (y, relative to the galaxy center) to process; advances by
    /// GALAXY_GEN_BAND_ROWS each tick.
    pub next_y: i32,
    /// Galaxy being generated.
    pub galaxy_id: u64,
}

const MAX_LOGS_PER_PLAYER: usize = balance::MAX_LOGS_PER_PLAYER;
const MAX_CHAT_MESSAGES: usize = 100;
const MAX_CLAN_CHAT_MESSAGES: usize = 100;
const MAX_CHAT_MESSAGE_LENGTH: usize = balance::MAX_CHAT_MESSAGE_LENGTH;

#[table(accessor = chat_message, public)]
pub struct ChatMessage {
    #[primary_key]
    #[auto_inc]
    pub message_id: u64,
    #[index(btree)]
    pub sender_identity: Identity,
    pub sender_name: String,
    pub content: String,
    pub timestamp: Timestamp,
}

/// Row id of the `chat_head` singleton. The table holds exactly this one row.
const CHAT_HEAD_ID: u64 = 0;

/// The newest global chat message, as two scalars.
///
/// Exists so a client can render the unread dot without holding `chat_message`. The
/// hundred-message backlog is two strings per row and every client used to carry all of it
/// for the whole session, to answer one question: is there something in there I have not
/// read? That question needs only the newest id and who sent it, so the backlog itself now
/// streams only while the chat panel is open.
///
/// "Unread" is `latest_message_id > last_seen_chat_id && latest_sender != me`. Reading only
/// the newest message would miss an older unread one if the newest were mine — but sending
/// a global message requires the chat panel open on the global tab, and that is exactly
/// what fires `mark_chat_seen`. So a newest-message-is-mine state always comes with
/// `last_seen_chat_id` already caught up, and the two rules agree.
#[table(accessor = chat_head, public)]
pub struct ChatHead {
    #[primary_key]
    pub id: u64,
    pub latest_message_id: u64,
    pub latest_sender: Identity,
}

#[table(accessor = clan_chat_message, public)]
pub struct ClanChatMessage {
    #[primary_key]
    #[auto_inc]
    pub message_id: u64,
    #[index(btree)]
    pub clan_id: u64,
    #[index(btree)]
    pub sender_identity: Identity,
    pub sender_name: String,
    pub content: String,
    pub timestamp: Timestamp,
}

#[table(accessor = game_log, public)]
pub struct GameLog {
    #[primary_key]
    #[auto_inc]
    pub log_id: u64,
    #[index(btree)]
    pub player_id: Identity,
    pub log_type: String,
    pub planet_id: u64,
    pub planet_x: i32,
    pub planet_y: i32,
    pub timestamp: Timestamp,
    pub detail: String,
}

#[table(accessor = clan, public)]
pub struct Clan {
    #[primary_key]
    #[auto_inc]
    pub clan_id: u64,
    pub name: String,
    #[index(btree)]
    pub name_lower: String,
    pub leader: Identity,
    pub timestamp: Timestamp,
}

/// Per-player tech upgrades (0=Velocity, 1=Construction, 2=Defense, 3=Toughness,
/// 4=Conversion). Every upgrade only takes effect for planets/swarms in the area
/// of a friendly sun.
/// Upgrades are bought and owned by individual players using their own `Player.energy`.
#[table(accessor = player_upgrade, public)]
pub struct PlayerUpgrade {
    #[primary_key]
    #[auto_inc]
    pub upgrade_id: u64,
    #[index(btree)]
    pub player_id: Identity,
    pub upgrade_type: u8,
    pub level: u32,
}

/// The same levels as `PlayerUpgrade`, one row per player instead of one per type.
///
/// Exists purely to shrink what every client holds. Combat and travel previews need OTHER
/// players' tech levels — a defence level changes what an attack is predicted to do — so
/// this is the one owner-shaped table a client subscribes to in full. In the
/// row-per-upgrade shape that is five rows per player, each repeating a 32-byte `Identity`
/// and paying a row's overhead, for five small integers: ~225 bytes per player, times every
/// player, on every client, for the whole session. Here it is one ~37-byte row.
///
/// `u8` per level because `MAX_UPGRADE_LEVEL` is 100. Widen the column, not the clamp, if
/// that ever goes above 255.
///
/// `PlayerUpgrade` remains the source of truth and keeps its `upgrade_id` identity and
/// re-spec bookkeeping; this is a derived mirror, rebuilt wholesale by `put_player_tech`
/// rather than incremented, so it cannot drift. Dropping the old table is not possible
/// without `--delete-data`, which the publish scripts refuse, so it simply stops being
/// subscribed.
///
/// A row exists iff the player has at least one non-zero level; readers treat a missing
/// row as all-zeroes. Carrying all-zero rows would put one on the wire for every account
/// that never touches the tech panel, which is the cost this table exists to avoid.
#[table(accessor = player_tech, public)]
pub struct PlayerTech {
    #[primary_key]
    pub player_id: Identity,
    pub velocity: u8,
    pub construction: u8,
    pub defense: u8,
    pub toughness: u8,
    pub conversion: u8,
}

/// Cosmetic items a player owns (bought with credits). Today only skins
/// (animations) are tracked; `item_kind` is reserved for future categories.
#[table(accessor = player_unlock, public)]
pub struct PlayerUnlock {
    #[primary_key]
    #[auto_inc]
    pub unlock_id: u64,
    #[index(btree)]
    pub player_id: Identity,
    /// 0 = animation/skin (the only category today).
    pub item_kind: u8,
    /// Animation id (matches the client `ANIMATIONS` registry).
    pub item_id: u32,
}

/// Tutorial quests a player has completed. One row per (player, quest_kind).
///
/// Completion is stored rather than derived on the client: the client's planet cache is a
/// viewport window (see the chunk subscriptions in `client/src/db.ts`), so a client-side
/// check flips back to "not done" as soon as the camera moves away from the player's own
/// planets. Rows are only ever inserted, never deleted — each quest pays
/// `QUEST_REWARD_CREDITS` once per account, so `restart_player` and `reset_world` leave them
/// alone, the same way they leave credits and tech alone.
#[table(accessor = player_quest, public)]
pub struct PlayerQuest {
    #[primary_key]
    #[auto_inc]
    pub quest_row_id: u64,
    #[index(btree)]
    pub player_id: Identity,
    /// See the `QUEST_*` constants: 0 = conquer a planet, 1 = upgrade a planet, 2 = conquer a sun.
    pub quest_kind: u8,
    pub completed_at: Timestamp,
}

/// Time-limited feature access bought with credits. One row per (player, feature);
/// renewing before expiry extends the existing period rather than restarting it, so
/// a player never loses paid days by renewing early.
///
/// Public like `player_unlock`, and read client-side to lock/unlock the feature's UI.
/// The client mirror is advisory only — every gated reducer re-checks via
/// `require_feature`.
#[table(accessor = feature_subscription, public)]
pub struct FeatureSubscription {
    #[primary_key]
    #[auto_inc]
    pub subscription_id: u64,
    #[index(btree)]
    pub player_id: Identity,
    /// See the `FEATURE_*` constants. 1 = Command Center.
    pub feature_id: u32,
    /// Access lasts while this is strictly in the future. There is no expiry job.
    pub expires_at: Timestamp,
}

/// One row per ACCOUNT recording the last passed Cloudflare Turnstile check.
///
/// Keyed on the PRIMARY identity, never the device identity. A linked second device that
/// attested into its own row would write somewhere nothing reads — the same bug
/// `grant_credits` and the push-subscription cache both carry comments about.
///
/// Public so the owner's client can subscribe to its own row and refresh before it lapses.
/// It holds no secret: that an account passed a browser check at some point is not usable
/// by anyone else.
///
/// Expiry is lazy, compared against `ctx.timestamp` at the gate. There is no expiry job,
/// for the same reason `FeatureSubscription` has none: a row that has run out is
/// indistinguishable from one that was never written, so nothing has to collect it.
#[table(accessor = human_attestation, public)]
pub struct HumanAttestation {
    #[primary_key]
    pub identity: Identity,
    /// Interactive actions are allowed while this is strictly in the future.
    pub expires_at: Timestamp,
    /// When the most recent check passed. Stored alongside `expires_at` so shortening the
    /// TTL in a later publish cannot leave an old row looking fresh.
    pub verified_at: Timestamp,
}

/// Whether the browser check is enforced, as one row keyed `"attestation"`.
///
/// The switch lives in the database rather than in the module binary so that turning
/// enforcement off is a Railway variable change plus a restart, not a republish. Express
/// pushes the current value on every service connect (see `set_attestation_enforcement`),
/// derived from whether `TURNSTILE_SECRET_KEY` is configured.
///
/// A MISSING ROW MEANS NOT ENFORCING, and that default is load-bearing: a freshly published
/// database — every local dev database and the e2e test database — has no row, so the gate
/// is inert until something deliberately turns it on. Without that, the whole Playwright
/// suite would have to solve a captcha to spawn.
#[table(accessor = attestation_config)]
pub struct AttestationConfig {
    #[primary_key]
    pub key: String,
    pub enforce: bool,
}

#[table(accessor = clan_member, public)]
pub struct ClanMember {
    #[primary_key]
    #[auto_inc]
    pub member_id: u64,
    #[index(btree)]
    pub clan_id: u64,
    #[index(btree)]
    pub player_id: Identity,
    pub timestamp: Timestamp,
    /// Member rank within the clan: 0 = member, 1 = leader. The clan owner is
    /// identified by `Clan.leader` and is not represented here.
    pub role: u8,
}

#[table(accessor = clan_invite, public)]
pub struct ClanInvite {
    #[primary_key]
    #[auto_inc]
    pub invite_id: u64,
    #[index(btree)]
    pub clan_id: u64,
    #[index(btree)]
    pub to_player: Identity,
    pub from_player: Identity,
    pub timestamp: Timestamp,
}

// ── Sun tables ────────────────────────────────────────────────────────────────

#[table(accessor = sun, public, index(accessor = sun_pos, btree(columns = [position_x, position_y])))]
pub struct Sun {
    #[primary_key]
    #[auto_inc]
    pub sun_id: u64,
    /// Indexed by the `sun_pos` composite above, not per column; see `Planet.position_x`.
    pub position_x: i32,
    pub position_y: i32,
    pub owner_id: Option<Identity>,
    pub probe_count: u32,
    pub last_update_tick: Timestamp,
    /// Galaxy this sun belongs to.
    #[index(btree)]
    pub galaxy_id: u64,
    /// Mirror of `owner_id`; see `Planet.owner_key`. Written only by `put_sun` /
    /// `insert_sun`, and declared last with a default for the same migration reason.
    #[index(btree)]
    #[default(Identity::ZERO)]
    pub owner_key: Identity,
}

#[table(accessor = sun_swarm, public, index(accessor = sun_swarm_source, btree(columns = [source_x, source_y])), index(accessor = sun_swarm_target, btree(columns = [target_x, target_y])))]
pub struct SunSwarm {
    #[primary_key]
    #[auto_inc]
    pub swarm_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    pub source_sun_id: u64,
    /// Endpoints are indexed by the `sun_swarm_source` / `sun_swarm_target` composites
    /// above, not per column; see `Planet.position_x`.
    pub source_x: i32,
    pub source_y: i32,
    pub target_x: i32,
    pub target_y: i32,
    /// Indexed for the "under attack" lookup. Carries the target GALAXY id when
    /// `target_black_hole` is set, so every read must check that flag first.
    #[index(btree)]
    pub target_sun_id: u64,
    pub probe_count: u32,
    pub launch_time: Timestamp,
    pub arrival_time: Timestamp,
    /// When true the swarm targets a galaxy's black hole (at target_x/target_y),
    /// not a sun; arriving super-probes convert MEGAPROBE_COST:1 into megaprobes.
    pub target_black_hole: bool,
}

#[table(accessor = sun_swarm_arrival_schedule, scheduled(process_sun_swarm_arrival))]
pub struct SunSwarmArrivalSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub swarm_id: u64,
}

/// Drives the sun energy payout. A single repeating row at SUN_PRODUCTION_INTERVAL_MS,
/// armed by `ensure_world_loops`; each tick pays every sun owner once.
#[table(accessor = sun_production_schedule, scheduled(process_sun_production))]
pub struct SunProductionSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    /// Retired. This table used to hold one row per owned sun, each firing on its own
    /// phase, and this named the sun being paid. `process_sun_production` now tallies
    /// every owner in one pass, so there is nothing to name and the column is always 0.
    /// It stays until the next wipe: dropping a column is a data-destroying schema change
    /// and the publish scripts deliberately never pass `--delete-data`. (The btree index
    /// went with the readers; on a one-row table it indexed nothing.)
    pub sun_id: u64,
}

#[table(accessor = sun_attack_automation, public)]
pub struct SunAttackAutomation {
    #[primary_key]
    pub source_sun_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    pub target_sun_id: u64,
    /// When true the relay targets a galaxy's black hole (target_sun_id holds the
    /// target galaxy_id) and fires at `threshold` super-probes.
    pub target_black_hole: bool,
    /// Super-probe count at which a black-hole relay fires (player-configurable, within
    /// TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN..=MAX, currently 100..=10_000). Ignored for
    /// sun→sun relays (those fire at SUN_ATTACK_AUTO_THRESHOLD).
    pub threshold: u32,
}

#[table(accessor = sun_automation_schedule, scheduled(process_sun_automation))]
pub struct SunAutomationSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    #[index(btree)]
    pub sun_id: u64,
}

/// Stand-in for `None` in the `owner_key` mirror columns. The all-zero identity is not
/// reachable by any real account, so it can never collide with a player's own key.
fn unowned_key() -> Identity {
    Identity::ZERO
}

fn owner_key_of(owner: Option<Identity>) -> Identity {
    owner.unwrap_or_else(unowned_key)
}

// The ONLY four writers of the planet and sun tables. Everything else calls these, so
// the `owner_key` mirror cannot drift from `owner_id` no matter which code path flips
// ownership. A grep for `planet().planet_id().update` or `sun().insert` (and friends)
// should find nothing but these.
fn put_planet(ctx: &ReducerContext, planet: Planet) {
    ctx.db.planet().planet_id().update(Planet {
        owner_key: owner_key_of(planet.owner_id),
        ..planet
    });
}

fn insert_planet(ctx: &ReducerContext, planet: Planet) -> Planet {
    ctx.db.planet().insert(Planet {
        owner_key: owner_key_of(planet.owner_id),
        ..planet
    })
}

fn put_sun(ctx: &ReducerContext, sun: Sun) {
    ctx.db.sun().sun_id().update(Sun {
        owner_key: owner_key_of(sun.owner_id),
        ..sun
    });
}

fn insert_sun(ctx: &ReducerContext, sun: Sun) -> Sun {
    ctx.db.sun().insert(Sun {
        owner_key: owner_key_of(sun.owner_id),
        ..sun
    })
}

fn distance_grid_units(ax: i32, ay: i32, bx: i32, by: i32) -> f64 {
    let dx = (bx - ax) as f64;
    let dy = (by - ay) as f64;
    (dx * dx + dy * dy).sqrt()
}

/// Probes produced per production tick (one minute at base speed) for a planet of
/// this level: level L produces L probes/min. There is no capacity — counts grow
/// without bound. A neutral (level-0 / unowned) body produces nothing.
fn production_per_tick(level: u32) -> u32 {
    level
}

/// Energy a single owned sun grants its owner per `SUN_PRODUCTION_INTERVAL_MS` tick:
/// a base 1, plus 1 for every galaxy the owner has collapsed (`Player.collapse_count`).
///
/// This is the whole prestige mechanic and the whole reward for a win — collapsing
/// grants no energy directly, it raises this rate forever instead. Mirrored client-side
/// as `sunEnergyPerTick` in client/src/constants.ts.
fn sun_energy_per_tick(collapse_count: u32) -> u64 {
    1 + collapse_count as u64
}

/// Energy one owner earns in a single tick: their per-sun rate times the suns they hold.
///
/// `process_sun_production` pays this once per owner, where it used to pay
/// `sun_energy_per_tick` once per sun. The two agree by construction, which is the point —
/// batching the payout must not change what anyone earns.
fn sun_energy_for_owner(suns: u32, collapse_count: u32) -> u64 {
    suns as u64 * sun_energy_per_tick(collapse_count)
}

/// Probes required to upgrade a planet FROM `current_level` to the next: 100·L².
/// (L1→100, L2→400, L3→900, …)
///
/// NOT the tech curve. `tech_step_cost_quadratic` below produces the same sequence
/// 100, 400, 900, … but indexed one level apart and priced in energy, not probes.
fn upgrade_cost(current_level: u32) -> u32 {
    balance::PLANET_UPGRADE_COST_PER_LEVEL * current_level * current_level
}

// ── Tech upgrade pricing ──────────────────────────────────────────────────────
// Two curves live side by side during the re-pricing rollout: the historical linear
// one and the quadratic one that replaces it. Which is live depends on whether the
// tech re-pricing migration has run — see `tech_step_cost` / `tech_cumulative`, and
// the `AppliedMigration` doc comment for why the marker is the switch.
//
// Everything here is pure so the module's `mod tests` can cover it; tests cannot build
// a `ReducerContext`, so only the two thin selectors take one.
//
// Every level is clamped to MAX_UPGRADE_LEVEL before the arithmetic. Release builds
// have no overflow-checks, and the cumulative is cubic in the level, so an out-of-range
// value would wrap silently into an arbitrary energy grant.

/// Energy to buy the tech step FROM `level` to `level + 1` under the quadratic curve:
/// 100·(L+1)² → 100, 400, 900, 1600, … 1,000,000 at level 99.
/// Mirrored client-side as `techStepCost` in client/src/constants.ts.
fn tech_step_cost_quadratic(level: u32) -> u64 {
    let n = (level.min(MAX_UPGRADE_LEVEL) as u64) + 1;
    UPGRADE_COST_PER_LEVEL * n * n
}

/// Total energy spent reaching `level` from 0 under the quadratic curve:
/// sum_{k=1..L} 100·k² = 100·L(L+1)(2L+1)/6.
///
/// The division is exact for every L: one of L, L+1 is even, and L mod 3 picks out
/// whichever of L, 2L+1, L+1 is divisible by 3. Largest intermediate at L=100 is
/// 100·100·101·201 = 203,010,000, so u64 has room to spare.
/// Mirrored client-side as `techCumulativeCost` in client/src/constants.ts.
fn tech_cumulative_quadratic(level: u32) -> u64 {
    let l = level.min(MAX_UPGRADE_LEVEL) as u64;
    UPGRADE_COST_PER_LEVEL * (l * (l + 1) * (2 * l + 1) / 6)
}

/// FROZEN historical curve: the linear step cost 100·(L+1) that tech used before the
/// quadratic re-pricing. Live only until the re-pricing migration runs, and read by
/// nothing else afterwards. Never update this to track the live curve — the migration's
/// refund depends on it describing what players actually paid. Delete both `legacy_*`
/// functions once production is confirmed migrated.
fn legacy_tech_step_cost(level: u32) -> u64 {
    UPGRADE_COST_PER_LEVEL * (level.min(MAX_UPGRADE_LEVEL) as u64 + 1)
}

/// FROZEN historical cumulative: sum_{k=1..L} 100·k = 100·L(L+1)/2. See
/// `legacy_tech_step_cost`. This is the figure the re-pricing migration refunds.
fn legacy_tech_cumulative(level: u32) -> u64 {
    let l = level.min(MAX_UPGRADE_LEVEL) as u64;
    UPGRADE_COST_PER_LEVEL * l * (l + 1) / 2
}

// ── Perlin noise (2D, deterministic) ──────────────────────────────────────────

// Fixed permutation table (doubled for wrapping)
const PERM: [u8; 512] = {
    const P: [u8; 256] = [
        151,160,137, 91, 90, 15,131, 13,201, 95, 96, 53,194,233,  7,225,
        140, 36,103, 30, 69,142,  8, 99, 37,240, 21, 10, 23,190,  6,148,
        247,120,234, 75,  0, 26,197, 62, 94,252,219,203,117, 35, 11, 32,
         57,177, 33, 88,237,149, 56, 87,174, 20,125,136,171,168, 68,175,
         74,165, 71,134,139, 48, 27,166, 77,146,158,231, 83,111,229,122,
         60,211,133,230,220,105, 92, 41, 55, 46,245, 40,244,102,143, 54,
         65, 25, 63,161,  1,216, 80, 73,209, 76,132,187,208, 89, 18,169,
        200,196,135,130,116,188,159, 86,164,100,109,198,173,186,  3, 64,
         52,217,226,250,124,123,  5,202, 38,147,118,126,255, 82, 85,212,
        207,206, 59,227, 47, 16, 58, 17,182,189, 28, 42,223,183,170,213,
        119,248,152,  2, 44,154,163, 70,221,153,101,155,167, 43,172,  9,
        129, 22, 39,253, 19, 98,108,110, 79,113,224,232,178,185,112,104,
        218,246, 97,228,251, 34,242,193,238,210,144, 12,191,179,162,241,
         81, 51,145,235,249, 14,239,107, 49,192,214, 31,181,199,106,157,
        184, 84,204,176,115,121, 50, 45,127,  4,150,254,138,236,205, 93,
        222,114, 67, 29, 24, 72,243,141,128,195, 78, 66,215, 61,156,180,
    ];
    let mut t = [0u8; 512];
    let mut i = 0;
    while i < 512 {
        t[i] = P[i & 255];
        i += 1;
    }
    t
};

fn fade(t: f64) -> f64 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

fn lerp(t: f64, a: f64, b: f64) -> f64 {
    a + t * (b - a)
}

fn grad2d(hash: u8, x: f64, y: f64) -> f64 {
    match hash & 3 {
        0 =>  x + y,
        1 => -x + y,
        2 =>  x - y,
        _ => -x - y,
    }
}

fn perlin2d(x: f64, y: f64) -> f64 {
    let xi = (x.floor() as i32 & 255) as usize;
    let yi = (y.floor() as i32 & 255) as usize;
    let xf = x - x.floor();
    let yf = y - y.floor();
    let u = fade(xf);
    let v = fade(yf);
    let aa = PERM[PERM[xi] as usize + yi] ;
    let ab = PERM[PERM[xi] as usize + yi + 1];
    let ba = PERM[PERM[xi + 1] as usize + yi];
    let bb = PERM[PERM[xi + 1] as usize + yi + 1];
    lerp(v,
        lerp(u, grad2d(aa, xf, yf), grad2d(ba, xf - 1.0, yf)),
        lerp(u, grad2d(ab, xf, yf - 1.0), grad2d(bb, xf - 1.0, yf - 1.0)),
    )
}

/// Sample noise at grid position, returns value in roughly [-0.7, 0.7].
/// `world_seed` shifts sampling into a different part of the noise field
/// so that each world has a unique map layout.
fn noise_at(x: i32, y: i32, world_seed: u64) -> f64 {
    // Derive a large, well-distributed (x, y) offset from the world seed.
    let h1 = world_seed.wrapping_mul(0x9E3779B97F4A7C15);
    let h1 = h1 ^ (h1 >> 30);
    let h2 = h1.wrapping_mul(0xBF58476D1CE4E5B9);
    let h2 = h2 ^ (h2 >> 27);
    let x_off = (h1 & 0x7FFF) as i32;
    let y_off = (h2 & 0x7FFF) as i32;
    perlin2d((x + x_off) as f64 * NOISE_FREQUENCY, (y + y_off) as f64 * NOISE_FREQUENCY)
}

/// Deterministic hash of a grid position to a value in [0, 1).
/// Used to decide planet spawns without randomness so that galaxy generation is fully
/// reproducible for a given seed. `world_seed` ensures a different layout each world.
fn position_hash(x: i32, y: i32, world_seed: u64) -> f64 {
    // Simple integer hash (splitmix-style) producing a uniform [0,1) value
    let mut h = (x as u64).wrapping_mul(0x9E3779B97F4A7C15)
        .wrapping_add((y as u64).wrapping_mul(0x6C62272E07BB0142))
        .wrapping_add(world_seed);
    h = (h ^ (h >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
    h = (h ^ (h >> 27)).wrapping_mul(0x94D049BB133111EB);
    h = h ^ (h >> 31);
    (h & 0x000F_FFFF_FFFF_FFFF) as f64 / 0x0010_0000_0000_0000u64 as f64
}

// ── Galaxy field (deterministic spiral density) ───────────────────────────────

/// Deterministic spiral-arm count in [GALAXY_ARMS_MIN, GALAXY_ARMS_MAX] for a world.
/// Each world (seed) looks different but is fully reproducible.
fn galaxy_arms(world_seed: u64) -> u32 {
    let mut h = world_seed.wrapping_mul(0x9E3779B97F4A7C15);
    h ^= h >> 29;
    let span = (GALAXY_ARMS_MAX - GALAXY_ARMS_MIN + 1) as u64;
    GALAXY_ARMS_MIN + (h % span) as u32
}

/// Spawn probability for a planet at (x, y) in the spiral-galaxy field, in
/// [0, MAX_SPAWN_PROBABILITY]. Dense core, thinning along `arms` spiral arms toward the
/// rim; exactly 0 outside GALAXY_RADIUS. `arms` is `galaxy_arms(world_seed)`, passed in
/// so it is computed once per generation pass.
fn galaxy_density(x: i32, y: i32, world_seed: u64, arms: u32) -> f64 {
    let r = ((x as f64) * (x as f64) + (y as f64) * (y as f64)).sqrt();
    if r > GALAXY_RADIUS as f64 {
        return 0.0;
    }
    // Dense core, exponential falloff toward the rim.
    let radial = (-r / (GALAXY_RADIAL_SCALE_FRAC * GALAXY_RADIUS as f64)).exp();
    // Spiral arms: density peaks on the arm ridges, never fully empty between them.
    let arm = if arms == 0 {
        1.0
    } else {
        let theta = (y as f64).atan2(x as f64);
        // Logarithmic-spiral phase: constant along an arm, so the ridge traces a true log
        // spiral (constant pitch angle) — the natural shape of real spiral galaxies.
        let log_spiral = (r.max(1.0) / GALAXY_ARM_INNER_RADIUS).ln() / GALAXY_ARM_PITCH_TAN;
        let s = 0.5 * (arms as f64) * (log_spiral - theta) + std::f64::consts::FRAC_PI_4;
        // sin^(2N): smooth ridges peaking along the m arms (even power handles sign).
        let ridge = s.sin().powi(2 * GALAXY_ARM_WINDING_N);
        GALAXY_ARM_FLOOR + (1.0 - GALAXY_ARM_FLOOR) * ridge
    };
    // Central bulge: a bright, filled core so the arms don't pinch to a thin point at the
    // center. It fills the inter-arm gaps near the middle and tapers off into the arms.
    let bulge = (-r / (GALAXY_BULGE_SCALE_FRAC * GALAXY_RADIUS as f64)).exp();
    let structure = arm.max(bulge);
    // Local clumping texture reuses the existing noise field. Keep its amplitude modest
    // (0.6..1.0) so it adds organic clustering without washing out the spiral arms.
    let noise01 = (0.5 + 0.5 * (noise_at(x, y, world_seed) / 0.7)).clamp(0.0, 1.0);
    let texture = 0.6 + 0.4 * noise01;
    let density = MAX_SPAWN_PROBABILITY * radial * structure * texture;
    // Carve clean gaps between arms and voids: faint cells stay empty.
    if density < GALAXY_MIN_DENSITY { 0.0 } else { density }
}

/// Per-cell sun spawn test. Suns follow the SAME density field as planets (denser core,
/// along the arms, sparse on the rim, never in inter-arm voids), just much rarer — the
/// probability is `density * SUN_DENSITY_FACTOR`. `density` is `galaxy_density(x, y, ...)`.
/// The roll uses a salted seed so it is independent of the planet roll; generation gives
/// suns precedence so a sun and a planet never share a cell.
fn galaxy_spawns_sun(x: i32, y: i32, world_seed: u64, density: f64) -> bool {
    if density <= 0.0 {
        return false; // void or outside the disk
    }
    position_hash(x, y, world_seed ^ SUN_HASH_SALT) < density * SUN_DENSITY_FACTOR
}

/// True if any existing galaxy center is within `dist` of (cx, cy). Mirrors
/// `sun_exists_within` — used to keep new galaxy disks from overlapping.
/// Whether any centre in `centers` sits within `dist` of (cx, cy).
///
/// Takes the centres rather than the context because `pick_galaxy_center` tests up to
/// 2'048 candidate points against them, and reading the `galaxy` table per candidate made
/// placing the nth galaxy cost O(n) reads two thousand times over — a bill that grew with
/// every galaxy the world had ever created. Pure, so the separation rule the layout rests
/// on is testable without a database.
fn center_within(centers: &[(i32, i32)], cx: i32, cy: i32, dist: i32) -> bool {
    let d2 = (dist as i64) * (dist as i64);
    centers.iter().any(|&(gx, gy)| {
        let dx = (gx - cx) as i64;
        let dy = (gy - cy) as i64;
        dx * dx + dy * dy < d2
    })
}

/// Pick a center for a new galaxy: scattered like suns (random roll + minimum-separation
/// rejection) so the layout looks organic, while `GALAXY_MIN_SEPARATION` guarantees disks
/// never overlap. The first galaxy is pinned to (0,0); later ones are sampled in a disk
/// that grows with the galaxy count (≈ MIN_SEP·(1+√n)) so the cluster expands outward at
/// roughly constant density. A collapsed galaxy's space is naturally reused.
fn pick_galaxy_center(ctx: &ReducerContext) -> (i32, i32) {
    // Read once for the whole search. This runs inside `create_galaxy`'s transaction and
    // nothing else inserts a galaxy while it does, so the snapshot cannot go stale.
    let centers: Vec<(i32, i32)> = ctx.db.galaxy().iter().map(|g| (g.center_x, g.center_y)).collect();
    let n = centers.len();
    if n == 0 {
        return (0, 0);
    }
    let mut max_r = GALAXY_MIN_SEPARATION as f64 * (1.0 + (n as f64).sqrt());
    for _round in 0..64 {
        for _ in 0..32 {
            let ang = ctx.rng().r#gen::<f64>() * std::f64::consts::TAU;
            // sqrt of a uniform sample → uniform over the disk area.
            let rr = ctx.rng().r#gen::<f64>().sqrt() * max_r;
            let cx = (rr * ang.cos()).round() as i32;
            let cy = (rr * ang.sin()).round() as i32;
            if !center_within(&centers, cx, cy, GALAXY_MIN_SEPARATION) {
                return (cx, cy);
            }
        }
        max_r += GALAXY_MIN_SEPARATION as f64;
    }
    // Deterministic fallback (region pathologically crowded): walk out along +x until
    // a clear slot is found — always terminates and never overlaps.
    let mut k = 1;
    loop {
        let cx = k * GALAXY_MIN_SEPARATION;
        if !center_within(&centers, cx, 0, GALAXY_MIN_SEPARATION) {
            return (cx, 0);
        }
        k += 1;
    }
}

/// Create a new (not-yet-generated) galaxy: pick a non-overlapping center, seed it, place
/// its neutral black hole at the center, and kick off batched generation.
fn create_galaxy(ctx: &ReducerContext) -> u64 {
    let (cx, cy) = pick_galaxy_center(ctx);
    let seed = ctx.rng().r#gen::<u64>();
    let galaxy = ctx.db.galaxy().insert(Galaxy {
        galaxy_id: 0,
        center_x: cx,
        center_y: cy,
        seed,
        ready: false,
        // Nothing here is claimed yet, and an unclaimed galaxy takes no swarms from
        // outside. `process_galaxy_maintenance` relaxes this as players settle it, but
        // holds it at 100 for GALAXY_GRACE_PERIOD_MS regardless (see `refresh_border_tolls`).
        cross_loss_pct: 100,
        created_at: ctx.timestamp,
    });
    ctx.db.black_hole().insert(BlackHole {
        galaxy_id: galaxy.galaxy_id,
        position_x: cx,
        position_y: cy,
        owner_id: None,
        probe_count: 0,
    });
    start_galaxy_generation_for(ctx, galaxy.galaxy_id);
    galaxy.galaxy_id
}

/// (Re)start batched generation for one galaxy: mark it not-ready, clear its pending
/// bands, and enqueue the first band at the bottom of the disk (local row -GALAXY_RADIUS).
fn start_galaxy_generation_for(ctx: &ReducerContext, galaxy_id: u64) {
    if let Some(g) = ctx.db.galaxy().galaxy_id().find(galaxy_id) {
        if g.ready {
            ctx.db.galaxy().galaxy_id().update(Galaxy { ready: false, ..g });
        }
    }
    let ids: Vec<u64> = ctx.db.galaxy_gen_schedule().iter()
        .filter(|s| s.galaxy_id == galaxy_id)
        .map(|s| s.scheduled_id)
        .collect();
    for id in ids {
        ctx.db.galaxy_gen_schedule().scheduled_id().delete(id);
    }
    ctx.db.galaxy_gen_schedule().insert(GalaxyGenSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(ctx.timestamp + std::time::Duration::from_millis(GALAXY_GEN_TICK_MS)),
        galaxy_id,
        next_y: -GALAXY_RADIUS,
    });
}

/// Generate one horizontal band (local rows [next_y, next_y + band)) of one galaxy. Cells
/// use LOCAL coords relative to the galaxy center for the density/seed field, and bodies
/// are stored at ABSOLUTE coords tagged with `galaxy_id`. The center cell is reserved for
/// the black hole. Reschedules until the disk is covered, then marks the galaxy ready.
#[reducer]
pub fn process_galaxy_gen(ctx: &ReducerContext, job: GalaxyGenSchedule) {
    if !is_scheduler(ctx, "process_galaxy_gen") { return; }
    let Some(galaxy) = ctx.db.galaxy().galaxy_id().find(job.galaxy_id) else { return; };
    let (cx, cy) = (galaxy.center_x, galaxy.center_y);
    let seed = galaxy.seed;
    let arms = galaxy_arms(seed);

    let y_start = job.next_y;
    let y_end = (y_start + GALAXY_GEN_BAND_ROWS - 1).min(GALAXY_RADIUS);

    for ly in y_start..=y_end {
        for lx in -GALAXY_RADIUS..=GALAXY_RADIUS {
            if lx == 0 && ly == 0 { continue; } // reserved for the black hole
            let density = galaxy_density(lx, ly, seed, arms);
            if density <= 0.0 { continue; }
            let ax = cx + lx;
            let ay = cy + ly;
            // A sun rolls first, but only if no existing sun is too close — keeping all
            // suns' influence radii non-overlapping. Generation runs in a fixed order
            // (y then x ascending), so checking already-placed suns is deterministic.
            if galaxy_spawns_sun(lx, ly, seed, density)
                && !sun_exists_within(ctx, ax, ay, SUN_MIN_SEPARATION)
            {
                // Suns take precedence — a planet is never placed on this cell.
                insert_sun(ctx, Sun {
                    sun_id: 0,
                    owner_key: unowned_key(),
                    position_x: ax,
                    position_y: ay,
                    owner_id: None,
                    probe_count: initial_neutral_probe_count(ctx, ax, ay, cx, cy),
                    last_update_tick: ctx.timestamp,
                    galaxy_id: galaxy.galaxy_id,
                });
            } else if position_hash(lx, ly, seed) < density {
                insert_planet(ctx, Planet {
                    planet_id: 0,
                    owner_key: unowned_key(),
                    owner_id: None,
                    position_x: ax,
                    position_y: ay,
                    probe_count: initial_neutral_probe_count(ctx, ax, ay, cx, cy),
                    level: 1,
                    last_update_tick: ctx.timestamp,
                    galaxy_id: galaxy.galaxy_id,
                });
            }
        }
    }

    let next_y = y_end + 1;
    if next_y > GALAXY_RADIUS {
        // Whole disk covered — open the galaxy for spawning.
        if let Some(g) = ctx.db.galaxy().galaxy_id().find(job.galaxy_id) {
            ctx.db.galaxy().galaxy_id().update(Galaxy { ready: true, ..g });
        }
    } else {
        ctx.db.galaxy_gen_schedule().insert(GalaxyGenSchedule {
            scheduled_id: 0,
            scheduled_at: ScheduleAt::Time(ctx.timestamp + std::time::Duration::from_millis(GALAXY_GEN_TICK_MS)),
            galaxy_id: job.galaxy_id,
            next_y,
        });
    }
}

/// Pick a home position for a new spawn within `galaxy_id`: a random neutral planet inside
/// that galaxy's outer spawn ring (radius >= GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS
/// from its center) that is clear of every other player — no home within PLAYER_SPAWN_SPACING
/// and no enemy-owned planet within SPAWN_ENEMY_CLEAR_RADIUS. Returns `None` when the ring
/// has no clear neutral planet; players are NEVER placed outside the ring (deeper toward the
/// core, where neutral defenses climb) — the caller provisions a fresh galaxy instead.
/// (Rejection grids stay global; other galaxies are far enough that their homes/planets never
/// fall inside these small radii.)
fn find_spawn_planet(ctx: &ReducerContext, galaxy_id: u64) -> Option<Vec2> {
    let (gcx, gcy) = galaxy_center(ctx, galaxy_id);
    let (bodies, homes) = spawn_search_inputs(ctx, galaxy_id);

    let clear_rim = clear_ring_candidates(&bodies, &homes, gcx, gcy);
    if clear_rim.is_empty() {
        return None;
    }
    // Draw from the whole list, never the first hit — see `clear_ring_candidates`.
    let idx = ctx.rng().gen_range(0..clear_rim.len());
    Some(clear_rim[idx].clone())
}

/// Whether `galaxy_id`'s ring can currently take a spawn, without building the full candidate
/// list or touching the RNG. What the maintenance tick asks; `find_spawn_planet` is what the
/// join path uses.
fn galaxy_has_spawn_room(ctx: &ReducerContext, galaxy_id: u64) -> bool {
    let (gcx, gcy) = galaxy_center(ctx, galaxy_id);
    let (bodies, homes) = spawn_search_inputs(ctx, galaxy_id);
    has_spawn_room(&bodies, &homes, gcx, gcy)
}

/// The rows both spawn searches work from: this galaxy's planets, plus the LIVE player
/// homes near enough to reject a candidate among them (`homes_near_galaxy`).
///
/// Reads only `galaxy_id`'s planets through the index rather than scanning the whole world.
/// That is equivalent because every rejection radius is tiny next to the gap between galaxies:
/// centres sit `GALAXY_MIN_SEPARATION` apart and every planet is within `GALAXY_RADIUS` of its
/// own centre, so two planets in different galaxies are at least
/// `GALAXY_MIN_SEPARATION - 2 * GALAXY_RADIUS` = 1536 GU apart, against a
/// `SPAWN_ENEMY_CLEAR_RADIUS` of 20 and a `PLAYER_SPAWN_SPACING` of 24. A foreign planet could
/// never have rejected a candidate here, and `a_planet_in_another_galaxy_never_rejects_a_candidate`
/// pins that.
fn spawn_search_inputs(ctx: &ReducerContext, galaxy_id: u64) -> (Vec<SpawnBody>, Vec<(i32, i32)>) {
    let homes = blocking_homes(homes_near_galaxy(ctx, galaxy_id).into_iter());
    // A meteorite is a valid target but never a home — it vanishes within the hour.
    let meteorites = meteorite_planet_ids(ctx);
    let bodies: Vec<SpawnBody> = ctx.db.planet().galaxy_id().filter(galaxy_id)
        .map(|p| SpawnBody {
            x: p.position_x,
            y: p.position_y,
            owned: p.owner_id.is_some(),
            in_galaxy: true,
            meteorite: meteorites.contains(&p.planet_id),
        })
        .collect();
    (bodies, homes)
}

/// Player rows whose home is near enough to `galaxy_id` to reject a spawn candidate in it,
/// as `(eliminated, home_x, home_y)`.
///
/// Read through the `home_x` index rather than scanning `player`, for the same reason the
/// planets above are read through `galaxy_id` — and with more at stake. `player` rows are
/// never deleted, so that scan grew with every account the game had ever issued, decayed
/// guests included, and it runs on the 30 s maintenance tick once per galaxy tried, plus
/// on every join and every respawn.
///
/// The window is the galaxy's disk grown by `PLAYER_SPAWN_SPACING`, which is a superset of
/// what can matter: a candidate lies within `GALAXY_RADIUS` of the centre and a home
/// rejects one only within `PLAYER_SPAWN_SPACING` of it. It is a bounding box rather than
/// a circle, so it keeps a few homes too far away to reject anything; the distance test
/// downstream is unchanged and simply never rejects on them.
///
/// A galaxy id with no row yields nothing, which is equivalent rather than merely safe:
/// the planet read below is scoped to the same id, so there are no candidates for a home
/// to reject either way.
fn homes_near_galaxy(ctx: &ReducerContext, galaxy_id: u64) -> Vec<(bool, i32, i32)> {
    let Some(galaxy) = ctx.db.galaxy().galaxy_id().find(galaxy_id) else {
        return Vec::new();
    };
    let reach = SPAWN_HOME_SEARCH_REACH;
    ctx.db.player().home_x()
        .filter((galaxy.center_x - reach)..=(galaxy.center_x + reach))
        .filter(|p| (p.home_y - galaxy.center_y).abs() <= reach)
        .map(|p| (p.eliminated, p.home_x, p.home_y))
        .collect()
}

/// The homes a spawn candidate must keep `PLAYER_SPAWN_SPACING` clear of, out of
/// `(eliminated, home_x, home_y)` for the player rows `homes_near_galaxy` selected.
///
/// Eliminated players are dropped. Their home is not a place anybody lives: `process_guest_decay`
/// and `restart_player` release every planet they held and never touch `home_x`/`home_y`, and if
/// they do come back `respawn_player` picks them a fresh home from scratch. Keeping the stale
/// coordinate in the grid retired the spot for good — and since a decayed guest's `player` row is
/// never deleted, a galaxy accumulated these until its whole ring was blocked. It then failed
/// `find_spawn_planet` forever, however many of its planets had gone back to neutral, so the
/// maintenance tick provisioned a fresh galaxy instead of reusing it.
///
/// Split out of `spawn_search_inputs` so the exclusion is unit-testable, like
/// `countable_planets` is for meteorites: a test world's players are all live, so an
/// end-to-end test cannot tell whether this filter is applied.
fn blocking_homes(players: impl Iterator<Item = (bool, i32, i32)>) -> Vec<(i32, i32)> {
    players
        .filter(|(eliminated, _, _)| !eliminated)
        .map(|(_, x, y)| (x, y))
        .collect()
}

/// One planet as the spawn search sees it, flattened out of the `planet` table so the
/// selection logic stays pure and testable.
///
/// `owned` feeds the enemy-territory grid and is honoured for EVERY body, including ones
/// outside the galaxy being searched; `in_galaxy` gates candidacy alone. `meteorite` also
/// bars candidacy only — a meteorite is real enemy territory while it lasts, it just cannot
/// be a home.
#[derive(Clone, Copy, Debug, PartialEq)]
struct SpawnBody {
    x: i32,
    y: i32,
    owned: bool,
    in_galaxy: bool,
    meteorite: bool,
}

/// Every body that could be a joining player's home: inside the searched galaxy, neutral,
/// not a meteorite, out in the spawn ring, and clear of both every existing home
/// (`PLAYER_SPAWN_SPACING`) and every owned planet (`SPAWN_ENEMY_CLEAR_RADIUS`).
///
/// Pure core of `find_spawn_planet`. It returns the WHOLE list because the caller draws from
/// it uniformly: stopping at the first hit would pile every spawn onto whichever body the
/// scan happened to reach first. `has_spawn_room` is the boolean-only counterpart, for
/// callers that only need to know whether the ring can take anyone.
///
/// Both rejection grids are built in full before any candidate is tested. Fusing the two
/// passes would let a candidate through whenever the owned planet that should have rejected
/// it sits later in `bodies` — hence the order-independence tests.
fn clear_ring_candidates(
    bodies: &[SpawnBody],
    homes: &[(i32, i32)],
    gcx: i32,
    gcy: i32,
) -> Vec<Vec2> {
    let rejection = SpawnRejection::build(bodies, homes);
    eligible_ring_bodies(bodies, gcx, gcy)
        .filter(|b| rejection.is_clear(b.x, b.y))
        .map(|b| Vec2 { x: b.x, y: b.y })
        .collect()
}

/// Whether the searched galaxy's ring can currently take a spawn at all.
///
/// Same predicate as `clear_ring_candidates`, stopping at the first clear body — `any` is
/// short-circuiting, so a galaxy with room usually costs a handful of checks instead of a
/// full pass plus a Vec. It still builds both rejection grids in full first, because a
/// candidate can be rejected by an owned planet appearing anywhere in `bodies`.
///
/// This is the only place allowed to stop early: the real spawn path draws uniformly and must
/// see every candidate. `has_spawn_room_agrees_with_the_candidate_list` pins the two together.
fn has_spawn_room(bodies: &[SpawnBody], homes: &[(i32, i32)], gcx: i32, gcy: i32) -> bool {
    let rejection = SpawnRejection::build(bodies, homes);
    eligible_ring_bodies(bodies, gcx, gcy).any(|b| rejection.is_clear(b.x, b.y))
}

/// Bodies that could be a home before the proximity rules are applied: in the searched galaxy,
/// neutral, not a meteorite, and out in the spawn ring.
fn eligible_ring_bodies<'a>(
    bodies: &'a [SpawnBody],
    gcx: i32,
    gcy: i32,
) -> impl Iterator<Item = &'a SpawnBody> + 'a {
    let spawn_min_radius = (GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS as f64).max(0.0);
    let rim_min2 = (spawn_min_radius * spawn_min_radius) as i64;
    bodies.iter().filter(move |b| {
        if !b.in_galaxy || b.owned || b.meteorite {
            return false;
        }
        let ddx = (b.x - gcx) as i64;
        let ddy = (b.y - gcy) as i64;
        ddx * ddx + ddy * ddy >= rim_min2
    })
}

/// The two spatial grids a spawn candidate is tested against: existing player homes
/// (`PLAYER_SPAWN_SPACING`) and owned planets (`SPAWN_ENEMY_CLEAR_RADIUS`).
///
/// Both are built in full before any candidate is tested. Testing while filling would let a
/// candidate through whenever the owned planet that should have rejected it sits later in
/// `bodies` — the order-independence tests exist for exactly that.
struct SpawnRejection {
    home_cell: i32,
    homes: HashMap<(i32, i32), Vec<(i32, i32)>>,
    enemy_cell: i32,
    owned: HashMap<(i32, i32), Vec<(i32, i32)>>,
}

impl SpawnRejection {
    fn build(bodies: &[SpawnBody], homes: &[(i32, i32)]) -> Self {
        let home_cell = PLAYER_SPAWN_SPACING.max(1);
        let mut home_grid: HashMap<(i32, i32), Vec<(i32, i32)>> = HashMap::new();
        for &(hx, hy) in homes {
            let key = (hx.div_euclid(home_cell), hy.div_euclid(home_cell));
            home_grid.entry(key).or_default().push((hx, hy));
        }

        let enemy_cell = SPAWN_ENEMY_CLEAR_RADIUS.max(1);
        let mut owned_grid: HashMap<(i32, i32), Vec<(i32, i32)>> = HashMap::new();
        for b in bodies {
            if b.owned {
                let key = (b.x.div_euclid(enemy_cell), b.y.div_euclid(enemy_cell));
                owned_grid.entry(key).or_default().push((b.x, b.y));
            }
        }

        Self { home_cell, homes: home_grid, enemy_cell, owned: owned_grid }
    }

    /// No home within `PLAYER_SPAWN_SPACING` and no owned planet within
    /// `SPAWN_ENEMY_CLEAR_RADIUS`.
    fn is_clear(&self, x: i32, y: i32) -> bool {
        !self.home_within(x, y) && !self.owned_within(x, y)
    }

    fn home_within(&self, cx: i32, cy: i32) -> bool {
        let min_dist = PLAYER_SPAWN_SPACING as f64;
        Self::neighbours(&self.homes, self.home_cell, cx, cy).any(|(hx, hy)| {
            let ddx = (hx - cx) as f64;
            let ddy = (hy - cy) as f64;
            (ddx * ddx + ddy * ddy).sqrt() < min_dist
        })
    }

    fn owned_within(&self, cx: i32, cy: i32) -> bool {
        let r2 = (SPAWN_ENEMY_CLEAR_RADIUS as i64) * (SPAWN_ENEMY_CLEAR_RADIUS as i64);
        Self::neighbours(&self.owned, self.enemy_cell, cx, cy).any(|(px, py)| {
            let ddx = (px - cx) as i64;
            let ddy = (py - cy) as i64;
            ddx * ddx + ddy * ddy <= r2
        })
    }

    /// Every point in the 3x3 block of cells around (cx, cy). The cell size is the rejection
    /// radius, so nothing outside that block can be close enough to matter.
    fn neighbours<'a>(
        grid: &'a HashMap<(i32, i32), Vec<(i32, i32)>>,
        cell: i32,
        cx: i32,
        cy: i32,
    ) -> impl Iterator<Item = (i32, i32)> + 'a {
        let cell_x = cx.div_euclid(cell);
        let cell_y = cy.div_euclid(cell);
        (-1..=1).flat_map(move |dx| (-1..=1).map(move |dy| (dx, dy)))
            .filter_map(move |(dx, dy)| grid.get(&(cell_x + dx, cell_y + dy)))
            .flat_map(|bucket| bucket.iter().copied())
    }
}

/// Make `pos` the owner's home planet and guarantee a fair starter pocket of neutral
/// planets around it. The galaxy is already generated, so this only claims the home tile
/// (which already exists, since spawns land on existing planets) and tops up nearby
/// neutral planets if the surrounding arm is too sparse.
fn establish_home(ctx: &ReducerContext, pos: &Vec2, owner: Identity, galaxy_id: u64) {
    let (gcx, gcy) = galaxy_center(ctx, galaxy_id);
    // Claim (or create) the home planet — never steal another player's planet.
    if let Some(existing) = ctx.db.planet().planet_pos().filter((pos.x, pos.y)).next() {
        if existing.owner_id.is_none() || existing.owner_id == Some(owner) {
            put_planet(ctx, Planet {
                owner_id: Some(owner),
                probe_count: HOME_PLANET_START_PROBES,
                level: 1,
                last_update_tick: ctx.timestamp,
                ..existing
            });
        }
    } else {
        insert_planet(ctx, Planet {
            planet_id: 0,
            owner_key: owner_key_of(Some(owner)),
            owner_id: Some(owner),
            position_x: pos.x,
            position_y: pos.y,
            probe_count: HOME_PLANET_START_PROBES,
            level: 1,
            last_update_tick: ctx.timestamp,
            galaxy_id,
        });
    }

    // Guarantee at least STARTER_CLUSTER_MIN_PLANETS neutral planets within
    // STARTER_CLUSTER_RADIUS, generating extras if the arm is sparse.
    let r = STARTER_CLUSTER_RADIUS;
    let r2 = (r * r) as i64;
    let x_min = pos.x - r;
    let x_max = pos.x + r;
    let mut occupied: HashSet<(i32, i32)> = ctx.db.planet().planet_pos()
        .filter(x_min..=x_max)
        .filter(|p| (p.position_y - pos.y).abs() <= r)
        .map(|p| (p.position_x, p.position_y))
        .collect();
    // Never drop a starter planet on a sun's cell.
    for s in ctx.db.sun().sun_pos().filter(x_min..=x_max).filter(|s| (s.position_y - pos.y).abs() <= r) {
        occupied.insert((s.position_x, s.position_y));
    }
    // Meteorites count as occupied above (nothing may be dropped on one) but not as
    // starter planets: the pocket has to still be there in an hour.
    let meteorites = meteorite_planet_ids(ctx);
    let mut neutral_nearby = ctx.db.planet().planet_pos()
        .filter(x_min..=x_max)
        .filter(|p| {
            if p.owner_id.is_some() { return false; }
            if meteorites.contains(&p.planet_id) { return false; }
            let dx = (p.position_x - pos.x) as i64;
            let dy = (p.position_y - pos.y) as i64;
            dx * dx + dy * dy <= r2
        })
        .count() as u32;

    if neutral_nearby < STARTER_CLUSTER_MIN_PLANETS {
        let mut candidates: Vec<(i32, i32, i64)> = Vec::new();
        for dx in -r..=r {
            for dy in -r..=r {
                if dx == 0 && dy == 0 { continue; }
                let d2 = (dx * dx + dy * dy) as i64;
                if d2 > r2 { continue; }
                candidates.push((pos.x + dx, pos.y + dy, d2));
            }
        }
        candidates.sort_by_key(|c| c.2);
        for (x, y, _) in candidates {
            if neutral_nearby >= STARTER_CLUSTER_MIN_PLANETS { break; }
            if occupied.contains(&(x, y)) { continue; }
            insert_planet(ctx, Planet {
                planet_id: 0,
                owner_key: unowned_key(),
                owner_id: None,
                position_x: x,
                position_y: y,
                probe_count: initial_neutral_probe_count(ctx, x, y, gcx, gcy),
                level: 1,
                last_update_tick: ctx.timestamp,
                galaxy_id,
            });
            occupied.insert((x, y));
            neutral_nearby += 1;
        }
    }
}

/// Returns (materialized_count, new_last_update_tick).
/// The timestamp advances by exactly the consumed ticks, preserving partial progress.
fn apply_production_with_interval(planet: &Planet, now: Timestamp, interval_ms: u64, rate: u32) -> (u32, Timestamp) {
    let now_ms = now
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis();
    let tick_ms = planet.last_update_tick
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis();
    let (count, elapsed_consumed_ms) = compute_production_with_interval(
        planet.probe_count,
        rate,
        planet.owner_id.is_some(),
        now_ms.saturating_sub(tick_ms) as u64,
        interval_ms,
    );
    if elapsed_consumed_ms == 0 {
        return (count, planet.last_update_tick);
    }
    let new_tick = planet.last_update_tick + std::time::Duration::from_millis(elapsed_consumed_ms);
    (count, new_tick)
}

/// Pure production math — no DB or Timestamp dependency, fully testable.
/// Returns (new_probe_count, consumed_ms).
#[cfg(test)]
fn compute_production(probe_count: u32, level: u32, has_owner: bool, elapsed_ms: u64) -> (u32, u64) {
    let rate = production_per_tick(level);
    compute_production_with_interval(probe_count, rate, has_owner, elapsed_ms, PROBE_PRODUCTION_INTERVAL_MS)
}

/// Pure production math with custom interval and per-tick rate.
/// There is no capacity and no decay: an owned body gains `rate` probes per elapsed
/// interval, without bound. `rate == 0` (a neutral/unowned body) produces nothing.
fn compute_production_with_interval(
    probe_count: u32,
    rate: u32,
    has_owner: bool,
    elapsed_ms: u64,
    interval_ms: u64,
) -> (u32, u64) {
    // Production (or idle) uses the production interval, which the Construction
    // upgrade may shorten.
    let ticks = (elapsed_ms / interval_ms) as u32;
    if ticks == 0 {
        return (probe_count, 0);
    }
    let consumed_ms = ticks as u64 * interval_ms;
    let count = if has_owner {
        probe_count.saturating_add(ticks.saturating_mul(rate))
    } else {
        probe_count
    };
    (count, consumed_ms)
}

/// Command Center CPU regained by `now_ms`, and the tick that value is stamped at.
///
/// The same shape as `compute_production_with_interval` and for the same reason: the pool
/// advances in whole points and the tick advances by exactly the points consumed, so a
/// spend every few seconds does not round the remainder away and starve the regen. Once
/// the pool is full the remainder is meaningless, so the tick snaps to `now_ms` rather
/// than trailing however long the player was away.
///
/// Pure: no DB, no Timestamp. `cpu_tick_ms == 0` means "never stamped", which elapses to
/// all of time and clamps to `CPU_MAX` — the column default and `empty_player_private`
/// both lean on that to hand out a full pool without a migration.
fn apply_cpu_regen(cpu: u32, cpu_tick_ms: u64, now_ms: u64) -> (u32, u64) {
    if cpu >= CPU_MAX {
        return (CPU_MAX, now_ms);
    }
    let elapsed_ms = now_ms.saturating_sub(cpu_tick_ms);
    let gained = (elapsed_ms / CPU_REGEN_INTERVAL_MS).min(CPU_MAX as u64) as u32;
    if gained == 0 {
        return (cpu, cpu_tick_ms);
    }
    let pool = cpu.saturating_add(gained);
    if pool >= CPU_MAX {
        return (CPU_MAX, now_ms);
    }
    (pool, cpu_tick_ms + gained as u64 * CPU_REGEN_INTERVAL_MS)
}

/// CPU spendable now. The read-only half of `apply_cpu_regen`, for the gate and for
/// anything that must not write.
fn cpu_available(cpu: u32, cpu_tick_ms: u64, now_ms: u64) -> u32 {
    apply_cpu_regen(cpu, cpu_tick_ms, now_ms).0
}

/// Burst-rate tokens regained by `now_ms`, and the tick that value is stamped at.
///
/// The same arithmetic as `apply_cpu_regen` immediately above, kept as a separate function
/// on purpose: see the "Burst-rate meter" comment by `ACTION_BUDGET_MAX` for why these two
/// must not be folded into one generic helper. Pure: no DB, no Timestamp.
///
/// Unlike the CPU pool, `tick_ms == 0` is not a "hand out a full bucket" sentinel — a fresh
/// row is constructed full by `action_meter`, so this only ever sees a real stamp.
fn apply_action_regen(tokens: u32, tick_ms: u64, now_ms: u64) -> (u32, u64) {
    if tokens >= ACTION_BUDGET_MAX {
        return (ACTION_BUDGET_MAX, now_ms);
    }
    let elapsed_ms = now_ms.saturating_sub(tick_ms);
    let gained = (elapsed_ms / ACTION_REGEN_INTERVAL_MS).min(ACTION_BUDGET_MAX as u64) as u32;
    if gained == 0 {
        return (tokens, tick_ms);
    }
    let pool = tokens.saturating_add(gained);
    if pool >= ACTION_BUDGET_MAX {
        return (ACTION_BUDGET_MAX, now_ms);
    }
    (pool, tick_ms + gained as u64 * ACTION_REGEN_INTERVAL_MS)
}

/// How long a lockout lasts for a player who has now tripped the gate `violations` times.
/// Saturates at the last step rather than growing without bound: a permanent lockout is a
/// ban, and a ban should be a decision someone makes, not something a loop arrives at.
fn action_lockout_ms(violations: u32) -> u64 {
    let step = (violations.max(1) - 1) as usize;
    ACTION_LOCKOUT_MS[step.min(ACTION_LOCKOUT_MS.len() - 1)]
}

/// What the gate should do about one call, and what to persist if anything.
#[derive(Debug, PartialEq)]
enum RateDecision {
    /// Within budget. Store these two on the meter and run the reducer.
    Allow { tokens: u32, tick_ms: u64 },
    /// Inside an existing lockout. Refuse and write NOTHING — a script hammering through a
    /// ten-minute lockout would otherwise rewrite the row on every call.
    Locked,
    /// The bucket just ran dry. Refuse, and persist these.
    Trip { violations: u32, locked_until_ms: u64 },
}

/// The whole gate, as one pure function over the meter's columns plus the clock, so
/// `mod tests` can drive every branch without a `ReducerContext`.
fn rate_decision(meter: &PlayerActionMeter, now_ms: u64) -> RateDecision {
    if now_ms < meter.locked_until_ms {
        return RateDecision::Locked;
    }
    let (tokens, tick_ms) = apply_action_regen(meter.tokens, meter.tick_ms, now_ms);
    if tokens > 0 {
        // Spending the last token is still an Allow. The trip happens on the call that
        // finds the bucket already empty, so a player who uses exactly their budget and
        // stops is never penalised.
        return RateDecision::Allow { tokens: tokens - 1, tick_ms };
    }
    // The ladder resets after a quiet spell. Measured from the last trip, not from the
    // lockout's end, so the decay window is the same length whatever step it was on.
    let decayed = now_ms.saturating_sub(meter.last_trip_ms) >= ACTION_VIOLATION_DECAY_MS;
    let violations = if decayed { 1 } else { meter.violations.saturating_add(1) };
    RateDecision::Trip {
        violations,
        locked_until_ms: now_ms.saturating_add(action_lockout_ms(violations)),
    }
}

/// Linear proximity-to-core factor in [0, 1] used to scale gameplay quantities toward
/// the galaxy center (cx, cy). It stays 0 throughout the outer spawn ring (radius >=
/// GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS) so the ring sees uniform rim conditions,
/// then ramps linearly to 1 at the core.
fn core_proximity(x: i32, y: i32, cx: i32, cy: i32) -> f64 {
    let dist = distance_grid_units(x, y, cx, cy);
    let ring_radius = GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS as f64;
    if ring_radius <= 0.0 {
        return 0.0;
    }
    (1.0 - dist / ring_radius).clamp(0.0, 1.0)
}

/// Initial probe count for a freshly-generated neutral planet, scaled by proximity
/// to its galaxy center (cx, cy): both the lower and upper bounds of the random roll grow
/// linearly toward the core — lower from NEUTRAL_PROBE_RIM_MIN to NEUTRAL_PROBE_CORE_MIN,
/// upper from NEUTRAL_PROBE_RIM_MAX to NEUTRAL_PROBE_CORE_MAX — so core planets are far
/// more valuable and contested. The scaling is flat at the rim values across the outer spawn
/// ring (radius >= GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS) and only ramps inside it
/// (see `core_proximity`). The roll is in `lower..=upper`.
fn initial_neutral_probe_count(ctx: &ReducerContext, x: i32, y: i32, cx: i32, cy: i32) -> u32 {
    let proximity = core_proximity(x, y, cx, cy);
    let lower = (NEUTRAL_PROBE_RIM_MIN as f64
        + (NEUTRAL_PROBE_CORE_MIN - NEUTRAL_PROBE_RIM_MIN) as f64 * proximity)
        .round() as u32;
    let upper = (NEUTRAL_PROBE_RIM_MAX as f64
        + (NEUTRAL_PROBE_CORE_MAX - NEUTRAL_PROBE_RIM_MAX) as f64 * proximity)
        .round() as u32;
    random_u32(ctx, lower, upper)
}

/// Speed multiplier for a swarm based on the source's distance from its galaxy
/// center (cx, cy): flat 4× across the outer spawn band, then ramps down linearly to 0.25×
/// at the core (see `core_proximity`). Independent of swarm size.
fn swarm_speed_multiplier(source_x: i32, source_y: i32, cx: i32, cy: i32) -> f64 {
    let proximity = core_proximity(source_x, source_y, cx, cy);
    balance::SWARM_SPEED_RIM - balance::SWARM_SPEED_RANGE * proximity
}

/// Pure math: travel time in ms given distance in grid units and the source's
/// position relative to its galaxy center (cx, cy). Baseline is
/// `dist_gu · PROBE_PRODUCTION_INTERVAL_MS` (1 tile = 60 s); the distance-from-center
/// speed multiplier divides that, so rim swarms are fast and core swarms are slow.
fn compute_travel_time_ms(dist_gu: f64, source_x: i32, source_y: i32, cx: i32, cy: i32) -> u64 {
    (dist_gu * PROBE_PRODUCTION_INTERVAL_MS as f64
        / swarm_speed_multiplier(source_x, source_y, cx, cy)) as u64
}

/// Pure math: the border toll of a galaxy that is `owned_fraction` claimed. What counts as
/// claimed, and how the bodies are weighted against each other, is `owned_fraction_of`.
///
/// The curve is `100 · (1 - p^k)` with `k` fixed by the two anchors, so an unclaimed galaxy
/// destroys everything, one at CROSS_GALAXY_LOSS_ANCHOR_POP destroys
/// CROSS_GALAXY_LOSS_ANCHOR_PCT, and a fully claimed one destroys nothing. A galaxy nobody
/// has settled is therefore off limits to outsiders, and the more of it is claimed the
/// cheaper it is to reach — the toll measures how much there is to invade, so a fresh
/// galaxy (which is where joining players land) cannot be farmed from a neighbouring
/// empire, and a crowded one is the one worth attacking.
///
/// TRUNCATES rather than rounds. The curve sits above 99.5 for everything under ~20%
/// claimed, and galaxies stop taking spawns at GALAXY_OCCUPANCY_FULL, so rounding to
/// nearest would report 100 — unreachable — for very nearly every galaxy in the world.
/// Truncating reserves 100 for a galaxy that is literally unowned: one claimed sun already
/// brings it to 99.
///
/// The result is stored on `Galaxy.cross_loss_pct` and read from there by everything else,
/// including the client; nothing recomputes this curve.
fn cross_galaxy_loss_pct(owned_fraction: f64) -> u32 {
    // NaN is checked before the clamp because `clamp` passes it through, and `powf` then
    // carries it to the `as u32` cast — which saturates NaN to 0, i.e. silently opens the
    // border wide. Nothing produces a NaN fraction today; the cast is what makes it worth
    // one line to be sure.
    if owned_fraction.is_nan() {
        return balance::UNREACHABLE_LOSS_PCT;
    }
    let p = owned_fraction.clamp(0.0, 1.0);
    // ln(1 - anchor_pct/100) / ln(anchor_pop): the exponent that puts the curve through
    // the anchor. Derived rather than written out so the two anchors stay the only knobs.
    let survive_at_anchor = 1.0 - CROSS_GALAXY_LOSS_ANCHOR_PCT as f64 / 100.0;
    let k = survive_at_anchor.ln() / CROSS_GALAXY_LOSS_ANCHOR_POP.ln();
    (100.0 * (1.0 - p.powf(k))) as u32
}

/// Pure math: the border toll for a galaxy of the given age, folding the grace period on top
/// of `cross_galaxy_loss_pct`. Younger than `GALAXY_GRACE_PERIOD_MS` reads as fully
/// unreachable regardless of `owned_fraction` — a galaxy gets that long to settle before
/// anyone outside can invade it. Older galaxies fall straight through to the normal curve.
fn galaxy_border_toll(age_ms: u64, owned_fraction: f64) -> u32 {
    if age_ms < GALAXY_GRACE_PERIOD_MS {
        return 100;
    }
    cross_galaxy_loss_pct(owned_fraction)
}

/// Pure math: the size a swarm actually flies with. Crossing into another galaxy destroys
/// `loss_pct`% of the launched probes, floored; `loss_pct` is 0 for a launch that stays
/// inside one galaxy. The source pays the full `probe_count` either way — the loss is the
/// crossing, not a refund. Applied at LAUNCH, so a swarm row always carries the count that
/// will arrive and `probe_count` stays constant in flight.
///
/// Fewer than `min_payload_for(1, loss_pct)` units crossing therefore arrive as NOTHING.
/// There used to be a `.max(1)` here to avoid that, and it made the toll optional: a
/// payload of 1 arrived intact, so anyone sending one unit at a time paid nothing. Reached
/// without scripting through a sun→sun relay, which fires at SUN_ATTACK_AUTO_THRESHOLD.
/// The launch paths gate on `min_payload_for` instead, so a swarm that would vanish is
/// refused rather than silently swallowed.
fn apply_cross_galaxy_loss(probe_count: u32, loss_pct: u32) -> u32 {
    if loss_pct == 0 {
        return probe_count;
    }
    if loss_pct >= 100 {
        return 0;
    }
    // u64 intermediate: probe_count * 100 would overflow u32 past ~43M.
    ((probe_count as u64 * (100 - loss_pct) as u64) / 100) as u32
}

/// Pure math: the smallest payload a source must field for at least ONE unit to survive
/// the border AND convert, given a tier-up conversion costing `unit_cost` per unit.
///
/// Within a galaxy that is just `unit_cost`. Across a border the toll is taken at launch
/// and the conversion floors on arrival, so the two compound: `unit_cost` super-probes'
/// worth of probes crossing a 90% border arrives as a tenth of `unit_cost`, which converts
/// to zero and is lost outright. The launch reducers and the automation thresholds both
/// gate on this so that failure mode is unreachable.
///
/// `None` when `loss_pct` is 100: nothing survives that border at any payload, so there is
/// no floor to state and every caller refuses the launch outright.
///
/// Rounds UP: a floor one probe short of a full conversion is the bug this exists to
/// prevent. At unit_cost 100 and the anchor toll of 90% this is 1000.
///
/// Mirrored client-side as `minPayloadFor` in client/src/constants.ts.
fn min_payload_for(unit_cost: u32, loss_pct: u32) -> Option<u32> {
    if loss_pct == 0 {
        return Some(unit_cost);
    }
    if loss_pct >= 100 {
        return None;
    }
    let survive_pct = (100 - loss_pct) as u64;
    Some(((unit_cost as u64 * 100).div_ceil(survive_pct)) as u32)
}

/// The lowest legal threshold for a tier-up attack automation, given the conversion's
/// `unit_cost` and the toll at the target galaxy's border.
///
/// An automation drains its source in full on every firing, so a threshold below the
/// payload floor does not merely under-perform — it converts to zero on arrival and burns
/// the source's entire output, on a timer, forever. This is the gate that makes that
/// unreachable, at set time and again at firing time (legacy rows written before the gate
/// existed simply accumulate to the floor instead of wasting).
///
/// `None` for an unreachable target; see `min_payload_for`.
///
/// Mirrored client-side as `tieredThresholdFloor` in client/src/constants.ts.
fn tiered_threshold_floor(unit_cost: u32, loss_pct: u32) -> Option<u32> {
    Some(min_payload_for(unit_cost, loss_pct)?.max(TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN))
}

/// The threshold a planet attack automation actually fires at: its stored `threshold`,
/// raised to the conversion floor when the target is a sun (probes convert 100:1 there).
/// Planet→planet relays convert nothing, so their stored threshold stands as written.
///
/// Read by both the firing check and the scheduler so the two always agree on the number
/// they are waiting for.
///
/// `None` when the target sits in a galaxy the relay cannot reach: no payload arrives as
/// anything there, so the relay holds its probes instead of launching them into a border
/// that eats them and getting itself deleted for the failure.
fn effective_planet_attack_threshold(
    ctx: &ReducerContext,
    auto: &AttackAutomation,
    source_galaxy_id: u64,
) -> Option<u32> {
    let target_galaxy_id = if auto.target_sun_id != 0 {
        ctx.db.sun().sun_id().find(auto.target_sun_id).map(|s| s.galaxy_id)
    } else {
        ctx.db.planet().planet_id().find(auto.target_planet_id).map(|p| p.galaxy_id)
    };
    // A target that has vanished is not an unreachable border. Leave the threshold as
    // written so the firing path reaches its own "target gone" branch and deletes the row,
    // rather than silently parking an automation that can never resolve.
    let Some(target_galaxy_id) = target_galaxy_id else { return Some(auto.threshold) };
    let toll = border_toll(ctx, source_galaxy_id, target_galaxy_id);
    if auto.target_sun_id == 0 {
        // Planet→planet converts nothing, so the stored threshold stands as written; the
        // range is consulted only for whether the border can be crossed at all.
        relay_threshold_range(LaunchKind::PlanetPlanet, toll)?;
        return Some(auto.threshold);
    }
    Some(auto.threshold.max(relay_threshold_range(LaunchKind::PlanetSun, toll)?.0))
}

/// The `threshold` a sun→sun relay from `source` at a sun in `target_galaxy_id` should hold,
/// which is also the garrison it fires at.
///
/// The player picks no threshold for this pairing, so the column is derived: one super-probe
/// within a galaxy, or the smallest payload the border leaves something of across one. It
/// used to be written as a flat TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN (100) purely "to keep
/// the column in range" while the relay fired at 1, so the number on the row — which the
/// Command Center's threshold filters read — described nothing.
///
/// Shared by `set_sun_attack_automation_as`, which writes it, and
/// `migrate_sun_relay_thresholds`, which corrects the rows written before it meant anything.
/// The firing path in `reschedule_sun_automation` reaches the same number through
/// `relay_stored_threshold` off the target it has already resolved.
///
/// `None` when the target galaxy is unreachable: no garrison crosses that border, so there
/// is no number the relay could be said to be waiting for.
fn sun_relay_stored_threshold(
    ctx: &ReducerContext,
    source: &Sun,
    target_galaxy_id: u64,
) -> Option<u32> {
    let toll = border_toll(ctx, source.galaxy_id, target_galaxy_id);
    let floor = relay_threshold_range(LaunchKind::SunSun, toll)?.0;
    Some(relay_stored_threshold(LaunchKind::SunSun, 0, floor))
}

/// What every launch path says when `border_toll` comes back at 100. One string rather
/// than six so the client can key off it, and so the six paths cannot describe the same
/// rule six ways.
const UNREACHABLE_GALAXY_ERR: &str =
    "Nobody has settled that galaxy, so its border destroys everything you send. \
     Claim planets there by spawning, not by invading.";

/// The border toll a launch from `source_galaxy_id` into `target_galaxy_id` pays: 0 within
/// one galaxy, otherwise the target galaxy's `cross_loss_pct`. THE way the launch paths
/// price a crossing — none of them read the column directly.
///
/// Fails CLOSED at 100 (unreachable) when the target galaxy row is missing, which is what
/// a galaxy being collapsed looks like from here. Refusing a launch into a galaxy that is
/// being deleted beats charging nothing to send a swarm at rows that will not exist when
/// it lands.
fn border_toll(ctx: &ReducerContext, source_galaxy_id: u64, target_galaxy_id: u64) -> u32 {
    if source_galaxy_id == target_galaxy_id {
        return 0;
    }
    ctx.db.galaxy().galaxy_id().find(target_galaxy_id).map_or(100, |g| g.cross_loss_pct)
}

/// The center of the galaxy a body belongs to. Falls back to (0,0) if the galaxy row
/// is missing (e.g. mid-collapse) so callers never panic.
fn galaxy_center(ctx: &ReducerContext, galaxy_id: u64) -> (i32, i32) {
    ctx.db.galaxy().galaxy_id().find(galaxy_id)
        .map(|g| (g.center_x, g.center_y))
        .unwrap_or((0, 0))
}

/// Check if two players are in the same clan.
fn are_allied(ctx: &ReducerContext, a: Identity, b: Identity) -> bool {
    if a == b { return true; }
    let a_membership = ctx.db.clan_member().player_id().filter(a).next();
    let b_membership = ctx.db.clan_member().player_id().filter(b).next();
    match (a_membership, b_membership) {
        (Some(am), Some(bm)) => am.clan_id == bm.clan_id,
        _ => false,
    }
}

// ── Collapse eligibility ──────────────────────────────────────────────────────
// Split into pure functions on purpose: module tests cannot construct a
// `ReducerContext`, so anything that takes `ctx` is untestable. The reducer
// (`collapse_black_hole`) reads four facts out of the database and hands them to
// `collapse_eligibility`, which owns every rejection branch.

/// Friendly suns needed to collapse a galaxy holding `total_suns` suns, rounded UP —
/// so a 90% rule over 11 suns needs 10, not 9. `pct` is a parameter rather than read
/// straight from `COLLAPSE_SUN_CONTROL_PCT` so the rounding is testable independently
/// of whatever the constant is currently tuned to.
fn required_friendly_suns_at_pct(total_suns: u32, pct: u32) -> u32 {
    ((total_suns as u64 * pct as u64).div_ceil(100)) as u32
}

/// Friendly suns needed to collapse a galaxy of `total_suns` suns at the live setting.
/// Mirrored client-side as `requiredFriendlySuns` in client/src/constants.ts.
fn collapse_required_friendly_suns(total_suns: u32) -> u32 {
    required_friendly_suns_at_pct(total_suns, COLLAPSE_SUN_CONTROL_PCT)
}

/// The full collapse gate, as a pure decision over four facts. `friendly_suns` counts
/// only suns owned by the caller or a clan ally — neutral suns are in `total_suns` but
/// never in `friendly_suns`, so an unconquered neutral blocks a collapse exactly like an
/// enemy would.
///
/// A galaxy with no suns at all is collapsible (`required` is 0). That cannot arise from
/// generation, but it falls out of the arithmetic rather than panicking, and there is a
/// test pinning it so nobody "fixes" it into a special case.
fn collapse_eligibility(
    owns_black_hole: bool,
    megaprobes: u32,
    friendly_suns: u32,
    total_suns: u32,
) -> Result<(), String> {
    if !owns_black_hole {
        return Err("You don't own this black hole".to_string());
    }
    if megaprobes < BLACK_HOLE_COLLAPSE_THRESHOLD {
        return Err(format!(
            "Need {} megaprobes to collapse (have {})",
            BLACK_HOLE_COLLAPSE_THRESHOLD, megaprobes
        ));
    }
    let required = collapse_required_friendly_suns(total_suns);
    if friendly_suns < required {
        return Err(format!(
            "You and your clan must hold {} of this galaxy's {} suns (you hold {})",
            required, total_suns, friendly_suns
        ));
    }
    Ok(())
}

/// Pure combat resolution. Returns (resulting_probe_count, resulting_owner).
/// If attacker_owner == defender_owner or they are allied, probes are reinforcements.
fn resolve_combat(
    defender_probes: u32,
    defender_owner: Option<Identity>,
    arriving_probes: u32,
    attacker_owner: Identity,
    allied: bool,
) -> (u32, Option<Identity>) {
    if defender_owner == Some(attacker_owner) || allied {
        // Friendly reinforcement. Saturating rather than plain `+`: a black hole being
        // stockpiled toward BLACK_HOLE_COLLAPSE_THRESHOLD routes on the order of ten
        // million probes through this branch, and nothing caps a garrison, so wrapping
        // here would silently hand an attacker an empty garrison instead of a full one.
        (defender_probes.saturating_add(arriving_probes), defender_owner)
    } else if arriving_probes > defender_probes {
        // Attacker wins
        (arriving_probes - defender_probes, Some(attacker_owner))
    } else {
        // Defender holds
        (defender_probes - arriving_probes, defender_owner)
    }
}

/// Planet combat with the defender's sun-area defensive upgrades applied. Only
/// meaningful for a hostile attack on an owned planet that sits in the area of a
/// friendly sun; friendly reinforcement and neutral captures fall through to the
/// plain `resolve_combat`.
///
/// - **Defense** (`defense_level`) multiplies the defender's effective garrison by
///   `1 + 0.01·level` for the win/loss decision. On a hold, the surviving effective
///   garrison is converted back to real probes by dividing by the same multiplier.
/// - **Toughness** (`toughness_level`) returns `0.5%·level` of the probes lost on a
///   successful hold back to the garrison.
fn resolve_planet_combat(
    defender_probes: u32,
    defender_owner: Option<Identity>,
    arriving_probes: u32,
    attacker_owner: Identity,
    allied: bool,
    defense_level: u32,
    toughness_level: u32,
) -> (u32, Option<Identity>) {
    // Friendly reinforcement / neutral capture: no defensive bonus applies.
    if defender_owner == Some(attacker_owner) || allied || defender_owner.is_none() {
        return resolve_combat(defender_probes, defender_owner, arriving_probes, attacker_owner, allied);
    }

    let mult = 1.0 + balance::TECH_DEFENCE_PER_LEVEL * defense_level as f64;
    let effective_def = (defender_probes as f64 * mult).round() as u32;

    if arriving_probes > effective_def {
        // Attacker breaks through; leftover attacker probes become the new garrison.
        (arriving_probes - effective_def, Some(attacker_owner))
    } else {
        // Defender holds. Convert the surviving effective garrison back to real
        // probes, then let Toughness recover part of the loss.
        let surviving_effective = effective_def - arriving_probes;
        let real_surviving = ((surviving_effective as f64 / mult).round() as u32).min(defender_probes);
        let lost = defender_probes - real_surviving;
        let recovered =
            (lost as f64 * balance::TECH_TOUGHNESS_PER_LEVEL * toughness_level as f64).round() as u32;
        (real_surviving + recovered, defender_owner)
    }
}

/// Pure math: compute the probe threshold at which automation should fire.
/// Returns None if no automation is active or threshold is unreachable via production.
#[cfg(test)]
fn compute_automation_threshold(level: u32, has_attack: bool, has_upgrade: bool) -> Option<u32> {
    let mut threshold: Option<u32> = None;
    if has_upgrade && level < MAX_LEVEL {
        threshold = Some(upgrade_cost(level));
    }
    if has_attack {
        threshold = Some(threshold.map_or(ATTACK_AUTOMATION_THRESHOLD, |t| t.min(ATTACK_AUTOMATION_THRESHOLD)));
    }
    threshold
}

/// Pure scheduling math — computes how many ms from `last_update_tick` until
/// automation should fire. Returns None if no automation or threshold unreachable.
/// Used in tests to validate the combined production + scheduling behavior.
#[cfg(test)]
fn compute_schedule_delay_ms(
    probe_count: u32,
    level: u32,
    has_owner: bool,
    elapsed_since_tick_ms: u64,
    has_attack: bool,
    has_upgrade: bool,
) -> Option<u64> {
    let (current_probes, consumed_ms) = compute_production(probe_count, level, has_owner, elapsed_since_tick_ms);
    let Some(threshold) = compute_automation_threshold(level, has_attack, has_upgrade) else {
        return None;
    };
    if current_probes >= threshold {
        return Some(consumed_ms); // fire now (at consumed_ms offset from last_update_tick)
    }
    let probes_needed = threshold - current_probes;
    // At base speed a level-L planet makes L probes per interval, so divide the
    // shortfall by the rate (rounding up) to get the number of intervals to wait.
    let rate = production_per_tick(level).max(1);
    let ticks_needed = probes_needed.div_ceil(rate) as u64;
    Some(consumed_ms + ticks_needed * PROBE_PRODUCTION_INTERVAL_MS)
}

/// Recount owned planets from DB and update the player's planet_count.
///
/// Meteorites are excluded: they are temporary, so counting them would make the
/// leaderboard flicker as they expire and would credit a player for holdings they cannot
/// keep.
fn recount_planets(ctx: &ReducerContext, player_id: Identity) {
    let meteorites = meteorite_planet_ids(ctx);
    let count = countable_planets(owned_planet_ids(ctx, player_id), &meteorites);
    write_planet_count(ctx, player_id, count);
    // Every capture and every level change routes through here, so this is where the
    // planet-flavoured quests are checked. Runs after the write above so it reads the new count.
    evaluate_quests(ctx, player_id);
}

/// How many of `owned_ids` count toward `planet_count`: all of them except meteorites.
///
/// Split out from `recount_planets` so the exclusion is unit-testable — a test player never
/// captures a meteorite, so an end-to-end test cannot tell whether this filter is applied.
fn countable_planets(owned_ids: impl Iterator<Item = u64>, meteorites: &HashSet<u64>) -> u32 {
    owned_ids.filter(|id| !meteorites.contains(id)).count() as u32
}

/// Recount owned suns for a player and update their sun_count.
fn recount_suns(ctx: &ReducerContext, player_id: Identity) {
    let count = owned_sun_ids(ctx, player_id).count() as u32;
    if let Some(p) = ctx.db.player().identity().find(player_id) {
        // Same no-op guard as `write_planet_count` — see there.
        if p.sun_count != count {
            ctx.db.player().identity().update(Player {
                sun_count: count,
                ..p
            });
        }
    }
    // Outside the guard on purpose: a player whose sun count is unchanged may still have an
    // unclaimed sun quest, which is exactly the case on the backfill path.
    evaluate_quests(ctx, player_id);
}

/// Write `count` to the player's `planet_count`, skipping the write when it already matches.
///
/// `player` is public and every connected client subscribes to it, so an update fans the whole
/// row out to everyone. Several callers recount defensively on paths that cannot change the
/// count — an automated upgrade changes a planet's level, never who owns it — and those used
/// to pay a world-wide broadcast for an identical value. Drift still self-heals, because a
/// genuinely different count is still written.
fn write_planet_count(ctx: &ReducerContext, player_id: Identity, count: u32) {
    if let Some(p) = ctx.db.player().identity().find(player_id) {
        if p.planet_count == count {
            return;
        }
        ctx.db.player().identity().update(Player {
            planet_count: count,
            ..p
        });
    }
}

/// Planet ids owned by `player_id`.
///
/// Reads the `owner_key` mirror rather than scanning the table on `owner_id`: SpacetimeDB
/// cannot index-filter an `Option` column at all (`owner_id().filter(&Some(id))` does not
/// compile), which is precisely why the mirror exists. `put_planet` / `insert_planet` are the
/// only writers of this table, so the two can never disagree.
///
/// Falls back to the full scan until `migrate_backfill_owner_key` has run. `publish` and the
/// `migration_update` call in scripts/publish-*.sh are separate transactions with a live gap
/// between them; inside that gap every pre-existing row still reads `Identity::ZERO` from the
/// column default, so an index probe would report zero holdings for everyone and persist that
/// into `planet_count`. The scan is slow but always correct, and the marker flips both paths
/// in the same transaction that fixes the data.
fn owned_planet_ids(ctx: &ReducerContext, player_id: Identity) -> Box<dyn Iterator<Item = u64> + '_> {
    if migration_done(ctx, MIGRATION_OWNER_KEY_BACKFILL) {
        Box::new(ctx.db.planet().owner_key().filter(player_id).map(|p| p.planet_id))
    } else {
        Box::new(
            ctx.db.planet().iter()
                .filter(move |p| p.owner_id == Some(player_id))
                .map(|p| p.planet_id),
        )
    }
}

/// Planet rows owned by `player_id`. Collects the ids first so the table borrow is released
/// before the per-row lookups. See `owned_planet_ids` for why this goes through the mirror.
fn owned_planets(ctx: &ReducerContext, player_id: Identity) -> Vec<Planet> {
    let ids: Vec<u64> = owned_planet_ids(ctx, player_id).collect();
    ids.into_iter()
        .filter_map(|id| ctx.db.planet().planet_id().find(id))
        .collect()
}

/// Sun ids owned by `player_id`. Mirrors `owned_planet_ids`, including the backfill fallback.
fn owned_sun_ids(ctx: &ReducerContext, player_id: Identity) -> Box<dyn Iterator<Item = u64> + '_> {
    if migration_done(ctx, MIGRATION_OWNER_KEY_BACKFILL) {
        Box::new(ctx.db.sun().owner_key().filter(player_id).map(|s| s.sun_id))
    } else {
        Box::new(
            ctx.db.sun().iter()
                .filter(move |s| s.owner_id == Some(player_id))
                .map(|s| s.sun_id),
        )
    }
}

/// Quest kinds `player_id` has already completed.
fn completed_quest_kinds(ctx: &ReducerContext, player_id: Identity) -> HashSet<u8> {
    ctx.db.player_quest().player_id().filter(player_id)
        .map(|q| q.quest_kind)
        .collect()
}

/// Record `kind` as complete for `player_id` and pay QUEST_REWARD_CREDITS.
///
/// Idempotent: a kind the player already holds is a no-op, so no quest can pay twice however
/// often the evaluators run.
fn complete_quest(ctx: &ReducerContext, player_id: Identity, kind: u8) {
    if ctx.db.player_quest().player_id().filter(player_id).any(|q| q.quest_kind == kind) {
        return;
    }
    ctx.db.player_quest().insert(PlayerQuest {
        quest_row_id: 0,
        player_id,
        quest_kind: kind,
        completed_at: ctx.timestamp,
    });
    add_credits(ctx, player_id, QUEST_REWARD_CREDITS);
}

/// Whether quest `kind` is satisfied by a player's holdings.
///
/// The single definition of the quest conditions, split out from `evaluate_quests` so it is
/// unit-testable without a `ReducerContext`. `max_planet_level` is a closure because only the
/// upgrade quest reads it and producing it costs a scan of the player's planets — the two
/// counter-backed quests must not pay for it.
fn quest_satisfied(
    kind: u8,
    planet_count: u32,
    sun_count: u32,
    max_planet_level: impl FnOnce() -> u32,
) -> bool {
    match kind {
        QUEST_CONQUER_PLANET => planet_count >= QUEST_CONQUER_PLANET_COUNT,
        QUEST_UPGRADE_PLANET => max_planet_level() >= QUEST_UPGRADE_PLANET_LEVEL,
        QUEST_CONQUER_SUN => sun_count >= 1,
        _ => false,
    }
}

/// Re-check the outstanding quests for `player_id` and complete the ones now satisfied.
///
/// Hangs off `recount_planets` and `recount_suns`, the two chokepoints every ownership and
/// level change already passes through, plus `client_connected`, which backfills accounts
/// that met a condition before quests existed.
///
/// The all-done early-out is what keeps this cheap: past the tutorial it is one index probe,
/// and the planet scan never runs.
fn evaluate_quests(ctx: &ReducerContext, player_id: Identity) {
    let done = completed_quest_kinds(ctx, player_id);
    if QUEST_KINDS.iter().all(|kind| done.contains(kind)) {
        return;
    }
    let Some(player) = ctx.db.player().identity().find(player_id) else {
        return;
    };
    for kind in QUEST_KINDS {
        if done.contains(&kind) {
            continue;
        }
        let satisfied = quest_satisfied(kind, player.planet_count, player.sun_count, || {
            owned_planets(ctx, player_id).iter().map(|p| p.level).max().unwrap_or(0)
        });
        if satisfied {
            complete_quest(ctx, player_id, kind);
        }
    }
}

/// Get the clan group (player + all clan members).
fn get_alliance_group(ctx: &ReducerContext, player_id: Identity) -> Vec<Identity> {
    let Some(membership) = ctx.db.clan_member().player_id().filter(player_id).next() else {
        return vec![player_id];
    };
    ctx.db.clan_member().clan_id().filter(membership.clan_id)
        .map(|m| m.player_id)
        .collect()
}

/// Count `(friendly, total)` suns in a galaxy from `me`'s point of view. Friendly means
/// owned by `me` or by a clan ally; unowned/neutral suns count toward `total` but never
/// toward `friendly`. Feeds `collapse_eligibility`.
///
/// Resolves the clan group ONCE via `get_alliance_group` instead of calling `are_allied`
/// per sun — the latter rescans `clan_member` twice for every sun in the galaxy, and a
/// galaxy holds ~145 of them. `get_alliance_group` returns `vec![me]` for a clanless
/// player, so self-ownership works exactly like `are_allied`'s reflexive short-circuit.
/// Mirrored client-side as `countGalaxySunControl` in client/src/gameLogic.ts.
fn count_galaxy_sun_control(ctx: &ReducerContext, galaxy_id: u64, me: Identity) -> (u32, u32) {
    let allies: HashSet<Identity> = get_alliance_group(ctx, me).into_iter().collect();
    let mut friendly = 0u32;
    let mut total = 0u32;
    for sun in ctx.db.sun().galaxy_id().filter(galaxy_id) {
        total += 1;
        if sun.owner_id.is_some_and(|o| allies.contains(&o)) {
            friendly += 1;
        }
    }
    (friendly, total)
}

/// Get a player's upgrade level for a given type (0=Velocity, 1=Construction).
fn get_player_upgrade_level(ctx: &ReducerContext, player_id: Identity, upgrade_type: u8) -> u32 {
    ctx.db.player_upgrade().player_id().filter(player_id)
        .find(|u| u.upgrade_type == upgrade_type)
        .map(|u| u.level)
        .unwrap_or(0)
}

/// Collapse `(upgrade_type, level)` pairs into the mirror's five columns.
///
/// Pure so `mod tests` can cover it without a `ReducerContext`. An unknown upgrade type is
/// ignored rather than panicking: the column is a `u8` with no enum behind it, and a row
/// left by a removed type must not take the whole reducer down.
///
/// Levels are clamped, not cast. `MAX_UPGRADE_LEVEL` is 100 so this never binds today, but
/// a bare `as u8` would wrap a level above 255 to a small number and silently mis-price
/// every combat preview that reads it.
fn tech_columns(upgrades: impl Iterator<Item = (u8, u32)>) -> [u8; 5] {
    let mut levels = [0u32; 5];
    for (upgrade_type, level) in upgrades {
        if let Some(slot) = levels.get_mut(upgrade_type as usize) {
            *slot = level;
        }
    }
    levels.map(|l| l.min(u8::MAX as u32) as u8)
}

/// Rebuild `player_tech` for one player from `player_upgrade`.
///
/// Call after ANY write to `player_upgrade`. Deliberately a full recompute rather than an
/// increment: the mirror is then a pure function of the source table, so a caller that
/// forgets a field, or a future write path that does something unexpected, cannot leave the
/// two disagreeing. Five rows is nothing to re-read.
///
/// Skips the write when nothing changed. This table is subscribed by every client, so an
/// update fans the row out to all of them — the same reason `write_planet_count` guards.
fn put_player_tech(ctx: &ReducerContext, player_id: Identity) {
    let columns = tech_columns(
        ctx.db.player_upgrade().player_id().filter(player_id)
            .map(|u| (u.upgrade_type, u.level)),
    );
    let [velocity, construction, defense, toughness, conversion] = columns;
    let existing = ctx.db.player_tech().player_id().find(player_id);

    // A row exists iff the player has at least one non-zero level. Most accounts never
    // buy tech, and this table is held in full by every client, so an all-zero row would
    // be pure wire cost for a value every reader already defaults to. Re-speccing back to
    // all zeroes therefore deletes rather than updates.
    if columns == [0; 5] {
        if existing.is_some() {
            ctx.db.player_tech().player_id().delete(player_id);
        }
        return;
    }

    let row = PlayerTech { player_id, velocity, construction, defense, toughness, conversion };
    match existing {
        Some(old) => {
            // Guarded: this table is subscribed by every client, so an update fans the row
            // out to all of them — the same reason `write_planet_count` compares first.
            if old.velocity != row.velocity
                || old.construction != row.construction
                || old.defense != row.defense
                || old.toughness != row.toughness
                || old.conversion != row.conversion
            {
                ctx.db.player_tech().player_id().update(row);
            }
        }
        None => {
            ctx.db.player_tech().insert(row);
        }
    }
}

/// Stable name of the tech re-pricing migration. Also the key that flips the live tech
/// cost curve — see `tech_step_cost`. NEVER change it once deployed: the migration would
/// re-run, zeroing levels bought at the quadratic price and refunding them at the frozen
/// legacy linear price.
const MIGRATION_TECH_QUADRATIC: &str = "2026-08-tech-quadratic-reset";
const MIGRATION_OWNER_KEY_BACKFILL: &str = "2026-08-owner-key-backfill";
const MIGRATION_PLAYER_SCORE_SPLIT: &str = "2026-08-player-score-split";

/// Has a named one-time migration already been applied?
fn migration_done(ctx: &ReducerContext, name: &str) -> bool {
    ctx.db.applied_migration().name().find(&name.to_string()).is_some()
}

/// Record a named one-time migration as applied. Idempotent.
fn mark_migration_done(ctx: &ReducerContext, name: &str) {
    if migration_done(ctx, name) {
        return;
    }
    ctx.db.applied_migration().insert(AppliedMigration {
        name: name.to_string(),
        applied_at: ctx.timestamp,
    });
}

/// True once the tech re-pricing migration has run, i.e. once the quadratic curve is
/// live. Before that the module prices tech exactly as it did before this change.
///
/// This gating exists because `publish` and the `migration_update` call in
/// scripts/publish-*.sh are separate transactions with a live gap between them, during
/// which clients reconnect. Charging quadratic while legacy levels still exist would let
/// anyone call `reset_player_tech` and be refunded the quadratic cumulative for levels
/// bought at linear prices — up to 166M energy for 500 credits, and unrecoverable,
/// because the migration would then find the levels already zeroed. Gating on the marker
/// makes the gap harmless: prices flip in the same transaction that resets the levels,
/// and a failed migration degrades to "nothing changed" rather than to an open mint.
fn tech_repricing_active(ctx: &ReducerContext) -> bool {
    migration_done(ctx, MIGRATION_TECH_QUADRATIC)
}

/// Energy to buy the tech step FROM `level` to `level + 1` at the live curve.
fn tech_step_cost(ctx: &ReducerContext, level: u32) -> u64 {
    if tech_repricing_active(ctx) {
        tech_step_cost_quadratic(level)
    } else {
        legacy_tech_step_cost(level)
    }
}

/// Total energy spent reaching `level` at the live curve — what a re-spec refunds.
fn tech_cumulative(ctx: &ReducerContext, level: u32) -> u64 {
    if tech_repricing_active(ctx) {
        tech_cumulative_quadratic(level)
    } else {
        legacy_tech_cumulative(level)
    }
}

/// Collect all suns whose center lies within SUN_RADIUS grid units of (cx, cy).
/// Scans the `sun_pos` index over the x band to bound the work to a small box, then filters
/// by the exact circular distance. Centralizes the spatial-query idiom that was
/// previously copy-pasted across the module.
fn suns_in_radius(ctx: &ReducerContext, cx: i32, cy: i32) -> Vec<Sun> {
    ctx.db.sun().sun_pos()
        .filter((cx - SUN_RADIUS)..=(cx + SUN_RADIUS))
        .filter(|s| s.position_y >= cy - SUN_RADIUS && s.position_y <= cy + SUN_RADIUS)
        .filter(|s| distance_grid_units(s.position_x, s.position_y, cx, cy) <= SUN_RADIUS as f64)
        .collect()
}

/// Whether any sun already exists strictly within `dist` grid units of (cx, cy).
/// Used during generation to keep suns spaced so their influence radii never overlap.
fn sun_exists_within(ctx: &ReducerContext, cx: i32, cy: i32, dist: i32) -> bool {
    ctx.db.sun().sun_pos()
        .filter((cx - dist)..=(cx + dist))
        .filter(|s| (s.position_y - cy).abs() <= dist)
        .any(|s| distance_grid_units(s.position_x, s.position_y, cx, cy) < dist as f64)
}

/// Collect all planets whose center lies within SUN_RADIUS grid units of (cx, cy).
/// See `suns_in_radius` for the indexing strategy.
fn planets_in_radius(ctx: &ReducerContext, cx: i32, cy: i32) -> Vec<Planet> {
    ctx.db.planet().planet_pos()
        .filter((cx - SUN_RADIUS)..=(cx + SUN_RADIUS))
        .filter(|p| p.position_y >= cy - SUN_RADIUS && p.position_y <= cy + SUN_RADIUS)
        .filter(|p| distance_grid_units(p.position_x, p.position_y, cx, cy) <= SUN_RADIUS as f64)
        .collect()
}

/// Check if a planet is near a friendly/allied sun and return the planet owner's
/// identity if so. Tech-upgrade bonuses now belong to the individual planet
/// owner (not their clan), so the owner is returned for an upgrade-level lookup.
fn planet_near_friendly_sun(ctx: &ReducerContext, planet: &Planet) -> Option<Identity> {
    let owner_id = planet.owner_id?;
    if pos_near_friendly_sun(ctx, planet.position_x, planet.position_y, owner_id) {
        Some(owner_id)
    } else {
        None
    }
}

/// True if position (x, y) sits within the radius of a sun owned by `owner_id` or
/// one of their allies. The coordinate-based counterpart of
/// `planet_near_friendly_sun`, used where only a position is available (e.g. a
/// swarm's launch point when resolving its sun-area conversion bonus).
fn pos_near_friendly_sun(ctx: &ReducerContext, x: i32, y: i32, owner_id: Identity) -> bool {
    for s in suns_in_radius(ctx, x, y) {
        if let Some(sun_owner) = s.owner_id {
            if sun_owner == owner_id || are_allied(ctx, sun_owner, owner_id) {
                return true;
            }
        }
    }
    false
}

/// Ordinary probes one super-probe costs for a swarm launched from (x, y) by `owner_id`.
///
/// The Conversion upgrade (tech 4) cuts the base SUPERPROBE_COST by 0.5% per level, but
/// like every other tech only when the launch point sits in the area of a friendly sun —
/// so at level 100 a super-probe costs 50 probes instead of 100.
///
/// Read at BOTH ends: `launch_swarm_at_sun` prices its floor with it so the discount is
/// actually spendable, and `process_swarm_sun_arrival` converts with it. The two can
/// disagree if the source loses its friendly sun mid-flight, in which case a launch
/// between the discounted and the base cost arrives as nothing. That is the same
/// evaluated-on-arrival exposure every tech bonus has, and it is bounded by a single
/// sub-SUPERPROBE_COST swarm. The automation floor deliberately does NOT take the
/// discount (see `tiered_threshold_floor` at its call sites): a relay fires forever, so
/// there the same drift would burn a planet's whole output on a timer.
fn superprobe_conversion_cost(ctx: &ReducerContext, x: i32, y: i32, owner_id: Identity) -> u32 {
    unit_cost(
        LaunchKind::PlanetSun,
        pos_near_friendly_sun(ctx, x, y, owner_id),
        get_player_upgrade_level(ctx, owner_id, 4), // 4 = Conversion
    )
}

/// Pure half of `superprobe_conversion_cost`: the discounted cost at `level`, never below
/// one probe. Split out so the curve is testable without a `ReducerContext`.
/// Mirrored client-side as `superProbeCostAtConversion` in client/src/constants.ts.
fn superprobe_cost_at_conversion(level: u32) -> u32 {
    let level = level.min(MAX_UPGRADE_LEVEL);
    ((SUPERPROBE_COST as f64) * (1.0 - balance::TECH_CONVERSION_PER_LEVEL * level as f64))
        .round()
        .max(1.0) as u32
}

/// Combined helper that returns `(effective_interval_ms, effective_rate)` for a
/// planet while resolving its friendly-sun proximity (and the owner's upgrade
/// levels) exactly once. Near a friendly sun, Construction (tech 1) shortens the
/// production interval by 0.5% per level. The per-tick rate is always the planet's base rate.
///
/// A meteorite is the one exception: it produces nothing for the hour it lasts, so its
/// garrison only ever changes through arriving and departing swarms. Every production
/// path resolves its rate here, which is why the exception lives here and nowhere else.
fn effective_interval_and_rate(ctx: &ReducerContext, planet: &Planet) -> (u64, u32) {
    interval_and_rate_near(ctx, planet, planet_near_friendly_sun(ctx, planet))
}

/// `effective_interval_and_rate` for a planet whose friendly-sun proximity has already
/// been resolved. The split exists for `planet_facts`, which needs that same answer for
/// three things at once — the production interval, the `near_friendly_sun` fact and the
/// Conversion-priced launch floor — and used to pay for `suns_in_radius` twice to get it.
///
/// `near_owner` is `planet_near_friendly_sun`'s answer: the planet's owner when the body
/// sits inside a friendly or allied sun's radius, `None` otherwise.
fn interval_and_rate_near(
    ctx: &ReducerContext,
    planet: &Planet,
    near_owner: Option<Identity>,
) -> (u64, u32) {
    if ctx.db.meteorite().planet_id().find(planet.planet_id).is_some() {
        return (PROBE_PRODUCTION_INTERVAL_MS, 0);
    }
    let base_rate = production_per_tick(planet.level);
    if let Some(owner_id) = near_owner {
        let construction = get_player_upgrade_level(ctx, owner_id, 1); // 1 = Construction
        let interval = (PROBE_PRODUCTION_INTERVAL_MS as f64
            / (1.0 + balance::TECH_CONSTRUCTION_PER_LEVEL * construction as f64)) as u64;
        (interval, base_rate)
    } else {
        (PROBE_PRODUCTION_INTERVAL_MS, base_rate)
    }
}

/// Reschedule automation for all owned planets within a sun's radius
/// (their production interval may have changed due to boost).
fn reschedule_planets_near_sun(ctx: &ReducerContext, sun: &Sun) {
    let planet_ids: Vec<u64> = planets_in_radius(ctx, sun.position_x, sun.position_y)
        .into_iter()
        .filter(|p| p.owner_id.is_some())
        .map(|p| p.planet_id)
        .collect();

    for pid in planet_ids {
        reschedule_planet_automation(ctx, pid);
    }
}

/// Re-apply friendly-sun production bonuses after a clan membership change.
///
/// Sun ownership is no longer decided by planet dominance, so an alliance change
/// can no longer flip a sun. It can, however, change whether a planet counts a
/// nearby sun as "friendly" (and thus receives its Construction boost),
/// so reschedule production for planets near any sun owned by either affected
/// alliance group.
fn check_suns_for_alliance_change(ctx: &ReducerContext, player_a: Identity, player_b: Identity) {
    let mut affected_planets: Vec<(i32, i32)> = Vec::new();
    // Two index probes instead of a scan of every planet in the world. Deduped when both
    // arguments are the same player, so a planet is still visited exactly once.
    let owners: Vec<Identity> = if player_a == player_b {
        vec![player_a]
    } else {
        vec![player_a, player_b]
    };
    for owner in owners {
        for p in owned_planets(ctx, owner) {
            affected_planets.push((p.position_x, p.position_y));
        }
    }

    let group_a = get_alliance_group(ctx, player_a);
    let group_b = if group_a.contains(&player_b) {
        Vec::new() // player_b is already in group_a
    } else {
        get_alliance_group(ctx, player_b)
    };
    let all_members: Vec<Identity> = group_a.iter().chain(group_b.iter()).copied().collect();

    let mut rescheduled_suns: HashSet<u64> = HashSet::new();
    for &(px, py) in &affected_planets {
        for sun in suns_in_radius(ctx, px, py) {
            if sun.owner_id.is_none() { continue; }
            let sun_owner = sun.owner_id.unwrap();
            if all_members.contains(&sun_owner) && rescheduled_suns.insert(sun.sun_id) {
                reschedule_planets_near_sun(ctx, &sun);
            }
        }
    }
}

/// Minimum spacing between `last_active` refreshes. `last_active` only feeds the
/// guest-decay thresholds (1 hour / 7 days), so a one-minute granularity is more
/// than precise enough. Writing it at most once per minute avoids rewriting the
/// `player_private` row on every single player action (it now lives on the
/// owner-only table, so it no longer fans out to every connected client at all).
const ACTIVE_TOUCH_MIN_INTERVAL_MS: u64 = 60_000;

/// A zeroed `PlayerPrivate` for `id`. Used to seed the companion row for a player
/// that somehow lacks one (every player gets one in `play_as_guest`).
fn empty_player_private(id: Identity) -> PlayerPrivate {
    PlayerPrivate {
        identity: id,
        last_active: Timestamp::UNIX_EPOCH,
        has_interacted: false,
        last_seen_log_id: 0,
        email_unsubscribed: false,
        last_seen_chat_id: 0,
        last_seen_clan_chat_id: 0,
        energy: 0,
        credits: 0,
        locale: None,
        // Zero here means "full", as it does for the column default: `cpu_available`
        // measures elapsed against `cpu_tick_ms` and clamps at `CPU_MAX`.
        cpu: 0,
        cpu_tick_ms: 0,
    }
}

/// Read a player's private fields WITHOUT mutating anything. Returns None only if
/// the player itself does not exist. Use this for reads and for any scan that must
/// not create rows as a side effect.
fn effective_private(ctx: &ReducerContext, id: Identity) -> Option<PlayerPrivate> {
    if let Some(pp) = ctx.db.player_private().identity().find(id) {
        return Some(pp);
    }
    ctx.db.player().identity().find(id).map(|p| empty_player_private(p.identity))
}

/// Read-or-seed the `player_private` row: if missing, insert a zeroed one. Returns
/// None only if the player does not exist. Call before any private-field WRITE so
/// `update()` always targets an existing row.
fn get_private_seeded(ctx: &ReducerContext, id: Identity) -> Option<PlayerPrivate> {
    if let Some(pp) = ctx.db.player_private().identity().find(id) {
        return Some(pp);
    }
    let p = ctx.db.player().identity().find(id)?;
    Some(ctx.db.player_private().insert(empty_player_private(p.identity)))
}

/// Seed-if-missing, mutate via `f`, then persist. No-op if the player is absent.
/// The single ergonomic entry point for every private-field mutation.
fn update_private<F: FnOnce(&mut PlayerPrivate)>(ctx: &ReducerContext, id: Identity, f: F) {
    if let Some(mut pp) = get_private_seeded(ctx, id) {
        f(&mut pp);
        ctx.db.player_private().identity().update(pp);
    }
}

/// A player's lifetime energy, the number the leaderboard ranks on.
///
/// Falls back to the retired `Player.total_energy` when there is no `player_score` row.
/// That covers every player from the moment the split is published until either
/// `migration_update` backfills them or their next sun payout seeds the row, and the two
/// can land in either order — `publish` and the `migration_update` call in
/// `scripts/publish-*.sh` are separate transactions with a live gap between them.
fn total_energy_of(ctx: &ReducerContext, player_id: Identity) -> u64 {
    if let Some(score) = ctx.db.player_score().identity().find(player_id) {
        return score.total_energy;
    }
    ctx.db.player().identity().find(player_id).map_or(0, |p| p.total_energy)
}

/// Credit lifetime energy, creating the row on a player's first income since the split.
///
/// The insert carries the retired column across rather than starting from `gain`. Without
/// that, a sun payout landing in the gap before `migration_update` would write a row
/// holding one tick's worth, and the backfill — which skips players that already have a
/// row, because by then it cannot tell a seeded row from an earned one — would leave it
/// there. A player's whole history would read as one minute of income.
fn add_total_energy(ctx: &ReducerContext, player_id: Identity, gain: u64) {
    if let Some(score) = ctx.db.player_score().identity().find(player_id) {
        ctx.db.player_score().identity().update(PlayerScore {
            total_energy: score.total_energy.saturating_add(gain),
            ..score
        });
        return;
    }
    let legacy = ctx.db.player().identity().find(player_id).map_or(0, |p| p.total_energy);
    ctx.db.player_score().insert(PlayerScore {
        identity: player_id,
        total_energy: legacy.saturating_add(gain),
    });
}

/// Add credits to a player's balance. Every payout in the game goes through here, so
/// `saturating_add` is stated once rather than at each site.
///
/// `id` must be an ACCOUNT identity. A player logged in on a second device acts under an
/// alias whose own private row is discarded on log-in, so a caller holding a device
/// identity resolves it with `primary_identity` first.
fn add_credits(ctx: &ReducerContext, id: Identity, amount: u64) {
    update_private(ctx, id, |pp| pp.credits = pp.credits.saturating_add(amount));
}

/// Update last_active timestamp for a player (marks them as active).
fn touch_active(ctx: &ReducerContext, player_id: Identity) {
    if let Some(pp) = effective_private(ctx, player_id) {
        let now_ms = ctx.timestamp
            .to_duration_since_unix_epoch()
            .unwrap_or_default()
            .as_millis() as u64;
        let last_ms = pp.last_active
            .to_duration_since_unix_epoch()
            .unwrap_or_default()
            .as_millis() as u64;
        let stale = now_ms.saturating_sub(last_ms) >= ACTIVE_TOUCH_MIN_INTERVAL_MS;
        // The first-ever interaction must flip `has_interacted`; otherwise only
        // refresh `last_active` once it has gone stale, so a burst of actions no
        // longer rewrites the (owner-only) private row every time.
        if !pp.has_interacted || stale {
            update_private(ctx, player_id, |p| {
                p.last_active = ctx.timestamp;
                p.has_interacted = true;
            });
        }
    }
}

/// The caller's burst meter, or a fresh full-bucket row if they have never had one.
/// Not inserted here: an account that never trips the gate never needs a row at all, and
/// `put_action_meter` is what persists one on the first spend.
fn action_meter(ctx: &ReducerContext, id: Identity) -> PlayerActionMeter {
    ctx.db.player_action_meter().identity().find(id).unwrap_or(PlayerActionMeter {
        identity: id,
        tokens: ACTION_BUDGET_MAX,
        tick_ms: timestamp_ms(ctx.timestamp),
        violations: 0,
        locked_until_ms: 0,
        last_trip_ms: 0,
    })
}

/// Insert-or-update, so callers never branch on whether the row already existed.
fn put_action_meter(ctx: &ReducerContext, row: PlayerActionMeter) {
    if ctx.db.player_action_meter().identity().find(row.identity).is_some() {
        ctx.db.player_action_meter().identity().update(row);
    } else {
        ctx.db.player_action_meter().insert(row);
    }
}

/// Charge one token against the caller's burst budget. `false` means the caller is being
/// throttled and the reducer must stop — by returning `Ok(())`, **not** an `Err`.
///
/// That is the load-bearing detail of this whole mechanism. A reducer that returns `Err`
/// rolls its entire transaction back, and the escalation this function just wrote would roll
/// back with it: `violations` would never climb, `locked_until_ms` would never persist, and
/// the gate would re-decide from scratch on every call — an escalating lockout that can
/// never escalate. So both branches here commit, and a refused call looks to the caller like
/// a reducer that ran and did nothing.
///
/// The player is not left guessing: the client subscribes to its own meter row and shows a
/// countdown from `locked_until_ms`. That is also why the table is `public`.
///
/// The same rollback rule cuts the other way on the spend, and it is worth being plain
/// about because it decides what this gate actually measures. When a reducer charges a
/// token and THEN rejects the call on its own merits — "Not enough probes", "You don't own
/// this planet" — its `Err` rolls the token back with everything else. So the budget counts
/// actions that LANDED, not calls that were made, and a script hammering calls the game
/// refuses anyway pays nothing here. That is the intended trade: what the gate is protecting
/// is the rate at which one account can change the world, and a rejected call changes
/// nothing. Raw request volume is the host's problem, not this module's, and a reducer
/// cannot write anything that survives its own rollback.
///
/// Call this from the `#[reducer]` entry point and NEVER from a shared `*_as` helper. The
/// helpers are how `run_command` and the automation schedulers reach the world, and a gate
/// down there would cap every Command Center batch at `ACTION_BUDGET_MAX` bodies.
fn allow_action(ctx: &ReducerContext, actor: Identity) -> bool {
    let meter = action_meter(ctx, actor);
    let now_ms = timestamp_ms(ctx.timestamp);
    match rate_decision(&meter, now_ms) {
        RateDecision::Allow { tokens, tick_ms } => {
            put_action_meter(ctx, PlayerActionMeter { tokens, tick_ms, ..meter });
            true
        }
        RateDecision::Locked => false,
        RateDecision::Trip { violations, locked_until_ms } => {
            // The only forensic record of a trip, and what the numbers get tuned against.
            log::warn!(
                "burst-rate gate tripped by {} (violation {}, locked out for {} ms)",
                actor.to_hex().to_string(),
                violations,
                action_lockout_ms(violations),
            );
            put_action_meter(ctx, PlayerActionMeter {
                tokens: 0,
                tick_ms: now_ms,
                violations,
                locked_until_ms,
                last_trip_ms: now_ms,
                ..meter
            });
            false
        }
    }
}

fn random_u32(ctx: &ReducerContext, min: u32, max: u32) -> u32 {
    ctx.rng().gen_range(min..=max)
}

fn generate_color(ctx: &ReducerContext) -> u16 {
    ctx.rng().gen_range(0u16..360)
}

// Guaranteed starter cluster: every player spawn force-creates at least this many
// neutral planets within STARTER_CLUSTER_RADIUS of the home, regardless of the
// world's noise terrain. This decouples spawning from finding good pre-existing
// terrain — a player can land in genuinely empty space, far from everyone, and
// still get a fair, capturable starting area.
const STARTER_CLUSTER_RADIUS: i32 = 5;
const STARTER_CLUSTER_MIN_PLANETS: u32 = 6;
/// Probes a home planet starts with, enough to take a rim neutral (1-5 probes) without
/// waiting out a production tick. Nothing to do with capacity — there has been none since
/// probe counts became unbounded.
const HOME_PLANET_START_PROBES: u32 = 10;

// ── World loops ───────────────────────────────────────────────────────────────
//
// The four loops below tick forever at a fixed period, and none of them cares which
// tick it is on. They are `ScheduleAt::Interval` rows: the scheduler keeps the row and
// re-fires it, so a tick costs nothing but the reducer call.
//
// They used to be `ScheduleAt::Time` one-shots that each reducer re-armed before
// returning. That works, but a one-shot row is consumed when it fires, so every tick
// wrote two rows to the commitlog (the delete and the fresh insert) on top of whatever
// the tick itself did. The commitlog is what the database's resident footprint tracks,
// and these loops run whether or not anyone is online, so it was pure idle cost.
//
// Per-body schedules (`planet_automation_schedule`, `swarm_arrival_schedule`,
// `sun_automation_schedule`, …) stay one-shot: they fire at a computed moment, not on a
// period, and they are created and cancelled as bodies change hands.

/// The repeating `ScheduleAt` for a world loop that ticks every `ms`.
fn every_ms(ms: u64) -> ScheduleAt {
    ScheduleAt::Interval(TimeDuration::from_duration(std::time::Duration::from_millis(ms)))
}

/// Bring one world-loop schedule table to exactly one row carrying `$interval`.
///
/// Idempotent, which is what lets every entry point below call it unconditionally. It is
/// also the upgrade path off the old one-shot rows: a `ScheduleAt::Time` row does not
/// match the wanted interval, so it is deleted and replaced. Without that, the first
/// deploy after the switch would let the pending one-shot fire into a reducer that no
/// longer re-arms it, and the loop would stop for good.
///
/// A macro rather than one function per loop: each schedule table is its own type, with
/// its own accessor and row struct, and nothing generic spans them. Trailing
/// `field: value` pairs fill in any column beyond the two every schedule table has.
macro_rules! ensure_loop {
    ($ctx:expr, $table:ident, $row:ident, $interval:expr $(, $field:ident: $value:expr)* $(,)?) => {{
        let want = $interval;
        let rows: Vec<(u64, ScheduleAt)> = $ctx.db.$table().iter()
            .map(|s| (s.scheduled_id, s.scheduled_at))
            .collect();
        let keep = rows.iter().find(|(_, at)| *at == want).map(|(id, _)| *id);
        for (id, _) in rows.iter().filter(|(id, _)| Some(*id) != keep) {
            $ctx.db.$table().scheduled_id().delete(*id);
        }
        if keep.is_none() {
            $ctx.db.$table().insert($row { scheduled_id: 0, scheduled_at: want $(, $field: $value)* });
        }
    }};
}

/// Arm every fixed-period world loop, replacing any row that does not match the current
/// interval. Called from `init` (fresh database), from `migration_update` (every deploy,
/// which is how an already-running database picks up a loop it has never had or an
/// interval that has changed) and from `reset_world`.
fn ensure_world_loops(ctx: &ReducerContext) {
    ensure_loop!(ctx, guest_decay_schedule, GuestDecaySchedule, every_ms(GUEST_DECAY_CHECK_INTERVAL_MS));
    ensure_loop!(ctx, galaxy_maintenance_schedule, GalaxyMaintenanceSchedule, every_ms(GALAXY_MAINTENANCE_INTERVAL_MS));
    ensure_loop!(ctx, meteorite_spawn_schedule, MeteoriteSpawnSchedule, every_ms(METEORITE_SPAWN_INTERVAL_MS));
    ensure_loop!(ctx, referral_check_schedule, ReferralCheckSchedule, every_ms(REFERRAL_CHECK_INTERVAL_MS));
    ensure_loop!(ctx, sun_production_schedule, SunProductionSchedule, every_ms(SUN_PRODUCTION_INTERVAL_MS), sun_id: 0);
}

#[reducer(init)]
pub fn init(ctx: &ReducerContext) {
    ensure_world_loops(ctx);
    // Create the first galaxy (centered at the origin); it generates in batched bands.
    create_galaxy(ctx);
}

/// Generate a unique "Guest-XXXXXXXX" username.
/// With 8 alphanumeric chars (36^8 ≈ 2.8 trillion), collisions are negligible.
fn generate_guest_username(ctx: &ReducerContext) -> String {
    const CHARSET: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789";
    const ID_LEN: usize = 8;
    let id: String = (0..ID_LEN)
        .map(|_| {
            let idx = ctx.rng().gen_range(0..CHARSET.len());
            CHARSET[idx] as char
        })
        .collect();
    format!("Guest-{}", id)
}

const MAX_FINGERPRINT_LEN: usize = 64;

/// Validate and normalize a client-supplied fingerprint.
///
/// Returns `None` when the fingerprint is missing or malformed (e.g. a privacy
/// browser blocked fingerprinting). A `None` fingerprint used to bypass the
/// one-guest-per-device cap, which made a browser that blocks fingerprinting the
/// cheapest way to farm guests; it now refuses the guest instead and the player is
/// asked for an email (see `guest_entry`).
fn sanitize_fingerprint(fingerprint: &str) -> Option<String> {
    let fp = fingerprint.trim();
    if fp.is_empty() || fp.len() > MAX_FINGERPRINT_LEN {
        return None;
    }
    if !fp.chars().all(|c| c.is_ascii_alphanumeric()) {
        return None;
    }
    Some(fp.to_string())
}

/// Validate and normalize a client-supplied `?ref=` value: trim, uppercase, then require
/// exactly REFERRAL_CODE_LEN characters drawn from REFERRAL_CODE_ALPHABET.
///
/// Returns `None` rather than an error, like `sanitize_fingerprint`, because every caller
/// must ignore a bad value rather than fail. A mistyped or stale invite link must never
/// stop somebody from starting to play.
///
/// Uppercasing is what makes the link case-insensitive; `generate_referral_code` only ever
/// emits uppercase, so the round trip is exact.
/// Mirrored client-side as `isValidReferralCode` in client/src/constants.ts.
fn sanitize_referral_code(code: &str) -> Option<String> {
    let c = code.trim().to_ascii_uppercase();
    if c.len() != REFERRAL_CODE_LEN {
        return None;
    }
    if !c.bytes().all(|b| REFERRAL_CODE_ALPHABET.contains(&b)) {
        return None;
    }
    Some(c)
}

/// Map alphabet indices to a code. Split out from `generate_referral_code` so the
/// alphabet's properties and the round trip through `sanitize_referral_code` can be
/// tested without a `ReducerContext`, which `mod tests` cannot build.
fn referral_code_from_indices(indices: &[usize]) -> String {
    indices
        .iter()
        .map(|&i| REFERRAL_CODE_ALPHABET[i % REFERRAL_CODE_ALPHABET.len()] as char)
        .collect()
}

/// Whether a recorded referral is ready to pay out. Lifetime energy is the only bar.
///
/// Lifetime energy (`total_energy_of`, on `PlayerScore`) is monotonic and survives
/// respawn, so once this is true it stays true; `paid` is what makes the payout
/// exactly-once. Splitting the test out of `settle_referral` is what lets `mod tests`
/// cover the rule itself.
///
/// Deliberately does NOT test either side's verification. Unlike a Stripe grant, a
/// referral reward is paid to guests too — see `settle_referral` for why.
fn referral_payable(paid: bool, invitee_total_energy: u64) -> bool {
    !paid && invitee_total_energy >= REFERRAL_QUALIFY_TOTAL_ENERGY
}

/// What `play_as_guest` should do for the calling identity. Pure so the whole policy can be
/// covered by `mod tests`, which cannot build a `ReducerContext`.
///
/// `fp_owned_by_other` means the device fingerprint is already recorded against a *different*
/// identity whose player row still exists. That used to alias this device onto that account
/// (see `RequireAccount` below for why it no longer does).
#[derive(Debug, PartialEq, Eq)]
enum GuestEntry {
    /// The caller already has a live player: nothing to create.
    Resume,
    /// The caller has a player row but was eliminated.
    Respawn,
    /// Create a fresh account for the caller.
    Create,
    /// No account for the caller and no usable fingerprint, so the one-guest-per-device cap
    /// cannot be applied. Refused rather than waved through: a browser that blocks
    /// fingerprinting would otherwise be one guest per storage clear, which is the cheapest
    /// way to farm accounts there is.
    RequireAccount,
    /// No account for the caller, and the fingerprint belongs to somebody else's live
    /// account. A `visitorId` is a fuzzy hash of device characteristics, so two devices of
    /// the same model and build collide routinely; handing over the account on a match would
    /// mean handing a stranger the empire, the credits and the email settings. Verifying an
    /// email is the only proof of ownership, so that is what is asked for.
    DeviceTaken,
}

fn guest_entry(
    has_player: bool,
    eliminated: bool,
    has_email: bool,
    fp_present: bool,
    fp_owned_by_other: bool,
) -> GuestEntry {
    if has_player {
        return if eliminated { GuestEntry::Respawn } else { GuestEntry::Resume };
    }
    // A verified address is proof of an identity, so the device cap does not apply: the cost
    // of another account is another mailbox. This is also what makes the two refusals below
    // recoverable — the player registers and comes back through here.
    if has_email {
        return GuestEntry::Create;
    }
    if !fp_present {
        return GuestEntry::RequireAccount;
    }
    if fp_owned_by_other {
        return GuestEntry::DeviceTaken;
    }
    GuestEntry::Create
}

/// Refusals from `play_as_guest`, in English rather than as catalogue keys: the app is an
/// installable PWA, so a bundle that predates this can only show what the server sent, and a
/// raw key would be gibberish on screen. The current client matches the marker substrings and
/// shows its own translated copy instead (`GUEST_BLOCKED` in client/src/App.tsx, kept in step
/// by `both_refusals_carry_their_marker`).
const GUEST_NEEDS_ACCOUNT_MARKER: &str = "cannot start a guest session";
const GUEST_DEVICE_TAKEN_MARKER: &str = "already has a guest account";
const GUEST_NEEDS_ACCOUNT_ERR: &str =
    "Account required: this device cannot start a guest session.";
const GUEST_DEVICE_TAKEN_ERR: &str =
    "Account required: this device already has a guest account.";

/// Upsert the fingerprint -> guest-identity mapping used by the per-device cap.
///
/// A mapping that points at a different identity whose player row still exists is left
/// alone. Overwriting it would let a colliding device take the first owner's slot, and the
/// slot is the whole cap: the first account on a device keeps it until that account is gone
/// (see `discard_guest_account`, which clears the row).
fn record_guest_fingerprint(ctx: &ReducerContext, fingerprint: &str, identity: Identity) {
    match ctx.db.guest_fingerprint().fingerprint().find(&fingerprint.to_string()) {
        Some(row) => {
            if row.identity != identity
                && ctx.db.player().identity().find(row.identity).is_none()
            {
                ctx.db.guest_fingerprint().fingerprint().update(GuestFingerprint {
                    identity,
                    ..row
                });
            }
        }
        None => {
            ctx.db.guest_fingerprint().insert(GuestFingerprint {
                fingerprint: fingerprint.to_string(),
                identity,
            });
        }
    }
}

#[reducer(client_connected)]
pub fn client_connected(ctx: &ReducerContext) {
    // Players must explicitly call play_as_guest or log in — no spawning happens here.
    //
    // But `init` only runs on a fresh publish, so upgrading an already-running database
    // never re-seeds newly added schedules. Re-arm every world loop so a fix takes effect
    // on the live world (which may be deadlocked with every galaxy full) without a data
    // wipe. `migration_update` does this on each deploy too; this is the belt-and-braces
    // path for a database that somehow missed it. Idempotent, and it commits on its own,
    // so — unlike create_galaxy inside the erroring resolve_spawn path — it persists.
    ensure_world_loops(ctx);

    // Backfill quests. Accounts that already held a planet, a level-2 planet or a sun before
    // quests existed never trigger a recount on their own, so without this they would sit on
    // an unclaimed quest until their holdings happened to change. `evaluate_quests` is
    // idempotent and early-outs once all three are done, so this costs one index probe per
    // connection thereafter.
    evaluate_quests(ctx, primary_identity(ctx, ctx.sender()));
}

/// Release all assets owned by a player: planets, suns and black holes become neutral,
/// keeping their probe counts, while swarms and automations are deleted.
/// Resolve the caller's effective ("primary") identity.
///
/// Device identities that have been linked to an account via email
/// verification resolve to the account's primary identity; unlinked identities
/// resolve to themselves. Use this instead of `ctx.sender()` in every
/// player-action reducer so a player sees the same world on every device.
/// Resolve any (possibly device-alias) identity to its account's primary identity.
/// Device identities linked via email verification resolve to the account's primary;
/// unlinked identities resolve to themselves. Use this for service reducers that
/// receive a device identity but must act on the account (the counterpart to
/// `acting_identity`, which does the same for `ctx.sender()`).
fn primary_identity(ctx: &ReducerContext, id: Identity) -> Identity {
    match ctx.db.identity_link().identity().find(id) {
        Some(link) => link.primary_identity,
        None => id,
    }
}

fn acting_identity(ctx: &ReducerContext) -> Identity {
    primary_identity(ctx, ctx.sender())
}

/// Parse a hex-encoded identity, mapping the error to a user-facing string.
/// Centralizes the `Identity::from_hex(..).map_err(..)` idiom used by every
/// service reducer that receives an identity as a hex string argument.
fn parse_identity(hex: &str) -> Result<Identity, String> {
    Identity::from_hex(hex).map_err(|_| "Invalid identity hex".to_string())
}

/// Assert the caller is the registered `service` identity, returning it on success.
/// The single authorization gate for every service-only reducer (Stripe webhook,
/// email verification, push registration, world reset, …).
fn require_service(ctx: &ReducerContext) -> Result<Identity, String> {
    let sender = ctx.sender();
    let service = ctx.db.service_config().key().find(&"service".to_string())
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }
    Ok(sender)
}

/// Assert that a scheduled reducer was invoked by the scheduler and not by anyone else.
///
/// The `process_*` reducers pay out credits, mint energy and resolve swarms on the
/// scheduler's authority, and the SDK documents them as ordinary reducers that "may still
/// be called by clients" (`spacetimedb::reducer`, "Restricting scheduled reducers"),
/// recommending exactly this check. On 2.2 the host is stricter than that doc suggests: an
/// ordinary player is refused before the module sees the call, with "no such reducer" over
/// the WebSocket and a 404 over `/v1/database/../call/..`. The database owner is not, and
/// their call does reach the module.
///
/// So this closes the owner-shaped hole today and the client-shaped one if a later host
/// version opens it. `ctx.identity()` is the module's own identity, which only the
/// scheduler ever presents as the sender.
///
/// Every `process_*` reducer returns `()`, so callers log and return rather than erroring.
fn is_scheduler(ctx: &ReducerContext, reducer: &str) -> bool {
    let sender = ctx.sender();
    if sender == ctx.identity() {
        return true;
    }
    log::warn!("{}: refused direct call from {}", reducer, sender.to_hex());
    false
}

/// Premium actions — spending or receiving credits, buying/applying cosmetics —
/// require a verified (signed-up) account. Guests are deliberately barred from
/// holding ANY premium value. That invariant is what makes logging into an
/// existing account lossless: `verify_email` discards the device's guest on
/// log-in, and because a guest can never own credits or cosmetics there is never
/// any paid content to merge or lose (this eliminates the old account-link data
/// loss). Returns the verified `Player` on success.
fn require_verified_player(ctx: &ReducerContext, id: Identity) -> Result<Player, String> {
    let player = ctx.db.player().identity().find(id).ok_or("Player not found")?;
    if !player.verified {
        return Err("Verify your email to use premium features".to_string());
    }
    Ok(player)
}

/// The active subscription row for `feature_id`, if any — expired or not.
/// One row per (player, feature) is the invariant `buy_*` maintains.
fn find_subscription(ctx: &ReducerContext, id: Identity, feature_id: u32) -> Option<FeatureSubscription> {
    ctx.db.feature_subscription().player_id().filter(&id)
        .find(|s| s.feature_id == feature_id)
}

/// Gate for a rented feature: a verified account holding an unexpired subscription.
/// Note the guest reaper needs no matching change — it returns early on
/// `p.verified`, and a subscriber is always verified.
fn require_feature(ctx: &ReducerContext, id: Identity, feature_id: u32) -> Result<(), String> {
    require_verified_player(ctx, id)?;
    match find_subscription(ctx, id, feature_id) {
        Some(s) if s.expires_at > ctx.timestamp => Ok(()),
        _ => Err("Command Center subscription expired".to_string()),
    }
}

/// Refusal code for a missing or lapsed browser check.
///
/// Deliberately a stable machine-readable token rather than a sentence: the client matches
/// on it to re-solve and retry, and the landing screen renders `guestError` verbatim, so a
/// prose message here would reach players untranslated. The client maps this to
/// `attest.required` in every locale.
const ERR_HUMAN_CHECK: &str = "human_check_required";

/// How long one passed check is good for, and the bounds `record_attestation` clamps into.
/// Express proposes the TTL; the module owns its own invariants, so a misconfigured
/// environment variable cannot mint a year-long pass.
const ATTESTATION_TTL_MIN_MS: u64 = 60_000;
const ATTESTATION_TTL_MAX_MS: u64 = 24 * 60 * 60 * 1000;

/// Whether enforcement is switched on. A missing row means off — see `AttestationConfig`.
fn attestation_enforced(ctx: &ReducerContext) -> bool {
    ctx.db.attestation_config().key().find(&"attestation".to_string())
        .map(|c| c.enforce)
        .unwrap_or(false)
}

/// Actions a person takes RIGHT NOW require a recent browser check.
///
/// Production, automation and every `process_*` schedule sit outside this on purpose: a
/// lapsed check must never stop a swarm landing, a planet upgrading itself, or a payout
/// settling while the player is away. Only the reducers a human invokes are gated, and
/// only the ones that create or destroy value — the `clear_*` automation reducers stay
/// open so a player can always switch things off.
///
/// `id` must already be the primary identity (i.e. `acting_identity(ctx)`), or a linked
/// second device is refused for an attestation its own account holds.
fn require_attested(ctx: &ReducerContext, id: Identity) -> Result<(), String> {
    if !attestation_enforced(ctx) {
        return Ok(());
    }
    let fresh = ctx.db.human_attestation().identity().find(id)
        .is_some_and(|a| attestation_fresh(a.expires_at, ctx.timestamp));
    if fresh {
        return Ok(());
    }
    Err(ERR_HUMAN_CHECK.to_string())
}

/// Pure so the expiry boundary is testable without a `ReducerContext`.
/// Strictly-in-the-future, matching how `require_feature` reads `FeatureSubscription`.
fn attestation_fresh(expires_at: Timestamp, now: Timestamp) -> bool {
    expires_at > now
}

/// The full gate for a human-initiated action: prove a recent browser check, then spend a
/// token from the action budget.
///
/// The two halves fail differently, on purpose. A missing browser check returns `Err`, so
/// the client sees `human_human_check_required`, re-solves and retries — a silent no-op
/// there would look like the game ignoring the input. An exhausted budget still returns
/// `Ok(false)` and the caller still commits, for the rollback reason `allow_action`
/// documents at length.
///
/// The attestation check comes first so that a call refused for a missing check does not
/// also burn a budget token.
///
/// Same call-site rule as `allow_action`: use this from the `#[reducer]` entry point and
/// NEVER from a shared `*_as` helper, or `run_command` batches and the automation
/// schedulers would be gated per body.
fn allow_player_action(ctx: &ReducerContext, actor: Identity) -> Result<bool, String> {
    require_attested(ctx, actor)?;
    Ok(allow_action(ctx, actor))
}

/// Clamp a caller-proposed TTL into the range the module is willing to honour.
/// Pure, so the clamp is testable directly.
fn clamp_attestation_ttl(ttl_ms: u64) -> u64 {
    ttl_ms.clamp(ATTESTATION_TTL_MIN_MS, ATTESTATION_TTL_MAX_MS)
}

/// Discard a device's guest account when it logs into an existing account, moving its
/// credits to `into` (the account being logged into).
///
/// A guest holds throwaway world state and no cosmetics, but since meteorites pay guests
/// (`process_meteorite_expiry`) it CAN hold credits — the one thing here worth real
/// money, and the one thing a player would notice vanishing. Sweeping it into `into` is
/// what keeps this operation lossless; the transfer lives in this function rather than at
/// the call site so it cannot be forgotten. The device's guest-fingerprint mapping follows
/// the credits for the same reason: the device now belongs to `into`. Everything else —
/// world assets, clan membership/leadership, pending invites, private account rows — is
/// released or deleted so no orphaned references to `identity` remain.
fn discard_guest_account(ctx: &ReducerContext, identity: Identity, into: Identity) {
    // Move any credits earned as a guest before the private row is deleted below.
    if identity != into {
        let carried = effective_private(ctx, identity).map_or(0, |pp| pp.credits);
        if carried > 0 {
            add_credits(ctx, into, carried);
            log::info!(
                "discard_guest_account: carried {} credits from {} to {}",
                carried, identity.to_hex().to_string(), into.to_hex().to_string()
            );
        }
    }

    // Release world assets (planets, swarms, suns, automations).
    release_player_assets(ctx, identity);

    // Clean up clan membership / leadership.
    if let Some(membership) = ctx.db.clan_member().player_id().filter(identity).next() {
        let clan_id = membership.clan_id;
        match ctx.db.clan().clan_id().find(clan_id) {
            Some(clan) if clan.leader == identity => {
                // Disband the clan this identity led.
                let member_rows: Vec<u64> = ctx.db.clan_member().clan_id().filter(clan_id)
                    .map(|m| m.member_id)
                    .collect();
                for id in member_rows {
                    ctx.db.clan_member().member_id().delete(id);
                }
                let invite_rows: Vec<u64> = ctx.db.clan_invite().clan_id().filter(clan_id)
                    .map(|inv| inv.invite_id)
                    .collect();
                for id in invite_rows {
                    ctx.db.clan_invite().invite_id().delete(id);
                }
                ctx.db.clan().clan_id().delete(clan_id);
            }
            _ => {
                ctx.db.clan_member().member_id().delete(membership.member_id);
            }
        }
    }

    // Remove any invites addressed to or sent by this identity.
    let invites: Vec<u64> = ctx.db.clan_invite().iter()
        .filter(|inv| inv.to_player == identity || inv.from_player == identity)
        .map(|inv| inv.invite_id)
        .collect();
    for id in invites {
        ctx.db.clan_invite().invite_id().delete(id);
    }

    // Remove private account rows for this device identity. `log_preference` is keyed by
    // identity like the other two and is never rewritten once set, so a row left here
    // would outlive its player forever, and a later account that somehow reused the
    // identity would inherit its mutes.
    ctx.db.player_email().identity().delete(identity);
    ctx.db.pending_verification().identity().delete(identity);
    ctx.db.log_preference().identity().delete(identity);

    // Saved Command Center queries, for the same reason: they are keyed to an identity
    // that no longer has a player behind it.
    let stale_presets: Vec<u64> = ctx.db.command_preset().owner_id().filter(identity)
        .map(|p| p.preset_id)
        .collect();
    for id in stale_presets {
        ctx.db.command_preset().preset_id().delete(id);
    }

    // Hand any guest-fingerprint mapping to the account this one is merging into, rather
    // than deleting it. The device is not free afterwards: it belongs to `into`, and the
    // mapping is what says so. Deleting it left the device spoken for by nobody, so the
    // next time it arrived without a stored token `guest_entry` saw an unclaimed
    // fingerprint and created a brand-new empty guest instead of asking for the address
    // that owns the account — the same device, silently in a different world.
    let carried_fingerprints: Vec<String> = ctx.db.guest_fingerprint().iter()
        .filter(|gf| gf.identity == identity)
        .map(|gf| gf.fingerprint)
        .collect();
    for fingerprint in carried_fingerprints {
        ctx.db.guest_fingerprint().fingerprint().update(GuestFingerprint {
            fingerprint,
            identity: into,
        });
    }

    // Remove this player's individual tech upgrades, and the mirror row derived from them.
    let player_upgrades: Vec<u64> = ctx.db.player_upgrade().player_id().filter(identity)
        .map(|u| u.upgrade_id)
        .collect();
    for id in player_upgrades {
        ctx.db.player_upgrade().upgrade_id().delete(id);
    }
    ctx.db.player_tech().player_id().delete(identity);

    // Remove any cosmetic unlocks. A guest cannot own any (purchases require a
    // verified account), so this is normally a no-op — kept so a row can never be
    // orphaned against the deleted player.
    let player_unlocks: Vec<u64> = ctx.db.player_unlock().player_id().filter(identity)
        .map(|u| u.unlock_id)
        .collect();
    for id in player_unlocks {
        ctx.db.player_unlock().unlock_id().delete(id);
    }

    // Move completed quests to `into` rather than deleting them. The guest's credits went
    // across above, so a quest deleted here would be re-earned and paid a second time the
    // next time `evaluate_quests` runs. Kinds `into` already holds are dropped instead.
    if identity != into {
        let quest_rows: Vec<(u64, u8)> = ctx.db.player_quest().player_id().filter(identity)
            .map(|q| (q.quest_row_id, q.quest_kind))
            .collect();
        let target_kinds = completed_quest_kinds(ctx, into);
        for (row_id, kind) in quest_rows {
            match ctx.db.player_quest().quest_row_id().find(row_id) {
                Some(q) if !target_kinds.contains(&kind) => {
                    ctx.db.player_quest().quest_row_id().update(PlayerQuest { player_id: into, ..q });
                }
                _ => {
                    ctx.db.player_quest().quest_row_id().delete(row_id);
                }
            }
        }
    }

    // Remove this device's push subscriptions so no orphaned rows remain pointing at
    // the deleted identity (the aliased device now receives pushes under the primary).
    let push_subs: Vec<u64> = ctx.db.push_subscription().identity().filter(identity)
        .map(|s| s.sub_id)
        .collect();
    for id in push_subs {
        ctx.db.push_subscription().sub_id().delete(id);
    }

    // Hand this account's invites to `into`, for the same reason the credits move: it is
    // the same human, and a link they shared as a guest keeps paying them.
    //
    // Re-pointing can produce a self-referral — A invites B, then A logs into B's account
    // — so drop those rows rather than create one. Every other referral invariant assumes
    // `referrer != invitee`.
    let as_referrer: Vec<Referral> = ctx.db.referral().referrer().filter(identity).collect();
    for r in as_referrer {
        if r.invitee == into {
            ctx.db.referral().invitee().delete(r.invitee);
        } else {
            ctx.db.referral().invitee().update(Referral { referrer: into, ..r });
        }
    }

    // Void an unpaid invite naming this identity as the *invitee*. Somebody who owns
    // another account was not a new player, so it must not pay out. A paid row is kept:
    // deleting it would make the payout re-triggerable if the row were ever recreated.
    if let Some(r) = ctx.db.referral().invitee().find(identity) {
        if !r.paid {
            ctx.db.referral().invitee().delete(identity);
        }
    }

    // A code issued to this identity dies with it. Any link already shared stops
    // resolving, which is correct — the account behind it is gone.
    let codes: Vec<String> = ctx.db.referral_code().identity().filter(identity)
        .map(|c| c.code)
        .collect();
    for code in codes {
        ctx.db.referral_code().code().delete(code);
    }

    // Finally remove the player row and its owner-only companion.
    ctx.db.player().identity().delete(identity);
    ctx.db.player_private().identity().delete(identity);
}

fn release_player_assets(ctx: &ReducerContext, player_id: Identity) {
    let old_planets: Vec<u64> = owned_planet_ids(ctx, player_id).collect();
    for pid in old_planets {
        if let Some(planet) = ctx.db.planet().planet_id().find(pid) {
            put_planet(ctx, Planet {
                owner_id: None,
                ..planet
            });
        }
    }
    let old_swarms: Vec<u64> = ctx.db.swarm().owner_id().filter(player_id)
        .map(|s| s.swarm_id)
        .collect();
    for sid in old_swarms {
        ctx.db.swarm().swarm_id().delete(sid);
    }
    let old_attacks: Vec<u64> = ctx.db.attack_automation().owner_id().filter(player_id)
        .map(|a| a.source_planet_id)
        .collect();
    for id in old_attacks {
        ctx.db.attack_automation().source_planet_id().delete(id);
    }
    let old_upgrades: Vec<u64> = ctx.db.upgrade_automation().owner_id().filter(player_id)
        .map(|a| a.planet_id)
        .collect();
    for id in old_upgrades {
        ctx.db.upgrade_automation().planet_id().delete(id);
    }
    // Release suns: set owner_id to None, keeping their probe_count intact.
    let old_suns: Vec<u64> = owned_sun_ids(ctx, player_id).collect();
    for sid in old_suns {
        if let Some(sun) = ctx.db.sun().sun_id().find(sid) {
            put_sun(ctx, Sun {
                owner_id: None,
                ..sun
            });
        }
    }
    // Release black holes, on the same terms as suns. Combat used to be the only writer
    // of `black_hole.owner_id`, so a black hole held by a player who was then discarded
    // (`discard_guest_account`) or decayed (`process_guest_decay`) stayed owned by an
    // identity with no `player` row: it drew in no colour, reported "Unknown" as its
    // holder, and could never be collapsed by anyone, because only its owner may collapse
    // it. Nothing but a fresh conquest could free it.
    //
    // The garrison is kept too, for the reason it is on a sun: a released body keeps the
    // probes it already has, so a player abandoning a black hole doesn't hand the next
    // conqueror an empty shell.
    let old_black_holes: Vec<u64> = ctx.db.black_hole().iter()
        .filter(|b| b.owner_id == Some(player_id))
        .map(|b| b.galaxy_id)
        .collect();
    for gid in old_black_holes {
        if let Some(bh) = ctx.db.black_hole().galaxy_id().find(gid) {
            ctx.db.black_hole().galaxy_id().update(BlackHole {
                owner_id: None,
                ..bh
            });
        }
    }
    // The player no longer owns any planets or suns; refresh both cached counts so they
    // don't stay frozen at the pre-release value (otherwise the win condition and the
    // "owned planets"/"owned suns" totals over-count released/respawned players).
    //
    // `recount_planets` belongs here for the same reason `recount_suns` always did. Without
    // it a voluntary `restart_player` left `planet_count` reading its pre-restart value
    // while the planet rows themselves were already neutral — the only place the cached
    // count and the ownership tables disagreed.
    recount_planets(ctx, player_id);
    recount_suns(ctx, player_id);
    // Delete sun swarms owned by the player
    let old_sun_swarms: Vec<u64> = ctx.db.sun_swarm().owner_id().filter(player_id)
        .map(|s| s.swarm_id)
        .collect();
    for sid in old_sun_swarms {
        ctx.db.sun_swarm().swarm_id().delete(sid);
    }
    // Delete sun attack automations owned by the player
    let old_sun_attacks: Vec<u64> = ctx.db.sun_attack_automation().owner_id().filter(player_id)
        .map(|a| a.source_sun_id)
        .collect();
    for id in old_sun_attacks {
        ctx.db.sun_attack_automation().source_sun_id().delete(id);
    }
}

/// Spawn a new guest player. Called explicitly by the client when the user
/// chooses to play as a guest from the landing screen.
/// Pure core of `galaxy_owned_fraction`: the share of a galaxy that is claimed, with each
/// body weighted by what it costs to take (`PLANET_CLAIM_WEIGHT` and friends). A galaxy with
/// nothing in it → 0.0.
///
/// Weighting rather than counting heads is what makes the number mean "how much of this
/// galaxy is really held". Planets are numerous and cheap, the black hole is singular and
/// expensive; counting them one for one let a galaxy whose every sun and its core had fallen
/// still read as untouched. Everything downstream — the border toll, and through
/// GALAXY_OCCUPANCY_FULL the spawn placement — moves with it.
///
/// The weights multiply in u64. A galaxy tops out near 122'250 weighted points, so nothing
/// here is near an overflow.
fn owned_fraction_of(
    owned_planets: u64, total_planets: u64,
    owned_suns: u64, total_suns: u64,
    owned_holes: u64, total_holes: u64,
) -> f64 {
    let weigh = |planets: u64, suns: u64, holes: u64| {
        planets * PLANET_CLAIM_WEIGHT + suns * SUN_CLAIM_WEIGHT + holes * BLACK_HOLE_CLAIM_WEIGHT
    };
    let total = weigh(total_planets, total_suns, total_holes);
    if total == 0 {
        return 0.0;
    }
    weigh(owned_planets, owned_suns, owned_holes) as f64 / total as f64
}

/// Weighted fraction of a galaxy that is owned by some player (0.0 = everything neutral,
/// 1.0 = fully claimed), counting planets, suns and the black hole. Empty galaxy → 0.0.
fn galaxy_owned_fraction(ctx: &ReducerContext, galaxy_id: u64) -> f64 {
    // Meteorites are not capacity — they come and go on their own timer. Build the set
    // once (a handful of rows) rather than an index lookup per planet: this runs on the
    // galaxy-maintenance tick over every planet in the galaxy.
    let meteorites: HashSet<u64> = ctx.db.meteorite().galaxy_id().filter(galaxy_id)
        .map(|m| m.planet_id)
        .collect();
    let mut total_planets = 0u64;
    let mut owned_planets = 0u64;
    for p in ctx.db.planet().galaxy_id().filter(galaxy_id) {
        if meteorites.contains(&p.planet_id) { continue; }
        total_planets += 1;
        if p.owner_id.is_some() { owned_planets += 1; }
    }
    let mut total_suns = 0u64;
    let mut owned_suns = 0u64;
    for s in ctx.db.sun().galaxy_id().filter(galaxy_id) {
        total_suns += 1;
        if s.owner_id.is_some() { owned_suns += 1; }
    }
    // Exactly one per galaxy, keyed by galaxy_id, so this is a primary-key lookup rather
    // than a scan. `None` only during generation, before `create_galaxy` has inserted it.
    let (total_holes, owned_holes) = match ctx.db.black_hole().galaxy_id().find(galaxy_id) {
        Some(bh) => (1, if bh.owner_id.is_some() { 1 } else { 0 }),
        None => (0, 0),
    };
    owned_fraction_of(
        owned_planets, total_planets,
        owned_suns, total_suns,
        owned_holes, total_holes,
    )
}

/// Ready galaxies that are still under `GALAXY_OCCUPANCY_FULL`, ordered by owned-fraction
/// ascending (emptiest first) so joining players fill the readiest galaxy first.
fn spawnable_galaxies_by_room(ctx: &ReducerContext) -> Vec<u64> {
    spawnable_ordered(&ready_galaxy_fractions(ctx))
}

/// `(galaxy_id, owned_fraction)` for every ready galaxy, in `galaxy().iter()` order.
///
/// Computing this walks every planet and sun of every ready galaxy, so callers that need both the
/// emptiest fraction and the spawnable ordering take it once and derive both from the result
/// rather than paying for the walk twice.
fn ready_galaxy_fractions(ctx: &ReducerContext) -> Vec<(u64, f64)> {
    ctx.db.galaxy().iter()
        .filter(|g| g.ready)
        .map(|g| (g.galaxy_id, galaxy_owned_fraction(ctx, g.galaxy_id)))
        .collect()
}

/// Pure core of `spawnable_galaxies_by_room`: drop the galaxies at or over capacity, then
/// order the rest emptiest first.
///
/// The sort is stable, so galaxies tied on occupancy keep the order they came in — the order
/// `galaxy().iter()` yields. `resolve_spawn` takes the first entry with ring room, so an
/// unstable sort would shuffle joining players between equally empty galaxies for no reason.
fn spawnable_ordered(fracs: &[(u64, f64)]) -> Vec<u64> {
    let mut ready: Vec<(u64, f64)> = fracs.iter()
        .copied()
        .filter(|(_, frac)| *frac < GALAXY_OCCUPANCY_FULL)
        .collect();
    ready.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
    ready.into_iter().map(|(id, _)| id).collect()
}

/// Owned fraction of the emptiest ready galaxy, or `None` when none is ready.
fn readiest_fraction(fracs: &[f64]) -> Option<f64> {
    fracs.iter().fold(None, |acc: Option<f64>, f| Some(acc.map_or(*f, |a: f64| a.min(*f))))
}

/// Whether the world should provision a fresh galaxy: when there are none, when the emptiest
/// is filling past the prep threshold (so a spawnable galaxy is ready before the current one
/// fills up), or when no existing ring can currently take a spawn.
///
/// `spawn_available` is a closure, not a bool, because answering it means searching galaxies
/// for a clear ring planet — the most expensive thing the maintenance tick does. Past the prep
/// threshold the answer cannot change the outcome, and `||` short-circuits, so it is never
/// computed there.
fn needs_new_galaxy(readiest: Option<f64>, spawn_available: impl FnOnce() -> bool) -> bool {
    match readiest {
        None => true,
        Some(frac) => frac >= GALAXY_PREP_THRESHOLD || !spawn_available(),
    }
}

/// Resolve both the galaxy and the home position a joining player should spawn at: the
/// emptiest under-capacity galaxy that still has a clear planet inside its spawn ring, and a
/// random such planet within it. Because spawns are confined to the ring (see
/// `find_spawn_planet`), a galaxy whose ring is saturated is skipped even if it is under
/// capacity. When no galaxy can currently accept a ring spawn, signal the caller to retry —
/// a fresh galaxy is provisioned out of band by `process_galaxy_maintenance` (which commits;
/// creating one here would be rolled back with the erroring reducer).
fn resolve_spawn(ctx: &ReducerContext) -> Result<(u64, Vec2), String> {
    for galaxy_id in spawnable_galaxies_by_room(ctx) {
        if let Some(pos) = find_spawn_planet(ctx, galaxy_id) {
            return Ok((galaxy_id, pos));
        }
    }
    Err("The world is being generated — try again in a moment".to_string())
}

/// Bring every ready galaxy's `cross_loss_pct` up to date with how much of it is claimed.
///
/// Only writes rows whose toll actually moved. `galaxy` is public and every connected
/// client subscribes to all of it, so an unconditional update would fan every galaxy row
/// out to the whole world every GALAXY_MAINTENANCE_INTERVAL_MS for a number that changes
/// a few times an hour — the same reason `write_planet_count` compares before writing.
fn refresh_border_tolls(ctx: &ReducerContext, fracs: &[(u64, f64)]) {
    for (galaxy_id, frac) in fracs {
        let Some(galaxy) = ctx.db.galaxy().galaxy_id().find(*galaxy_id) else { continue };
        let age_ms = timestamp_ms(ctx.timestamp).saturating_sub(timestamp_ms(galaxy.created_at));
        let pct = galaxy_border_toll(age_ms, *frac);
        if galaxy.cross_loss_pct == pct {
            continue;
        }
        ctx.db.galaxy().galaxy_id().update(Galaxy { cross_loss_pct: pct, ..galaxy });
    }
}

/// Ensure there is always a galaxy players can spawn into. Galaxy creation lives here — in
/// a reducer that COMMITS — rather than in `resolve_spawn`, whose Err return would roll back
/// the creation. Runs on the schedule set up by `schedule_galaxy_maintenance`.
#[reducer]
pub fn process_galaxy_maintenance(ctx: &ReducerContext, _job: GalaxyMaintenanceSchedule) {
    if !is_scheduler(ctx, "process_galaxy_maintenance") { return; }
    // One walk of the planet table, feeding the border tolls below, the emptiest-fraction
    // check and the spawnable ordering. This runs every GALAXY_MAINTENANCE_INTERVAL_MS
    // whether or not anyone is online, so it is worth not doing twice.
    //
    // Taken OUTSIDE the one-galaxy-at-a-time guard below: the tolls are read by every
    // launch, and freezing them for as long as a new galaxy takes to generate would price
    // crossings off stale occupancy.
    let fracs = ready_galaxy_fractions(ctx);
    refresh_border_tolls(ctx, &fracs);
    // Only ever generate one galaxy at a time; wait for the in-flight one to finish.
    if !ctx.db.galaxy().iter().any(|g| !g.ready) {
        let readiest = readiest_fraction(&fracs.iter().map(|(_, f)| *f).collect::<Vec<f64>>());
        // Past the prep threshold we already know a galaxy is needed, and the ring check is by
        // far the most expensive part of this tick — so only ask when the answer can matter.
        // A galaxy that can currently accept a ring spawn means "under capacity AND with a
        // clear planet in its spawn ring": spawns are confined to the ring, so a saturated
        // ring means no room even below the occupancy cap, mirroring what a joining player
        // sees.
        if needs_new_galaxy(readiest, || {
            spawnable_ordered(&fracs).into_iter().any(|id| galaxy_has_spawn_room(ctx, id))
        }) {
            create_galaxy(ctx);
        }
    }
}

// ── Meteorites ────────────────────────────────────────────────────────────────

/// Pure math: an area-uniform point in a disk of `radius`, from two rolls in [0, 1).
/// `u1.sqrt()` is what makes it uniform over AREA — using `u1` directly would pile
/// meteorites into the core, where the garrison is 200-1000 probes and nobody could
/// take them.
fn disk_offset_from_rolls(u1: f64, u2: f64, radius: i32) -> (i32, i32) {
    let r = u1.clamp(0.0, 1.0).sqrt() * radius as f64;
    let theta = u2.clamp(0.0, 1.0) * std::f64::consts::TAU;
    // `round` can land one unit outside the disk at the rim; clamp back so the result
    // always satisfies dx² + dy² <= radius².
    let mut dx = (r * theta.cos()).round() as i32;
    let mut dy = (r * theta.sin()).round() as i32;
    while dx * dx + dy * dy > radius * radius {
        dx -= dx.signum();
        dy -= dy.signum();
    }
    (dx, dy)
}

/// Whether a body already stands on the exact cell (x, y). Planets and suns share the
/// grid, so both must be checked. A point lookup on each position index — both columns are
/// in the key, so nothing is filtered in Rust.
fn cell_occupied(ctx: &ReducerContext, x: i32, y: i32) -> bool {
    ctx.db.planet().planet_pos().filter((x, y)).next().is_some()
        || ctx.db.sun().sun_pos().filter((x, y)).next().is_some()
}

/// Place one meteorite on a free cell of `galaxy`, alive for `lifetime_ms`, and arm its
/// expiry. Returns the new planet id, or `None` if the galaxy is already at
/// METEORITE_MAX_PER_GALAXY or every sampled cell was taken.
///
/// The body is a plain neutral level-1 planet with the standard garrison for its
/// distance from the core (`initial_neutral_probe_count`) — the same roll galaxy
/// generation uses, which is what makes rim meteorites free money and core ones a fight.
fn try_spawn_meteorite(ctx: &ReducerContext, galaxy: &Galaxy, lifetime_ms: u64) -> Option<u64> {
    if ctx.db.meteorite().galaxy_id().filter(galaxy.galaxy_id).count() >= METEORITE_MAX_PER_GALAXY {
        return None;
    }
    let (cx, cy) = (galaxy.center_x, galaxy.center_y);
    for _ in 0..METEORITE_PLACEMENT_ATTEMPTS {
        let (dx, dy) = disk_offset_from_rolls(
            ctx.rng().gen_range(0.0..1.0),
            ctx.rng().gen_range(0.0..1.0),
            GALAXY_RADIUS,
        );
        if dx == 0 && dy == 0 {
            continue; // reserved for the black hole
        }
        let (ax, ay) = (cx + dx, cy + dy);
        if cell_occupied(ctx, ax, ay) {
            continue;
        }
        let planet = insert_planet(ctx, Planet {
            planet_id: 0,
            owner_id: None,
            position_x: ax,
            position_y: ay,
            probe_count: initial_neutral_probe_count(ctx, ax, ay, cx, cy),
            level: 1,
            last_update_tick: ctx.timestamp,
            galaxy_id: galaxy.galaxy_id,
            owner_key: unowned_key(), // `insert_planet` derives it from `owner_id` anyway
        });
        let expires_at = ctx.timestamp + std::time::Duration::from_millis(lifetime_ms);
        ctx.db.meteorite().insert(Meteorite {
            planet_id: planet.planet_id,
            galaxy_id: galaxy.galaxy_id,
            position_x: ax,
            position_y: ay,
            expires_at,
        });
        ctx.db.meteorite_expiry_schedule().insert(MeteoriteExpirySchedule {
            scheduled_id: 0,
            scheduled_at: ScheduleAt::Time(expires_at),
            planet_id: planet.planet_id,
        });
        return Some(planet.planet_id);
    }
    log::warn!(
        "try_spawn_meteorite: no free cell in galaxy {} after {} attempts",
        galaxy.galaxy_id, METEORITE_PLACEMENT_ATTEMPTS
    );
    None
}

/// Seed one meteorite in every ready galaxy. With a 60 min lifetime and a 15 min interval
/// each galaxy settles at four live meteorites.
#[reducer]
pub fn process_meteorite_spawn(ctx: &ReducerContext, _job: MeteoriteSpawnSchedule) {
    if !is_scheduler(ctx, "process_meteorite_spawn") { return; }
    let galaxies: Vec<Galaxy> = ctx.db.galaxy().iter().filter(|g| g.ready).collect();
    for galaxy in galaxies {
        try_spawn_meteorite(ctx, &galaxy, METEORITE_LIFETIME_MS);
    }
}

/// Remove a meteorite's body and everything that pointed at it: its own automations and
/// pending schedules, plus `attack_automation` rows ELSEWHERE that were relaying into it
/// (their target row is about to vanish, so they could never fire again and would keep
/// drawing a live arrow to nothing). The narrow-scope twin of the per-planet cleanup in
/// `collapse_galaxy`.
///
/// In-flight swarms aimed at the body go too. `process_swarm_arrival` would discard them
/// on arrival anyway, but a swarm launched just before the timer ran out would keep flying
/// for minutes toward a planet that is no longer on the map — visible to its owner and
/// counted by `planet_under_attack` the whole way. Dropping them here makes the attack
/// vanish with the meteorite. Their arrival jobs are left to fire and no-op on the missing
/// row: `swarm_arrival_schedule` has no index on `swarm_id`, so clearing them would cost a
/// full scan of every pending arrival in the world.
fn remove_meteorite_body(ctx: &ReducerContext, planet_id: u64) {
    ctx.db.attack_automation().source_planet_id().delete(planet_id);
    ctx.db.upgrade_automation().planet_id().delete(planet_id);
    let scheds: Vec<u64> = ctx.db.planet_automation_schedule().planet_id().filter(planet_id)
        .map(|s| s.scheduled_id)
        .collect();
    for sid in scheds {
        ctx.db.planet_automation_schedule().scheduled_id().delete(sid);
    }

    let stale_sources: Vec<u64> = ctx.db.attack_automation().iter()
        .filter(|a| a.target_sun_id == 0 && a.target_planet_id == planet_id)
        .map(|a| a.source_planet_id)
        .collect();
    for source_id in stale_sources {
        ctx.db.attack_automation().source_planet_id().delete(source_id);
        // The source keeps producing and its pending schedule was sized for the
        // automation just removed — re-evaluate so the timer matches reality.
        reschedule_planet_automation(ctx, source_id);
    }

    let inbound: Vec<u64> = ctx.db.swarm().target_planet_id().filter(planet_id)
        .filter(|s| s.target_sun_id == 0)
        .map(|s| s.swarm_id)
        .collect();
    for swarm_id in inbound {
        ctx.db.swarm().swarm_id().delete(swarm_id);
    }

    ctx.db.planet().planet_id().delete(planet_id);
    ctx.db.meteorite().planet_id().delete(planet_id);
}

/// Pay out a meteorite and remove it. Whoever owns the body at this moment gets
/// METEORITE_REWARD_CREDITS; a meteorite nobody took (or that was released back to
/// neutral when its holder restarted or decayed) simply pays nobody.
///
/// Deliberately NOT gated on `require_verified_player`, unlike every other path that
/// touches credits. Meteorites are the game's only free credit income and gating them on
/// a linked email would put the one thing a guest can earn behind the sign-up. A guest
/// can hold the credits but still cannot spend them — every spend reducer keeps its own
/// verified check — so the balance is what prompts them to link an email. See
/// `process_guest_decay` and the log-in path in `verify_email` for the two invariants
/// this decision changed.
#[reducer]
pub fn process_meteorite_expiry(ctx: &ReducerContext, job: MeteoriteExpirySchedule) {
    if !is_scheduler(ctx, "process_meteorite_expiry") { return; }
    let Some(meteorite) = ctx.db.meteorite().planet_id().find(job.planet_id) else {
        return; // already collapsed away with its galaxy, or reset
    };
    if let Some(planet) = ctx.db.planet().planet_id().find(job.planet_id) {
        if let Some(owner) = planet.owner_id {
            // Credit the ACCOUNT, not the device: a player logged in on a second device
            // holds planets under an alias identity whose own private row is discarded.
            let account = primary_identity(ctx, owner);
            add_credits(ctx, account, METEORITE_REWARD_CREDITS);
            insert_log(
                ctx, account, LOG_TYPE_METEORITE,
                meteorite.planet_id, meteorite.position_x, meteorite.position_y,
                log_detail("log.meteorite", &[&METEORITE_REWARD_CREDITS.to_string()]),
            );
        }
    }
    remove_meteorite_body(ctx, job.planet_id);
}

/// Service-only: force a meteorite into `galaxy_id` now, outside the spawn cadence, with
/// `lifetime_ms` to live (0 = the standard METEORITE_LIFETIME_MS). Lets an operator run a
/// shower or a short-fuse event, and lets the e2e suite watch a full spawn-to-payout cycle
/// without waiting an hour. Gated because meteorites mint credits.
#[reducer]
pub fn spawn_meteorite(ctx: &ReducerContext, galaxy_id: u64, lifetime_ms: u64) -> Result<(), String> {
    require_service(ctx)?;
    let galaxy = ctx.db.galaxy().galaxy_id().find(galaxy_id)
        .ok_or("No such galaxy")?;
    let lifetime = if lifetime_ms == 0 { METEORITE_LIFETIME_MS } else { lifetime_ms };
    match try_spawn_meteorite(ctx, &galaxy, lifetime) {
        Some(_) => Ok(()),
        None => Err("Could not place a meteorite in that galaxy".to_string()),
    }
}

/// Service-only: hand `sun_id` to `owner_hex` with a garrison of `probe_count`.
///
/// Exists for the same reason `spawn_meteorite` does. A sun is tens of grid units from any
/// spawn point, and a swarm crosses one unit in 15 s at the rim, so taking a sun the honest
/// way is upwards of ten minutes — which puts every sun-sourced interaction (the relay dial,
/// black-hole launches, sun automation) out of reach of an end-to-end test. Resolving the
/// arrival that a capture would have resolved leaves the sun in exactly the state a conquest
/// leaves it in, including the sun counts and the neighbours' production boost.
///
/// The garrison is cleared before combat so the grant cannot be refused by whoever holds the
/// sun; `probe_count` is what the new owner ends up with, and a grant of nothing would flip
/// no ownership at all, so it is floored at one.
#[reducer]
pub fn grant_sun(
    ctx: &ReducerContext,
    sun_id: u64,
    owner_hex: String,
    probe_count: u32,
) -> Result<(), String> {
    require_service(ctx)?;
    let owner = primary_identity(ctx, parse_identity(&owner_hex)?);
    let sun = ctx.db.sun().sun_id().find(sun_id).ok_or("No such sun")?;
    apply_sun_combat(
        ctx,
        Sun { probe_count: 0, owner_id: None, ..sun },
        owner,
        probe_count.max(1),
    );
    Ok(())
}

/// Planet ids that are meteorites, for the counters that must ignore them. The table
/// holds a handful of rows per galaxy, so one set beats an index lookup per planet.
fn meteorite_planet_ids(ctx: &ReducerContext) -> HashSet<u64> {
    ctx.db.meteorite().iter().map(|m| m.planet_id).collect()
}

// ── Referral links ────────────────────────────────────────────────────────────

/// Allocate a code no account holds yet. Mirrors `generate_guest_username` for the RNG
/// idiom. Returns `None` if every attempt collided, which at 1.07e9 codes means
/// something is badly wrong rather than that the space is full — the caller surfaces it
/// as an error instead of inserting a duplicate.
fn generate_referral_code(ctx: &ReducerContext) -> Option<String> {
    for _ in 0..8 {
        let indices: Vec<usize> = (0..REFERRAL_CODE_LEN)
            .map(|_| ctx.rng().gen_range(0..REFERRAL_CODE_ALPHABET.len()))
            .collect();
        let code = referral_code_from_indices(&indices);
        if ctx.db.referral_code().code().find(&code).is_none() {
            return Some(code);
        }
    }
    None
}

/// Create this player's invite code if they have none, then no-op. Called by the invite
/// section of the Customize panel when it opens.
///
/// Deliberately NOT gated on `require_verified_player`, unlike every reducer that *spends*
/// credits. Anybody may share a link and anybody may be paid for it, the same call this
/// module already makes for meteorites (`process_meteorite_expiry`). Gating the link on a
/// linked email would put the growth mechanic behind the sign-up it is meant to drive.
#[reducer]
pub fn ensure_referral_code(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if ctx.db.player().identity().find(sender).is_none() {
        return Err("Player not found".to_string());
    }
    if ctx.db.referral_code().identity().filter(sender).next().is_some() {
        return Ok(());
    }
    let code = generate_referral_code(ctx).ok_or("Could not allocate an invite code")?;
    ctx.db.referral_code().insert(ReferralCode {
        code,
        identity: sender,
        created_at: ctx.timestamp,
    });
    Ok(())
}

/// Attribute a brand-new account to the owner of `code`.
///
/// Every rejection is a silent no-op. This runs inside the spawn path, and a stale,
/// mistyped or self-referring link must never stop somebody from entering the game.
fn record_referral(ctx: &ReducerContext, invitee: Identity, code: &str) {
    let Some(code) = sanitize_referral_code(code) else { return; };
    let Some(row) = ctx.db.referral_code().code().find(&code) else { return; };
    // The code row records whichever identity owned it at issue time. Resolve it the way
    // every other cross-account path does, so an owner who has since logged in on another
    // device is still the one credited.
    let referrer = primary_identity(ctx, row.identity);
    if referrer == invitee {
        return;
    }
    if ctx.db.player().identity().find(referrer).is_none() {
        return;
    }
    // The invitee is brand new, so a row can only exist if two calls raced; the primary
    // key would reject the second insert anyway.
    if ctx.db.referral().invitee().find(invitee).is_some() {
        return;
    }
    ctx.db.referral().insert(Referral {
        invitee,
        referrer,
        created_at: ctx.timestamp,
        paid: false,
    });
}

/// Pay out one referral if its invitee has crossed the energy bar. No-ops when the row is
/// already paid, when either player row is gone, or when the bar is still outstanding.
///
/// Deliberately NOT gated on `require_verified_player`, following
/// `process_meteorite_expiry`: a guest can be paid, and holding a balance they cannot
/// spend yet is what prompts them to link an email. The two invariants that decision
/// changed are already handled — `discard_guest_account` carries a guest's credits into
/// the account it merges with, and `process_guest_decay` no longer treats a balance as
/// proof of purchase.
fn settle_referral(ctx: &ReducerContext, row: Referral) {
    // Both sides may have become aliases since the row was written.
    let invitee = primary_identity(ctx, row.invitee);
    let referrer = primary_identity(ctx, row.referrer);
    if ctx.db.player().identity().find(invitee).is_none() {
        return;
    }
    if ctx.db.player().identity().find(referrer).is_none() {
        return;
    }
    if !referral_payable(row.paid, total_energy_of(ctx, invitee)) {
        return;
    }

    // Mark first: a row that pays twice is worse than one that pays late, and both writes
    // land in the same transaction anyway.
    ctx.db.referral().invitee().update(Referral { paid: true, ..row });
    add_credits(ctx, referrer, REFERRAL_REWARD_CREDITS);

    // The forensic record. `game_log` prunes to MAX_LOGS_PER_PLAYER, so it is not an
    // audit trail; this line is.
    log::info!(
        "settle_referral: paid {} credits to {} for {}",
        REFERRAL_REWARD_CREDITS,
        referrer.to_hex().to_string(),
        invitee.to_hex().to_string(),
    );

    // Strictly after the grant, and never gating it: `insert_log` returns early when the
    // player has unsubscribed from this type, which must cost them the notification and
    // not the credits. Home coordinates rather than (0,0) because the Logs panel treats
    // any non-clan log as spatial and pans to it on click; (0,0) would throw the camera
    // out to the world origin.
    let referrer_home = ctx.db.player().identity().find(referrer)
        .map(|p| (p.home_x, p.home_y))
        .unwrap_or((0, 0));
    insert_log(
        ctx, referrer, LOG_TYPE_REFERRAL,
        0, referrer_home.0, referrer_home.1,
        log_detail(
            "log.referral",
            &[
                &username_for_identity(ctx, invitee),
                &REFERRAL_QUALIFY_TOTAL_ENERGY.to_string(),
                &REFERRAL_REWARD_CREDITS.to_string(),
            ],
        ),
    );
}

/// Periodic reducer: pay out every referral whose invitee has crossed the energy bar.
///
/// A sweep rather than a hook in `process_sun_production`. That reducer fires once per
/// owned sun per SUN_PRODUCTION_INTERVAL_MS across the whole world, so a referral lookup
/// there would tax the hot path forever, for every established player, to catch an event
/// that happens once in an account's life. Here the cost tracks the *unpaid* set via the
/// `paid` index, which drains as rewards land, and the qualification rule can be retuned
/// without touching anything on the production path.
#[reducer]
pub fn process_referral_rewards(ctx: &ReducerContext, _job: ReferralCheckSchedule) {
    if !is_scheduler(ctx, "process_referral_rewards") { return; }
    // Snapshot before mutating: never write a table while iterating it.
    let pending: Vec<Referral> = ctx.db.referral().paid().filter(false).collect();
    for row in pending {
        settle_referral(ctx, row);
    }
}

/// Respawn an eliminated player in-place: pick a galaxy, release leftover assets,
/// reset transient state, and re-establish a home planet. Preserves identity,
/// username, color, verified, credits, etc.
fn respawn_player(ctx: &ReducerContext, p: Player) -> Result<(), String> {
    let sender = p.identity;
    // Release any leftover assets (planets, swarms, automations) first, so the freed planets
    // don't count against this player's own respawn — neither toward galaxy occupancy nor as
    // enemy territory blocking a spawn-ring spot.
    release_player_assets(ctx, sender);
    // Pick a galaxy with a free spawn-ring spot and the home position within it;
    // retry-on-generating handled inside. (On Err the whole reducer rolls back, including the
    // release above, leaving the player untouched to retry.)
    let (galaxy_id, home_pos) = resolve_spawn(ctx)?;
    // Re-read for the same reason `restart_player` does: the caller's `p` predates
    // `release_player_assets`, which recounted this row. Spreading `p` would put the
    // pre-release `sun_count` back — `planet_count` was already being overridden explicitly,
    // but `sun_count` silently survived, leaving a respawned player counting suns they no
    // longer hold toward the win condition.
    let p = ctx.db.player().identity().find(sender).unwrap_or(p);
    // Respawn in-place, preserving username, color, verified, credits, etc.
    ctx.db.player().identity().update(Player {
        eliminated: false,
        home_x: home_pos.x,
        home_y: home_pos.y,
        planet_count: 0,
        ..p
    });
    update_private(ctx, sender, |pp| {
        pp.last_active = ctx.timestamp;
        pp.has_interacted = false;
        pp.last_seen_log_id = 0;
        pp.last_seen_chat_id = 0;
    });
    establish_home(ctx, &home_pos, sender, galaxy_id);
    recount_planets(ctx, sender);
    Ok(())
}

/// Legacy entry point, kept at its exact arity so a client bundle that predates referral
/// links keeps working after a publish. The app is an installable PWA with a service
/// worker, so a cached bundle can outlive a deploy; if this signature changed in place,
/// such a client's spawn call would fail on an argument error and park the user on the
/// guest-error screen. The current client always calls `play_as_guest_referred`.
#[reducer]
pub fn play_as_guest(ctx: &ReducerContext, fingerprint: String) -> Result<(), String> {
    play_as_guest_inner(ctx, fingerprint, String::new())
}

/// `referral_code` is the `?ref=` value the client captured on landing, or empty when the
/// player did not arrive on an invite link. Empty-string-as-absent follows `grant_credits`
/// and its `session_id`.
#[reducer]
pub fn play_as_guest_referred(
    ctx: &ReducerContext,
    fingerprint: String,
    referral_code: String,
) -> Result<(), String> {
    play_as_guest_inner(ctx, fingerprint, referral_code)
}

fn play_as_guest_inner(
    ctx: &ReducerContext,
    fingerprint: String,
    referral_code: String,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let fp = sanitize_fingerprint(&fingerprint);
    let player = ctx.db.player().identity().find(sender);
    // Doubles as the verified flag on the row created below, for the login-before-play case.
    let already_verified = ctx.db.player_email().identity().find(sender).is_some();
    // Whether the device fingerprint is spoken for by another account that still exists.
    let fp_owned_by_other = fp.as_ref().is_some_and(|fp| {
        ctx.db.guest_fingerprint().fingerprint().find(&fp.to_string())
            .is_some_and(|row| {
                row.identity != sender
                    && ctx.db.player().identity().find(primary_identity(ctx, row.identity)).is_some()
            })
    });

    match guest_entry(
        player.is_some(),
        player.as_ref().is_some_and(|p| p.eliminated),
        already_verified,
        fp.is_some(),
        fp_owned_by_other,
    ) {
        GuestEntry::Resume => {
            // Keep this device's mapping fresh so the cap also protects accounts
            // that were created before fingerprinting existed.
            if let Some(ref fp) = fp {
                record_guest_fingerprint(ctx, fp, sender);
            }
            return Ok(());
        }
        GuestEntry::Respawn => {
            if let Some(ref fp) = fp {
                record_guest_fingerprint(ctx, fp, sender);
            }
            // Unreachable: `Respawn` is only returned when the row exists. An `Err` rather
            // than an unwrap, because a panic takes the whole WASM instance down.
            let Some(p) = player else { return Err("Player not found".to_string()) };
            return respawn_player(ctx, p);
        }
        GuestEntry::RequireAccount => return Err(GUEST_NEEDS_ACCOUNT_ERR.to_string()),
        GuestEntry::DeviceTaken => return Err(GUEST_DEVICE_TAKEN_ERR.to_string()),
        GuestEntry::Create => {}
    }

    // Only a brand-new ACCOUNT needs a browser check. Every branch above has returned by
    // now — resume, respawn and device-alias all reach a world without one — so a player
    // coming back is never challenged, and the check costs a solve exactly once, at the
    // moment an identity is minted. That is the point of gating here rather than at the top
    // of the reducer: it prices automated account creation without putting a captcha in
    // front of someone reopening the tab.
    require_attested(ctx, sender)?;

    // Brand-new device with no player yet: pick a galaxy with a free spawn-ring spot and the
    // home position within it (retry-on-generating handled inside).
    let (galaxy_id, home_pos) = resolve_spawn(ctx)?;

    let color = generate_color(ctx);
    let username = generate_guest_username(ctx);
    let username_lower = username.to_lowercase();
    ctx.db.player().insert(Player {
        identity: sender,
        username,
        username_lower,
        color,
        home_x: home_pos.x,
        home_y: home_pos.y,
        eliminated: false,
        verified: already_verified,
        planet_count: 0,
        sun_count: 0,
        animation: 0,
        total_energy: 0,
        collapse_count: 0,
    });
    // Owner-only companion row holding the private, churny fields.
    ctx.db.player_private().insert(PlayerPrivate {
        identity: sender,
        last_active: ctx.timestamp,
        has_interacted: false,
        last_seen_log_id: 0,
        email_unsubscribed: false,
        last_seen_chat_id: 0,
        last_seen_clan_chat_id: 0,
        energy: 0,
        credits: 0,
        locale: None,
        // Zero reads as a full pool; see `PlayerPrivate.cpu_tick_ms`.
        cpu: 0,
        cpu_tick_ms: 0,
    });
    establish_home(ctx, &home_pos, sender, galaxy_id);
    recount_planets(ctx, sender);

    // Record this device's fingerprint so future guest creations are capped.
    if let Some(ref fp) = fp {
        record_guest_fingerprint(ctx, fp, sender);
    }

    // Attribution happens only here, in the brand-new-account branch. Every other outcome of
    // `guest_entry` has returned by now, so a resumed or respawned player can never be
    // attributed, or re-attributed, to a referrer.
    record_referral(ctx, sender, &referral_code);

    Ok(())
}

/// Voluntarily restart: eliminate the player so they can respawn fresh.
#[reducer]
pub fn restart_player(ctx: &ReducerContext) {
    let sender = acting_identity(ctx);
    // Returns `()`, so a bare `return` is the whole refusal. The meter row itself is
    // untouched by a restart on purpose (see `PlayerActionMeter`).
    if !allow_action(ctx, sender) { return; }
    let Some(player) = ctx.db.player().identity().find(sender) else {
        return;
    };
    if player.eliminated {
        return;
    }
    release_player_assets(ctx, sender);
    // Re-read before writing: `release_player_assets` recounts planets and suns, so the row
    // captured above is already stale. Spreading it would restore the pre-restart
    // planet_count/sun_count and undo the recount. `process_guest_decay` re-reads here for
    // exactly this reason.
    let Some(player) = ctx.db.player().identity().find(sender) else {
        return;
    };
    ctx.db.player().identity().update(Player {
        eliminated: true,
        ..player
    });
}

#[reducer(client_disconnected)]
pub fn client_disconnected(_ctx: &ReducerContext) {}

/// Schedule the next guest decay check.
/// Periodic reducer: decay inactive guest players into unmanned planets.
/// - Never interacted: decay after 1 hour
/// - Previously active: decay after 7 days of inactivity
#[reducer]
pub fn process_guest_decay(ctx: &ReducerContext, _job: GuestDecaySchedule) {
    if !is_scheduler(ctx, "process_guest_decay") { return; }
    let now_ms = ctx.timestamp
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis() as u64;

    // Find inactive guest players (not verified, not paying, not eliminated).
    // "Paying" = owns any cosmetic unlock — protect them too.
    //
    // Deliberately NOT a credit-balance check. Meteorites pay guests
    // (`process_meteorite_expiry`), so a balance no longer implies a purchase, and
    // treating it as one would make any guest who ever won a meteorite unreapable —
    // the world would fill with abandoned one-credit accounts. An unlock still implies
    // a verified purchase, so that term stands.
    let inactive_guests: Vec<Identity> = ctx.db.player().iter()
        .filter(|p| {
            if p.verified || p.eliminated {
                return false;
            }
            // Private fields (last_active / has_interacted) live on the companion
            // table; read them without mutating (this is a scan, it must not create
            // rows).
            let Some(pp) = effective_private(ctx, p.identity) else { return false; };
            if ctx.db.player_unlock().player_id().filter(&p.identity).next().is_some() {
                return false;
            }
            let last_ms = pp.last_active
                .to_duration_since_unix_epoch()
                .unwrap_or_default()
                .as_millis() as u64;
            let elapsed = now_ms.saturating_sub(last_ms);
            if pp.has_interacted {
                elapsed >= GUEST_DECAY_INACTIVE_MS
            } else {
                elapsed >= GUEST_DECAY_NEVER_ACTIVE_MS
            }
        })
        .map(|p| p.identity)
        .collect();

    for guest_id in inactive_guests {
        // `release_player_assets` recounts both planets and suns itself.
        release_player_assets(ctx, guest_id);
        // Mark as eliminated
        if let Some(player) = ctx.db.player().identity().find(guest_id) {
            ctx.db.player().identity().update(Player {
                eliminated: true,
                ..player
            });
        }
    }
}

/// Shared logic for upgrading a planet. Used by both manual `upgrade_planet`
/// and the automated upgrade in `try_run_planet_automation`.
/// Assumes caller has already validated ownership and computed current_probes/new_tick.
/// Returns Err if the upgrade is impossible (a meteorite, max level, or insufficient probes).
// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn do_upgrade_planet(
    ctx: &ReducerContext,
    planet: Planet,
    current_probes: u32,
    new_tick: Timestamp,
) -> Result<(), String> {
    // A meteorite produces nothing and takes its body with it inside the hour, so a level
    // bought on one buys nothing at all: the probes are spent, the production they would
    // pay for stays at zero, and the planet is gone before the garrison could be spent
    // elsewhere. Reinforcing one is still fine — that is how it is held to the payout.
    if ctx.db.meteorite().planet_id().find(planet.planet_id).is_some() {
        return Err("A meteorite cannot be upgraded".to_string());
    }
    if planet.level >= MAX_LEVEL {
        return Err("Planet is already at max level".to_string());
    }
    let cost = upgrade_cost(planet.level);
    if current_probes < cost {
        return Err(format!("Not enough probes. Need {} but have {}", cost, current_probes));
    }
    put_planet(ctx, Planet {
        probe_count: current_probes - cost,
        level: planet.level + 1,
        last_update_tick: new_tick,
        ..planet
    });
    Ok(())
}

/// Shared logic for launching a swarm from a planet. Used by both manual `launch_swarm`
/// and the automated attack in `try_run_planet_automation`.
/// Assumes caller has already validated ownership and computed current_probes/new_tick.
/// Returns Err if the launch is impossible (e.g. an empty swarm).
// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn do_launch_swarm(
    ctx: &ReducerContext,
    owner_id: Identity,
    source: Planet,
    target_planet_id: u64,
    target_sun_id: u64,
    target_x: i32,
    target_y: i32,
    probe_count: u32,
    current_probes: u32,
    new_tick: Timestamp,
) -> Result<(), String> {
    let source_x = source.position_x;
    let source_y = source.position_y;
    let dist_gu = distance_grid_units(source_x, source_y, target_x, target_y);
    if probe_count < 1 {
        return Err("Cannot launch an empty swarm".to_string());
    }

    // Leaving the source's galaxy destroys the target galaxy's toll at the border. The
    // planet is still debited the full `probe_count`; only `launched` ever reaches the
    // target.
    let target_galaxy_id = if target_sun_id != 0 {
        ctx.db.sun().sun_id().find(target_sun_id).map(|s| s.galaxy_id)
    } else {
        ctx.db.planet().planet_id().find(target_planet_id).map(|p| p.galaxy_id)
    };
    let toll = target_galaxy_id.map_or(0, |g| border_toll(ctx, source.galaxy_id, g));
    // Trim to what arrives whole, before the debit is worked out. Here rather than in the
    // callers so an automated firing is trimmed exactly like a manual one — the relay used
    // to drain its garrison in full and lose the part above the last whole conversion on
    // every firing, unattended. The cost comes from `superprobe_conversion_cost`, the
    // function the arrival converts with, so the payload is priced against the conversion
    // it will actually meet. Inside a galaxy at the same tier nothing moves: one probe
    // arrives as one probe.
    //
    // `None` is a payload nothing survives, which the floor below refuses by name.
    let unit_cost = if target_sun_id != 0 {
        superprobe_conversion_cost(ctx, source_x, source_y, owner_id)
    } else {
        1
    };
    let probe_count = loss_free_payload(probe_count, unit_cost, toll).unwrap_or(probe_count);
    let remaining = current_probes - probe_count;

    // The single chokepoint for every planet launch, manual or automated: a payload the
    // border destroys in full must not leave, or the source pays for a swarm nobody ever
    // sees. The tier-up reducers gate higher (`min_payload_for(SUPERPROBE_COST, ..)`);
    // this is the same-tier floor of `min_payload_for(1, toll)`.
    let Some(floor) = min_payload_for(1, toll) else {
        return Err(UNREACHABLE_GALAXY_ERR.to_string());
    };
    let launched = apply_cross_galaxy_loss(probe_count, toll);
    if launched < 1 {
        return Err(format!(
            "Crossing into that galaxy destroys {}% of a swarm. Send at least {} probes.",
            toll, floor,
        ));
    }
    // Preserve partial production/decay progress: `new_tick` has only advanced by
    // whole consumed ticks, so the sub-interval remainder carries over. Launching
    // probes must not reset the production timer.
    let tick_for_update = new_tick;

    // Travel time scales with the source's distance from ITS galaxy center (rim
    // = fast, core = slow); apply the velocity upgrade on top if the source planet
    // is near a friendly sun.
    let (gcx, gcy) = galaxy_center(ctx, source.galaxy_id);
    let base_travel_ms = compute_travel_time_ms(dist_gu, source_x, source_y, gcx, gcy);
    let travel_ms = if let Some(owner) = planet_near_friendly_sun(ctx, &source) {
        let vel_level = get_player_upgrade_level(ctx, owner, 0); // 0 = Velocity
        let multiplier = 1.0 + balance::TECH_VELOCITY_PER_LEVEL * vel_level as f64;
        (base_travel_ms as f64 / multiplier) as u64
    } else {
        base_travel_ms
    };
    let arrival_time = ctx.timestamp + std::time::Duration::from_millis(travel_ms);
    put_planet(ctx, Planet {
        probe_count: remaining,
        last_update_tick: tick_for_update,
        ..source
    });
    let swarm = ctx.db.swarm().insert(Swarm {
        swarm_id: 0,
        owner_id,
        source_x,
        source_y,
        target_x,
        target_y,
        target_planet_id,
        target_sun_id,
        probe_count: launched,
        launch_time: ctx.timestamp,
        arrival_time,
    });
    ctx.db.swarm_arrival_schedule().insert(SwarmArrivalSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(arrival_time),
        swarm_id: swarm.swarm_id,
    });

    if target_sun_id != 0 {
        // Sun attack: log "incoming" for the sun's defender if hostile. Probes
        // convert to super-probes on arrival (handled in process_swarm_arrival).
        if let Some(target_sun) = ctx.db.sun().sun_id().find(target_sun_id) {
            if let Some(defender_id) = target_sun.owner_id {
                if defender_id != owner_id && !are_allied(ctx, owner_id, defender_id) {
                    let attacker_name = username_for_identity(ctx, owner_id);
                    insert_log(
                        ctx, defender_id, LOG_TYPE_SUN_INCOMING,
                        target_sun_id, target_x, target_y,
                        log_detail("log.sunIncoming", &[&attacker_name, &launched.to_string()]),
                    );
                }
            }
        }
    } else if let Some(target_planet) = ctx.db.planet().planet_id().find(target_planet_id) {
        // Log "incoming" for the defender if this is a hostile launch
        if let Some(defender_id) = target_planet.owner_id {
            if defender_id != owner_id && !are_allied(ctx, owner_id, defender_id) {
                let attacker_name = username_for_identity(ctx, owner_id);
                insert_log(
                    ctx, defender_id, LOG_TYPE_INCOMING,
                    target_planet_id, target_x, target_y,
                    log_detail("log.incoming", &[&attacker_name, &launched.to_string()]),
                );
            }
        }
    }

    Ok(())
}

#[reducer]
pub fn launch_swarm(
    ctx: &ReducerContext,
    source_planet_id: u64,
    target_planet_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    launch_swarm_as(ctx, sender, source_planet_id, target_planet_id, probe_count)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn launch_swarm_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_planet_id: u64,
    target_planet_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let _launcher = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    if source_planet_id == target_planet_id {
        return Err("Cannot target the same planet".to_string());
    }
    let source = ctx.db.planet().planet_id().find(source_planet_id)
        .ok_or("Source planet not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source planet".to_string());
    }
    let (src_interval, src_rate) = effective_interval_and_rate(ctx, &source);
    let (current_probes, new_tick) = apply_production_with_interval(&source, ctx.timestamp, src_interval, src_rate);
    if probe_count == 0 || probe_count > current_probes {
        return Err("Not enough probes".to_string());
    }
    let target = ctx.db.planet().planet_id().find(target_planet_id)
        .ok_or("Target planet not found")?;
    do_launch_swarm(ctx, sender, source, target_planet_id, 0, target.position_x, target.position_y, probe_count, current_probes, new_tick)?;
    // Probes left this planet — reschedule automation to the correct later time
    reschedule_planet_automation(ctx, source_planet_id);
    touch_active(ctx, sender);
    Ok(())
}

/// Launch an ordinary probe swarm from a planet at a sun. The probes travel as
/// probes; on arrival they convert at SUPERPROBE_COST:1 into super-probes and
/// fight the sun's garrison (see `process_swarm_arrival`).
#[reducer]
pub fn launch_swarm_at_sun(
    ctx: &ReducerContext,
    source_planet_id: u64,
    target_sun_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    launch_swarm_at_sun_as(ctx, sender, source_planet_id, target_sun_id, probe_count)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn launch_swarm_at_sun_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_planet_id: u64,
    target_sun_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let _launcher = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let source = ctx.db.planet().planet_id().find(source_planet_id)
        .ok_or("Source planet not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source planet".to_string());
    }
    let target = ctx.db.sun().sun_id().find(target_sun_id)
        .ok_or("Target sun not found")?;
    // A sun attack must field at least one super-probe; anything less converts to zero on
    // arrival and is lost outright. Across a galaxy border the toll is taken FIRST, so the
    // floor rises with it — `min_payload_for` folds both in.
    //
    // Priced at the source's own conversion cost, so a player who has bought Conversion
    // can actually launch the smaller swarm the tech says they can afford. Arrival prices
    // it the same way (`process_swarm_sun_arrival`).
    let near = pos_near_friendly_sun(ctx, source.position_x, source.position_y, sender);
    let conversion = get_player_upgrade_level(ctx, sender, 4); // 4 = Conversion
    let toll = border_toll(ctx, source.galaxy_id, target.galaxy_id);
    let Some(floor) = payload_floor(LaunchKind::PlanetSun, near, conversion, toll) else {
        return Err(UNREACHABLE_GALAXY_ERR.to_string());
    };
    if probe_count < floor {
        return Err(format!("Need at least {} probes to attack that sun", floor));
    }
    let (src_interval, src_rate) = effective_interval_and_rate(ctx, &source);
    let (current_probes, new_tick) = apply_production_with_interval(&source, ctx.timestamp, src_interval, src_rate);
    if probe_count > current_probes {
        return Err("Not enough probes".to_string());
    }
    // The trim to whole super-probes is `do_launch_swarm`'s, so it applies to the relay's
    // firings as well as to this one.
    do_launch_swarm(ctx, sender, source, 0, target_sun_id, target.position_x, target.position_y, probe_count, current_probes, new_tick)?;
    reschedule_planet_automation(ctx, source_planet_id);
    touch_active(ctx, sender);
    Ok(())
}

/// Resolve a super-probe force of `arriving` arriving at `sun` from `attacker`:
/// run combat via the shared `resolve_combat`, emit the support/attack/conquer/lose
/// logs, write the sun back, and keep every ownership-derived side effect in sync —
/// sun counts, the owner's energy tick, the Construction production boost of nearby
/// planets, and this sun's relay automation.
///
/// Shared by BOTH arrival paths — a planet probe-swarm (converted SUPERPROBE_COST:1)
/// and a sun super-probe swarm — so a sun capture behaves identically no matter which
/// kind of swarm caused it. (Previously only the sun-swarm path refreshed nearby
/// planets' production boost; unifying here fixes that inconsistency.)
fn apply_sun_combat(ctx: &ReducerContext, sun: Sun, attacker: Identity, arriving: u32) {
    let old_owner = sun.owner_id;
    let sun_id = sun.sun_id;
    let pos_x = sun.position_x;
    let pos_y = sun.position_y;

    let allied = old_owner.map_or(false, |def_id| are_allied(ctx, attacker, def_id));
    let (new_count, new_owner) = resolve_combat(sun.probe_count, old_owner, arriving, attacker, allied);

    // ── Pre-flip logs (support / attack against the current defender) ──
    if allied && Some(attacker) != old_owner {
        if let Some(defender_id) = old_owner {
            let supporter_name = username_for_identity(ctx, attacker);
            insert_log(
                ctx, defender_id, LOG_TYPE_SUN_SUPPORTED, sun_id, pos_x, pos_y,
                log_detail("log.sentSuperProbes", &[&supporter_name, &arriving.to_string()]),
            );
        }
    } else if let Some(defender_id) = old_owner {
        if attacker != defender_id {
            let attacker_name = username_for_identity(ctx, attacker);
            insert_log(
                ctx, defender_id, LOG_TYPE_SUN_ATTACKED, sun_id, pos_x, pos_y,
                log_detail("log.sentSuperProbes", &[&attacker_name, &arriving.to_string()]),
            );
        }
    }

    put_sun(ctx, Sun {
        probe_count: new_count,
        owner_id: new_owner,
        last_update_tick: ctx.timestamp,
        ..sun
    });

    // ── Ownership flip: logs, counts, energy tick, nearby-planet boosts ──
    if new_owner != old_owner {
        if let Some(new_id) = new_owner {
            let detail = if old_owner.is_some() {
                log_detail(
                    "log.sunConqueredFrom",
                    &[&username_for_identity(ctx, attacker)],
                )
            } else {
                log_detail("log.capturedNeutralSun", &[])
            };
            insert_log(ctx, new_id, LOG_TYPE_SUN_CONQUERED, sun_id, pos_x, pos_y, detail);
        }
        if let Some(prev_id) = old_owner {
            let detail = log_detail("log.sunLostTo", &[&username_for_identity(ctx, attacker)]);
            insert_log(ctx, prev_id, LOG_TYPE_SUN_LOST, sun_id, pos_x, pos_y, detail);
        }
        if let Some(old) = old_owner {
            recount_suns(ctx, old);
        }
        if let Some(new_id) = new_owner {
            recount_suns(ctx, new_id);
        }
        // Nothing to schedule for the energy payout: `process_sun_production` reads
        // ownership off the sun rows on its own tick, so a change of hands is picked up
        // by the next one.
        //
        // Ownership decides which nearby planets see a *friendly* sun (and thus get the
        // Construction production boost), so refresh their automation timing.
        if let Some(updated) = ctx.db.sun().sun_id().find(sun_id) {
            reschedule_planets_near_sun(ctx, &updated);
        }
    }

    // Garrison changed — a relay automation on this sun may now fire.
    reschedule_sun_automation(ctx, sun_id);
}

/// Resolve a planet probe-swarm arriving at a sun. The arriving probes convert at
/// SUPERPROBE_COST:1 into super-probes (remainder lost), which then fight the sun's
/// garrison via the shared `apply_sun_combat`. Sun ownership can flip on a win.
fn process_swarm_sun_arrival(ctx: &ReducerContext, swarm: Swarm) {
    let owner_id = swarm.owner_id;
    let Some(target) = ctx.db.sun().sun_id().find(swarm.target_sun_id) else {
        ctx.db.swarm().swarm_id().delete(swarm.swarm_id);
        return;
    };
    ctx.db.swarm().swarm_id().delete(swarm.swarm_id);

    // Convert ordinary probes into super-probes; any sub-cost remainder is lost
    // (the sink that drains hoards). A swarm too small to make one super-probe
    // simply fizzles.
    let conversion_cost = superprobe_conversion_cost(ctx, swarm.source_x, swarm.source_y, owner_id);
    let arriving = swarm.probe_count / conversion_cost;
    if arriving == 0 {
        return;
    }

    apply_sun_combat(ctx, target, owner_id, arriving);
}

#[reducer]
pub fn process_swarm_arrival(ctx: &ReducerContext, job: SwarmArrivalSchedule) {
    if !is_scheduler(ctx, "process_swarm_arrival") { return; }
    let Some(swarm) = ctx.db.swarm().swarm_id().find(job.swarm_id) else {
        return;
    };
    if swarm.target_sun_id != 0 {
        process_swarm_sun_arrival(ctx, swarm);
        return;
    }
    let Some(target) = ctx.db.planet().planet_id().find(swarm.target_planet_id) else {
        ctx.db.swarm().swarm_id().delete(swarm.swarm_id);
        return;
    };
    let arriving_probes = swarm.probe_count;
    if arriving_probes == 0 {
        ctx.db.swarm().swarm_id().delete(swarm.swarm_id);
        return;
    }
    let (interval, rate) = effective_interval_and_rate(ctx, &target);
    let (current_probes, new_tick) = apply_production_with_interval(&target, ctx.timestamp, interval, rate);
    let allied = target.owner_id.map_or(false, |def_id| are_allied(ctx, swarm.owner_id, def_id));
    // Defense/Toughness apply only when the defended planet sits in the area of a
    // sun friendly to its owner.
    let (defense_level, toughness_level) = match planet_near_friendly_sun(ctx, &target) {
        Some(def_owner) => (
            get_player_upgrade_level(ctx, def_owner, 2), // 2 = Defense
            get_player_upgrade_level(ctx, def_owner, 3), // 3 = Toughness
        ),
        None => (0, 0),
    };
    let (new_count, new_owner) = resolve_planet_combat(
        current_probes, target.owner_id, arriving_probes, swarm.owner_id, allied,
        defense_level, toughness_level,
    );
    // Preserve partial production/decay progress through combat: `new_tick` only
    // advanced by whole consumed ticks, so the sub-interval remainder carries over
    // even when ownership changes. Probes arriving must not reset the timer.
    let ownership_changed = new_owner != target.owner_id;
    let final_tick = new_tick;
    let prev_owner = target.owner_id;
    put_planet(ctx, Planet {
        probe_count: new_count,
        owner_id: new_owner,
        last_update_tick: final_tick,
        ..target
    });
    ctx.db.swarm().swarm_id().delete(swarm.swarm_id);

    // ── Game Logs ──
    let is_enemy_attack = Some(swarm.owner_id) != prev_owner && prev_owner.is_some() && !allied;
    if is_enemy_attack {
        // "attacked" log for the defender
        if let Some(defender_id) = prev_owner {
            let attacker_name = username_for_identity(ctx, swarm.owner_id);
            insert_log(
                ctx, defender_id, LOG_TYPE_ATTACKED,
                swarm.target_planet_id, target.position_x, target.position_y,
                log_detail("log.sentProbes", &[&attacker_name, &arriving_probes.to_string()]),
            );
        }
    }
    if allied && Some(swarm.owner_id) != prev_owner {
        if let Some(defender_id) = prev_owner {
            let supporter_name = username_for_identity(ctx, swarm.owner_id);
            insert_log(
                ctx, defender_id, LOG_TYPE_SUPPORTED,
                swarm.target_planet_id, target.position_x, target.position_y,
                log_detail("log.sentProbes", &[&supporter_name, &arriving_probes.to_string()]),
            );
        }
    }
    if ownership_changed {
        // "conquered" log for the new owner
        if let Some(new_id) = new_owner {
            let detail = if let Some(prev_id) = prev_owner {
                log_detail("log.takenFrom", &[&username_for_identity(ctx, prev_id)])
            } else {
                log_detail("log.capturedNeutralPlanet", &[])
            };
            insert_log(
                ctx, new_id, LOG_TYPE_CONQUERED,
                swarm.target_planet_id, target.position_x, target.position_y,
                detail,
            );
        }
        // "lost" log for the previous owner
        if let Some(prev_id) = prev_owner {
            let attacker_name = username_for_identity(ctx, swarm.owner_id);
            insert_log(
                ctx, prev_id, LOG_TYPE_LOST,
                swarm.target_planet_id, target.position_x, target.position_y,
                log_detail("log.lostTo", &[&attacker_name]),
            );
        }
    }

    // Update planet_count for ownership changes (recount from DB for consistency)
    if ownership_changed {
        if let Some(prev) = prev_owner {
            recount_planets(ctx, prev);
        }
        if let Some(new_id) = new_owner {
            recount_planets(ctx, new_id);
        }
        // Sun ownership no longer depends on nearby planet control, so capturing a
        // planet near a sun does not change who holds the sun.
    }

    // Probes arrived — re-evaluate automation for this planet.
    // Even if ownership didn't change, probe counts changed (defender lost probes
    // or got reinforced), so the schedule needs recomputing.
    if new_owner.is_some() {
        reschedule_planet_automation(ctx, swarm.target_planet_id);
    }
}

// Losing your last planet no longer eliminates you. In an infinite, multi-galaxy
// world there is no scarcity reason to evict a player for being conquered — they
// keep their identity (and any suns/swarms/black hole) and can rebuild or choose to
// respawn. Elimination is now only ever deliberate: manual `restart_player`,
// guest-inactivity `process_guest_decay`, home-galaxy `collapse_galaxy`, and admin
// `reset_world`.

// ── Galaxy collapse (the win) ─────────────────────────────────────────────────

/// Record a galaxy collapse as prestige: +1 `collapse_count`, which permanently raises
/// this player's per-sun energy income to `1 + collapse_count` per production tick (see
/// `sun_energy_per_tick`). This is the whole *income* half of the reward — no energy is
/// granted, so nothing lands in `total_energy` or `player_private.energy` here. The other
/// half is COLLAPSE_REWARD_CREDITS, paid alongside this in `collapse_galaxy`.
///
/// Deliberately NOT clan-wide, unlike the flat energy prize it replaces. Allied suns
/// count toward the collapse requirement (`count_galaxy_sun_control`), so a clan can
/// jointly conquer a galaxy — but a *permanent income multiplier* shared across up to
/// `MAX_CLAN_MEMBERS` would let a clan farm prestige an order of magnitude faster than a
/// solo player, and no other knob can compensate for that. Clans spread prestige by
/// rotating which member holds the black hole across successive collapses.
fn grant_collapse_prestige(ctx: &ReducerContext, player_id: Identity) {
    if let Some(p) = ctx.db.player().identity().find(player_id) {
        ctx.db.player().identity().update(Player {
            collapse_count: p.collapse_count.saturating_add(1),
            ..p
        });
    }
}

/// Remove an entire galaxy and everything in it (planets, suns, their automations and
/// schedules, the black hole, the galaxy row, pending generation bands), plus any
/// automation elsewhere in the world that targeted one of those bodies. Owners simply
/// lose whatever they held *in this galaxy* and keep everything elsewhere — nobody is
/// eliminated, because a player may be colonizing several galaxies (there is no "home
/// galaxy"). In-flight swarms targeting/leaving the galaxy self-clean on arrival (their
/// target body is gone), so they need no special sweep.
fn collapse_galaxy(ctx: &ReducerContext, galaxy_id: u64, collapser: Identity) {
    // Reward the collapser: a prestige level and a flat credit prize. Must happen before
    // the deletions below: both read rows that survive the collapse, but keeping them
    // first also means any future reward that inspects the doomed galaxy sees it intact.
    // `collapser` comes from `acting_identity`, so it is already an account identity and
    // needs no `primary_identity` resolution. Deliberately not gated on a verified email,
    // matching `process_meteorite_expiry`: a guest can win, and gating the prize would
    // drop it silently. They can hold the credits, and every spend reducer still checks.
    grant_collapse_prestige(ctx, collapser);
    add_credits(ctx, collapser, COLLAPSE_REWARD_CREDITS);

    let mut affected: HashSet<Identity> = HashSet::new();

    // Delete this galaxy's planets + their automations/schedules.
    let planet_ids: Vec<u64> = ctx.db.planet().galaxy_id().filter(galaxy_id).map(|p| p.planet_id).collect();
    for &pid in &planet_ids {
        if let Some(p) = ctx.db.planet().planet_id().find(pid) {
            if let Some(o) = p.owner_id { affected.insert(o); }
        }
        ctx.db.attack_automation().source_planet_id().delete(pid);
        ctx.db.upgrade_automation().planet_id().delete(pid);
        let scheds: Vec<u64> = ctx.db.planet_automation_schedule().planet_id().filter(pid).map(|s| s.scheduled_id).collect();
        for sid in scheds { ctx.db.planet_automation_schedule().scheduled_id().delete(sid); }
        ctx.db.planet().planet_id().delete(pid);
    }

    // Drop this galaxy's meteorites with the planets that were their bodies. Their
    // expiry jobs go too: `process_meteorite_expiry` tolerates a missing row, but a
    // pending job for a body that no longer exists is dead weight on the scheduler.
    // Nobody is paid — a galaxy collapsing mid-hour voids the prize.
    let meteorite_ids: Vec<u64> = ctx.db.meteorite().galaxy_id().filter(galaxy_id).map(|m| m.planet_id).collect();
    for pid in meteorite_ids {
        let jobs: Vec<u64> = ctx.db.meteorite_expiry_schedule().planet_id().filter(pid).map(|j| j.scheduled_id).collect();
        for id in jobs { ctx.db.meteorite_expiry_schedule().scheduled_id().delete(id); }
        ctx.db.meteorite().planet_id().delete(pid);
    }

    // Delete this galaxy's suns + their automations and pending relay ticks. The energy
    // payout needs nothing dropped here: it is one world loop that reads live sun rows.
    let sun_ids: Vec<u64> = ctx.db.sun().galaxy_id().filter(galaxy_id).map(|s| s.sun_id).collect();
    for &sid in &sun_ids {
        if let Some(s) = ctx.db.sun().sun_id().find(sid) {
            if let Some(o) = s.owner_id { affected.insert(o); }
        }
        ctx.db.sun_attack_automation().source_sun_id().delete(sid);
        let asch: Vec<u64> = ctx.db.sun_automation_schedule().sun_id().filter(sid).map(|s| s.scheduled_id).collect();
        for id in asch { ctx.db.sun_automation_schedule().scheduled_id().delete(id); }
        ctx.db.sun().sun_id().delete(sid);
    }

    // Delete the black hole, pending generation bands, and the galaxy row.
    if let Some(bh) = ctx.db.black_hole().galaxy_id().find(galaxy_id) {
        if let Some(o) = bh.owner_id { affected.insert(o); }
    }
    ctx.db.black_hole().galaxy_id().delete(galaxy_id);
    let gen_ids: Vec<u64> = ctx.db.galaxy_gen_schedule().iter().filter(|s| s.galaxy_id == galaxy_id).map(|s| s.scheduled_id).collect();
    for id in gen_ids { ctx.db.galaxy_gen_schedule().scheduled_id().delete(id); }
    ctx.db.galaxy().galaxy_id().delete(galaxy_id);

    // Sweep automations *elsewhere in the world* that pointed into this galaxy — their
    // target row is gone, so they can never fire again. Both reschedulers also detect a
    // vanished target on their own, but only the next time they run: a planet gets there
    // on its production timer, whereas a sun has no timer at all (it is only poked by
    // combat), so a below-threshold relay aimed at this galaxy's black hole would
    // otherwise sit there forever showing a live arrow to nothing.
    //
    // The four target shapes, matching the two automation tables:
    //   planet → planet  `attack_automation.target_planet_id`
    //   planet → sun      `attack_automation.target_sun_id` (non-zero)
    //   sun    → sun      `sun_attack_automation.target_sun_id`
    //   sun    → black hole `sun_attack_automation.target_sun_id` holds the *galaxy id*
    //                        when `target_black_hole` is set
    // Black holes are never a source, so there is no third table to sweep.
    let dead_planets: HashSet<u64> = planet_ids.into_iter().collect();
    let dead_suns: HashSet<u64> = sun_ids.into_iter().collect();
    let stale_planet_autos: Vec<u64> = ctx.db.attack_automation().iter()
        .filter(|a| if a.target_sun_id != 0 {
            dead_suns.contains(&a.target_sun_id)
        } else {
            dead_planets.contains(&a.target_planet_id)
        })
        .map(|a| a.source_planet_id)
        .collect();
    for pid in stale_planet_autos {
        ctx.db.attack_automation().source_planet_id().delete(pid);
        // The source planet keeps producing, and its pending schedule was sized for the
        // automation we just removed — re-evaluate so the timer matches reality.
        reschedule_planet_automation(ctx, pid);
    }
    let stale_sun_autos: Vec<u64> = ctx.db.sun_attack_automation().iter()
        .filter(|a| if a.target_black_hole {
            a.target_sun_id == galaxy_id
        } else {
            dead_suns.contains(&a.target_sun_id)
        })
        .map(|a| a.source_sun_id)
        .collect();
    for sid in stale_sun_autos {
        ctx.db.sun_attack_automation().source_sun_id().delete(sid);
    }

    // Recount everyone who lost holdings here so their planet/sun totals reflect the
    // removed bodies. Nobody is eliminated: a player left with nothing simply has zero
    // planets (they can rebuild, or restart when they choose). Their `home_x`/`home_y`
    // may now point at empty space, which is harmless — it is only a spawn/focus hint.
    for pid in affected {
        recount_planets(ctx, pid);
        recount_suns(ctx, pid);
    }

    // Never leave the world without a galaxy: if that was the last one, provision a fresh
    // one right here. `process_galaxy_maintenance` would eventually do it, but only on its
    // next tick — until then there would be nothing to spawn into or look at.
    if ctx.db.galaxy().iter().next().is_none() {
        create_galaxy(ctx);
    }
}

/// Collapse the black hole at the center of `galaxy_id`. Requires the caller to own the
/// black hole, to hold at least BLACK_HOLE_COLLAPSE_THRESHOLD megaprobes there, and for
/// the caller or their clan allies to control COLLAPSE_SUN_CONTROL_PCT of the galaxy's
/// suns. On success the collapser gains a prestige level and the whole galaxy is removed
/// (`collapse_galaxy`).
///
/// The sun requirement is what makes this a *self*-collapse: you have to have conquered
/// the galaxy before you can destroy it, so the collapse always costs the collapser the
/// empire they built there. All the branching lives in the pure `collapse_eligibility`
/// so it stays unit-testable; this reducer only gathers the facts.
#[reducer]
pub fn collapse_black_hole(ctx: &ReducerContext, galaxy_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let bh = ctx.db.black_hole().galaxy_id().find(galaxy_id)
        .ok_or("Black hole not found")?;
    let (friendly_suns, total_suns) = count_galaxy_sun_control(ctx, galaxy_id, sender);
    collapse_eligibility(bh.owner_id == Some(sender), bh.probe_count, friendly_suns, total_suns)?;
    collapse_galaxy(ctx, galaxy_id, sender);
    Ok(())
}

/// Admin-only full world reset. Wipes every galaxy and all in-world state (bodies,
/// swarms, automations, their schedules, and the game log), resets every player to a
/// fresh un-homed state, then regenerates a single starting galaxy — mirroring `init`.
///
/// Accounts and social/economy state survive a reset: usernames, energy, tech
/// (`player_upgrade`), prestige (`collapse_count`), credits/verified flags, clans,
/// alliances, and chat history are all preserved. This is the manual counterpart to the
/// old per-world reset; the per-galaxy collapse (`collapse_black_hole`) remains the
/// in-game "win".
///
/// Authorized via the registered `service` identity, like the other privileged reducers.
#[reducer]
pub fn reset_world(ctx: &ReducerContext) -> Result<(), String> {
    require_service(ctx)?;

    // ── Wipe all in-world state ──────────────────────────────────────────────
    // Planets and their automations / schedules.
    let ids: Vec<u64> = ctx.db.planet_automation_schedule().iter().map(|s| s.scheduled_id).collect();
    for id in ids { ctx.db.planet_automation_schedule().scheduled_id().delete(id); }
    let ids: Vec<u64> = ctx.db.attack_automation().iter().map(|a| a.source_planet_id).collect();
    for id in ids { ctx.db.attack_automation().source_planet_id().delete(id); }
    let ids: Vec<u64> = ctx.db.upgrade_automation().iter().map(|a| a.planet_id).collect();
    for id in ids { ctx.db.upgrade_automation().planet_id().delete(id); }
    let ids: Vec<u64> = ctx.db.planet().iter().map(|p| p.planet_id).collect();
    for id in ids { ctx.db.planet().planet_id().delete(id); }

    // Meteorites and their pending payouts. The spawn loop itself is a world fixture, left
    // to `ensure_world_loops` at the bottom; it cannot end up double-armed because that
    // brings the table to exactly one row.
    let ids: Vec<u64> = ctx.db.meteorite_expiry_schedule().iter().map(|s| s.scheduled_id).collect();
    for id in ids { ctx.db.meteorite_expiry_schedule().scheduled_id().delete(id); }
    let ids: Vec<u64> = ctx.db.meteorite().iter().map(|m| m.planet_id).collect();
    for id in ids { ctx.db.meteorite().planet_id().delete(id); }

    // Planet swarms in transit and their arrivals.
    let ids: Vec<u64> = ctx.db.swarm_arrival_schedule().iter().map(|s| s.scheduled_id).collect();
    for id in ids { ctx.db.swarm_arrival_schedule().scheduled_id().delete(id); }
    let ids: Vec<u64> = ctx.db.swarm().iter().map(|s| s.swarm_id).collect();
    for id in ids { ctx.db.swarm().swarm_id().delete(id); }

    // Suns and their automations / swarm schedules. The energy payout loop is a world
    // fixture, left to `ensure_world_loops` below with the other four.
    let ids: Vec<u64> = ctx.db.sun_automation_schedule().iter().map(|s| s.scheduled_id).collect();
    for id in ids { ctx.db.sun_automation_schedule().scheduled_id().delete(id); }
    let ids: Vec<u64> = ctx.db.sun_attack_automation().iter().map(|a| a.source_sun_id).collect();
    for id in ids { ctx.db.sun_attack_automation().source_sun_id().delete(id); }
    let ids: Vec<u64> = ctx.db.sun_swarm_arrival_schedule().iter().map(|s| s.scheduled_id).collect();
    for id in ids { ctx.db.sun_swarm_arrival_schedule().scheduled_id().delete(id); }
    let ids: Vec<u64> = ctx.db.sun_swarm().iter().map(|s| s.swarm_id).collect();
    for id in ids { ctx.db.sun_swarm().swarm_id().delete(id); }
    let ids: Vec<u64> = ctx.db.sun().iter().map(|s| s.sun_id).collect();
    for id in ids { ctx.db.sun().sun_id().delete(id); }

    // Galaxies, their black holes, and any pending generation bands.
    let ids: Vec<u64> = ctx.db.galaxy_gen_schedule().iter().map(|s| s.scheduled_id).collect();
    for id in ids { ctx.db.galaxy_gen_schedule().scheduled_id().delete(id); }
    let ids: Vec<u64> = ctx.db.black_hole().iter().map(|b| b.galaxy_id).collect();
    for id in ids { ctx.db.black_hole().galaxy_id().delete(id); }
    let ids: Vec<u64> = ctx.db.galaxy().iter().map(|g| g.galaxy_id).collect();
    for id in ids { ctx.db.galaxy().galaxy_id().delete(id); }

    // Game logs (chat history is preserved).
    let ids: Vec<u64> = ctx.db.game_log().iter().map(|l| l.log_id).collect();
    for id in ids { ctx.db.game_log().log_id().delete(id); }

    // ── Reset every player to a fresh, un-homed state ────────────────────────
    // Keep account identity, name, energy, tech, credits/verified and chat
    // read pointers; clear only world standing so they respawn on next interaction.
    let player_ids: Vec<Identity> = ctx.db.player().iter().map(|p| p.identity).collect();
    for pid in player_ids {
        if let Some(p) = ctx.db.player().identity().find(pid) {
            ctx.db.player().identity().update(Player {
                eliminated: true,
                planet_count: 0,
                sun_count: 0,
                home_x: 0,
                home_y: 0,
                ..p
            });
            update_private(ctx, pid, |pp| {
                pp.has_interacted = false;
                pp.last_seen_log_id = 0;
                pp.last_active = ctx.timestamp;
            });
        }
    }

    // ── Regenerate the world (mirror `init`) ─────────────────────────────────
    // Every world loop is a fixture that survives a reset; this only fills in one that is
    // somehow missing. An already-correct loop keeps its row, so its phase is untouched —
    // harmless here, since the reset leaves nothing for any of them to act on.
    ensure_world_loops(ctx);
    create_galaxy(ctx);

    log::info!("World reset by service identity");
    Ok(())
}

// ── Sun Reducers ──────────────────────────────────────────────────────────────

/// Pay every sun owner their energy for one interval: `1 + collapse_count` per owned sun,
/// so every galaxy an owner has collapsed raises their rate permanently. Suns do not
/// auto-produce a garrison (it is fed only by combat); energy is the whole payout.
///
/// One tick for the world, one write per owner. This used to be a schedule row per owned
/// sun, each on its own phase, which meant a transaction and a public `player` row write
/// per sun per minute — and every one of those writes fans the row out to every client
/// subscribed to `player`. A player holding sixty suns was sixty broadcasts a minute
/// carrying one number between them.
///
/// The payout rate is unchanged. What changes is the phase: a sun pays on the world's
/// minute rather than on the minute it was captured, so its first interval is short and
/// its last is unpaid, exactly as with a per-sun timer.
#[reducer]
pub fn process_sun_production(ctx: &ReducerContext, _job: SunProductionSchedule) {
    if !is_scheduler(ctx, "process_sun_production") { return; }

    // Tally in one pass over the suns, then pay each owner once. Sorted before paying so
    // the write order does not depend on `HashMap` iteration order.
    let mut owned: HashMap<Identity, u32> = HashMap::new();
    for sun in ctx.db.sun().iter() {
        if let Some(owner_id) = sun.owner_id {
            *owned.entry(owner_id).or_insert(0) += 1;
        }
    }
    let mut owners: Vec<(Identity, u32)> = owned.into_iter().collect();
    owners.sort_by_key(|(id, _)| *id);

    for (owner_id, suns) in owners {
        let Some(player) = ctx.db.player().identity().find(owner_id) else { continue };
        let gain = sun_energy_for_owner(suns, player.collapse_count);
        // Neither write touches the `player` row. The lifetime counter goes to
        // `player_score`, which a client holds only while its leaderboard panel is open,
        // and the spendable balance to the owner-only companion. This loop used to update
        // `player` here, which broadcast a full row to every connected client, once a
        // minute, per sun owner.
        add_total_energy(ctx, owner_id, gain);
        update_private(ctx, owner_id, |pp| pp.energy += gain);
    }
}

#[reducer]
pub fn launch_sun_swarm(
    ctx: &ReducerContext,
    source_sun_id: u64,
    target_sun_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    launch_sun_swarm_as(ctx, sender, source_sun_id, target_sun_id, probe_count)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn launch_sun_swarm_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_sun_id: u64,
    target_sun_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    if source_sun_id == target_sun_id {
        return Err("Cannot target the same sun".to_string());
    }

    let source = ctx.db.sun().sun_id().find(source_sun_id)
        .ok_or("Source sun not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source sun".to_string());
    }

    // The sun's garrison is fed only by combat (no auto-production), so the stored
    // count is authoritative — no materialization needed.
    let materialized_tick = source.last_update_tick;

    if probe_count == 0 || probe_count > source.probe_count {
        return Err("Not enough super-probes".to_string());
    }

    let target = ctx.db.sun().sun_id().find(target_sun_id)
        .ok_or("Target sun not found")?;

    // A relay stays in tier, so one super-probe is a whole unit — but the border still
    // takes the target galaxy's toll off it, and anything under the compounded floor
    // arrives as nothing. Refuse it rather than debit the source for a swarm that vanishes.
    let toll = border_toll(ctx, source.galaxy_id, target.galaxy_id);
    let Some(floor) = payload_floor(LaunchKind::SunSun, false, 0, toll) else {
        return Err(UNREACHABLE_GALAXY_ERR.to_string());
    };
    if probe_count < floor {
        return Err(format!("Need at least {} super-probes to reach that sun", floor));
    }
    // Trim to what survives the border whole. A relay converts nothing, so inside a galaxy
    // this is the payload itself; across one the toll floors and the odd super-probe above
    // the last surviving one would leave for nothing.
    let probe_count = loss_free_payload(probe_count, 1, toll).unwrap_or(probe_count);

    let dist_gu = distance_grid_units(source.position_x, source.position_y, target.position_x, target.position_y);

    let remaining = source.probe_count - probe_count;
    // Border toll: only the surviving share of the super-probes leaves the source's galaxy.
    let launched = apply_cross_galaxy_loss(probe_count, toll);
    let (gcx, gcy) = galaxy_center(ctx, source.galaxy_id);
    let base_travel_ms = compute_travel_time_ms(dist_gu, source.position_x, source.position_y, gcx, gcy);
    let travel_ms = if pos_near_friendly_sun(ctx, source.position_x, source.position_y, sender) {
        let vel_level = get_player_upgrade_level(ctx, sender, 0); // 0 = Velocity
        let multiplier = 1.0 + balance::TECH_VELOCITY_PER_LEVEL * vel_level as f64;
        (base_travel_ms as f64 / multiplier) as u64
    } else {
        base_travel_ms
    };
    let arrival_time = ctx.timestamp + std::time::Duration::from_millis(travel_ms);

    // Preserve partial production/decay progress: `materialized_tick` only advanced
    // by whole consumed ticks. Launching probes must not reset the production timer.
    put_sun(ctx, Sun {
        probe_count: remaining,
        last_update_tick: materialized_tick,
        ..source
    });

    let swarm = ctx.db.sun_swarm().insert(SunSwarm {
        swarm_id: 0,
        owner_id: sender,
        source_sun_id,
        source_x: source.position_x,
        source_y: source.position_y,
        target_x: target.position_x,
        target_y: target.position_y,
        target_sun_id,
        probe_count: launched,
        launch_time: ctx.timestamp,
        arrival_time,
        target_black_hole: false,
    });

    ctx.db.sun_swarm_arrival_schedule().insert(SunSwarmArrivalSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(arrival_time),
        swarm_id: swarm.swarm_id,
    });

    // Log "incoming" for the defender if this is a hostile launch
    if let Some(defender_id) = target.owner_id {
        if defender_id != sender && !are_allied(ctx, sender, defender_id) {
            let attacker_name = username_for_identity(ctx, sender);
            insert_log(
                ctx, defender_id, LOG_TYPE_SUN_INCOMING,
                target_sun_id, target.position_x, target.position_y,
                log_detail("log.incoming", &[&attacker_name, &launched.to_string()]),
            );
        }
    }

    // Note: the energy tick is self-perpetuating and ownership didn't change, so
    // we must NOT reschedule it here (that would reset the per-minute energy timer
    // every time probes leave).
    // Reschedule automation since probes changed
    reschedule_sun_automation(ctx, source_sun_id);
    touch_active(ctx, sender);
    Ok(())
}

/// Launch a super-probe swarm from a sun at a galaxy's black hole. On arrival the
/// super-probes convert MEGAPROBE_COST:1 into megaprobes and fight the black hole's
/// garrison (see `process_sun_swarm_black_hole_arrival`). Cross-galaxy is allowed; the
/// `target_sun_id` field carries the target galaxy id when `target_black_hole` is set.
#[reducer]
pub fn launch_sun_swarm_at_black_hole(
    ctx: &ReducerContext,
    source_sun_id: u64,
    target_galaxy_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    launch_sun_swarm_at_black_hole_as(
        ctx, sender, source_sun_id, target_galaxy_id, probe_count,
    )
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn launch_sun_swarm_at_black_hole_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_sun_id: u64,
    target_galaxy_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let source = ctx.db.sun().sun_id().find(source_sun_id)
        .ok_or("Source sun not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source sun".to_string());
    }
    let target = ctx.db.black_hole().galaxy_id().find(target_galaxy_id)
        .ok_or("Black hole not found")?;
    // Must field at least one megaprobe; less converts to zero on arrival and is lost
    // outright. The border toll applies before the conversion, so crossing raises the
    // floor in proportion to it (see `min_payload_for`).
    let toll = border_toll(ctx, source.galaxy_id, target_galaxy_id);
    let Some(floor) = payload_floor(LaunchKind::SunBlackHole, false, 0, toll) else {
        return Err(UNREACHABLE_GALAXY_ERR.to_string());
    };
    if probe_count < floor {
        return Err(format!("Need at least {} super-probes to attack that black hole", floor));
    }
    if probe_count > source.probe_count {
        return Err("Not enough super-probes".to_string());
    }
    // Trim to what converts: the swarm arrives as `probe_count / MEGAPROBE_COST` megaprobes
    // and the remainder is destroyed, so the sun keeps it. Never `None` above the floor.
    let probe_count = loss_free_payload(probe_count, MEGAPROBE_COST, toll).unwrap_or(probe_count);

    let materialized_tick = source.last_update_tick;
    let dist_gu = distance_grid_units(source.position_x, source.position_y, target.position_x, target.position_y);
    let remaining = source.probe_count - probe_count;
    // Border toll: attacking another galaxy's black hole costs that galaxy's toll off the
    // super-probes.
    let launched = apply_cross_galaxy_loss(probe_count, toll);
    let (gcx, gcy) = galaxy_center(ctx, source.galaxy_id);
    let base_travel_ms = compute_travel_time_ms(dist_gu, source.position_x, source.position_y, gcx, gcy);
    let travel_ms = if pos_near_friendly_sun(ctx, source.position_x, source.position_y, sender) {
        let vel_level = get_player_upgrade_level(ctx, sender, 0); // 0 = Velocity
        let multiplier = 1.0 + balance::TECH_VELOCITY_PER_LEVEL * vel_level as f64;
        (base_travel_ms as f64 / multiplier) as u64
    } else {
        base_travel_ms
    };
    let arrival_time = ctx.timestamp + std::time::Duration::from_millis(travel_ms);

    put_sun(ctx, Sun {
        probe_count: remaining,
        last_update_tick: materialized_tick,
        ..source
    });

    let swarm = ctx.db.sun_swarm().insert(SunSwarm {
        swarm_id: 0,
        owner_id: sender,
        source_sun_id,
        source_x: source.position_x,
        source_y: source.position_y,
        target_x: target.position_x,
        target_y: target.position_y,
        target_sun_id: target_galaxy_id, // carries the target galaxy id for black-hole swarms
        probe_count: launched,
        launch_time: ctx.timestamp,
        arrival_time,
        target_black_hole: true,
    });
    ctx.db.sun_swarm_arrival_schedule().insert(SunSwarmArrivalSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(arrival_time),
        swarm_id: swarm.swarm_id,
    });

    if let Some(defender_id) = target.owner_id {
        if defender_id != sender && !are_allied(ctx, sender, defender_id) {
            let attacker_name = username_for_identity(ctx, sender);
            // No planet/sun entity at a black hole — pass id 0; the log navigates by the
            // (planet_x, planet_y) coords, which already point at the black hole's center.
            // Its own type, not the sun one it used to borrow: they are separate lines in
            // the Logs panel's subscription list, and a player who muted sun attacks was
            // silently muting warnings about their black hole too.
            insert_log(
                ctx, defender_id, LOG_TYPE_BH_INCOMING,
                0, target.position_x, target.position_y,
                log_detail("log.bhIncoming", &[&attacker_name, &launched.to_string()]),
            );
        }
    }

    reschedule_sun_automation(ctx, source_sun_id);
    touch_active(ctx, sender);
    Ok(())
}

/// Set a sun to auto-relay its garrison at a galaxy's black hole: once it reaches
/// `threshold` super-probes it launches them all (converting to megaprobes on arrival).
/// `threshold` is player-configurable within the tiered range (100..=10_000).
/// One auto-target per sun — replaces any sun-target relay (and vice versa).
#[reducer]
pub fn set_sun_black_hole_attack_automation(
    ctx: &ReducerContext,
    source_sun_id: u64,
    target_galaxy_id: u64,
    threshold: u32,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    set_sun_black_hole_attack_automation_as(
        ctx, sender, source_sun_id, target_galaxy_id, threshold,
    )
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn set_sun_black_hole_attack_automation_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_sun_id: u64,
    target_galaxy_id: u64,
    threshold: u32,
) -> Result<(), String> {
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let source = ctx.db.sun().sun_id().find(source_sun_id)
        .ok_or("Source sun not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source sun".to_string());
    }
    let _target = ctx.db.black_hole().galaxy_id().find(target_galaxy_id)
        .ok_or("Black hole not found")?;
    // Super-probes convert 100:1 into megaprobes on arrival, so the threshold uses the
    // higher "tiered" range (>= one full conversion), raised in proportion to the border
    // toll when the relay crosses into another galaxy and pays it on every firing.
    let Some((floor, ceiling)) = relay_threshold_range(
        LaunchKind::SunBlackHole,
        border_toll(ctx, source.galaxy_id, target_galaxy_id),
    ) else {
        return Err(UNREACHABLE_GALAXY_ERR.to_string());
    };
    if !(floor..=ceiling).contains(&threshold) {
        return Err(format!("Threshold must be between {} and {}", floor, ceiling));
    }
    // Upsert (target_sun_id carries the target galaxy id; target_black_hole = true).
    if ctx.db.sun_attack_automation().source_sun_id().find(source_sun_id).is_some() {
        ctx.db.sun_attack_automation().source_sun_id().update(SunAttackAutomation {
            source_sun_id,
            owner_id: sender,
            target_sun_id: target_galaxy_id,
            target_black_hole: true,
            threshold,
        });
    } else {
        ctx.db.sun_attack_automation().insert(SunAttackAutomation {
            source_sun_id,
            owner_id: sender,
            target_sun_id: target_galaxy_id,
            target_black_hole: true,
            threshold,
        });
    }
    reschedule_sun_automation(ctx, source_sun_id);
    Ok(())
}

/// Resolve a sun's super-probe swarm arriving at a black hole. Arriving super-probes
/// convert MEGAPROBE_COST:1 into megaprobes (remainder lost), which then fight the black
/// hole's garrison via the shared `resolve_combat`. Ownership can flip on a win. No win
/// check here — winning is the explicit `collapse_black_hole`.
///
/// Emits the same four combat logs a planet and a sun fight do. A black hole is the win
/// objective and its garrison is the single most expensive thing in the game to
/// accumulate, so this was the one fight that could take everything from a player without
/// telling them. Logs go out around the write in the same order as `apply_sun_combat`:
/// support/attack against the defender who is still holding, then conquer/lose on a flip.
///
/// A black hole has no entity id of its own — the galaxy id is its key — so the logs pass
/// id 0 and navigate by the (x, y) the Logs panel pans to, matching the incoming log in
/// `launch_sun_swarm_at_black_hole`.
fn process_sun_swarm_black_hole_arrival(ctx: &ReducerContext, swarm: SunSwarm) {
    let owner_id = swarm.owner_id;
    let galaxy_id = swarm.target_sun_id; // black-hole swarms carry the galaxy id here
    let Some(target) = ctx.db.black_hole().galaxy_id().find(galaxy_id) else {
        ctx.db.sun_swarm().swarm_id().delete(swarm.swarm_id);
        return;
    };
    ctx.db.sun_swarm().swarm_id().delete(swarm.swarm_id);

    // Convert super-probes into megaprobes; any sub-MEGAPROBE_COST remainder is lost.
    let arriving = swarm.probe_count / MEGAPROBE_COST;
    if arriving == 0 {
        return;
    }

    let old_owner = target.owner_id;
    let pos_x = target.position_x;
    let pos_y = target.position_y;
    let allied = old_owner.map_or(false, |def_id| are_allied(ctx, owner_id, def_id));
    let (new_count, new_owner) = resolve_combat(
        target.probe_count, old_owner, arriving, owner_id, allied,
    );

    // ── Pre-flip logs (support / attack against the current defender) ──
    if allied && Some(owner_id) != old_owner {
        if let Some(defender_id) = old_owner {
            let supporter_name = username_for_identity(ctx, owner_id);
            insert_log(
                ctx, defender_id, LOG_TYPE_BH_SUPPORTED, 0, pos_x, pos_y,
                log_detail("log.sentMegaprobes", &[&supporter_name, &arriving.to_string()]),
            );
        }
    } else if let Some(defender_id) = old_owner {
        if owner_id != defender_id {
            let attacker_name = username_for_identity(ctx, owner_id);
            insert_log(
                ctx, defender_id, LOG_TYPE_BH_ATTACKED, 0, pos_x, pos_y,
                log_detail("log.sentMegaprobes", &[&attacker_name, &arriving.to_string()]),
            );
        }
    }

    ctx.db.black_hole().galaxy_id().update(BlackHole {
        probe_count: new_count,
        owner_id: new_owner,
        ..target
    });

    // ── Ownership flip ──
    if new_owner != old_owner {
        if let Some(new_id) = new_owner {
            let detail = if old_owner.is_some() {
                log_detail(
                    "log.takenFrom",
                    &[&username_for_identity(ctx, old_owner.unwrap())],
                )
            } else {
                log_detail("log.capturedNeutralBlackHole", &[])
            };
            insert_log(ctx, new_id, LOG_TYPE_BH_CONQUERED, 0, pos_x, pos_y, detail);
        }
        if let Some(prev_id) = old_owner {
            let attacker_name = username_for_identity(ctx, owner_id);
            insert_log(
                ctx, prev_id, LOG_TYPE_BH_LOST, 0, pos_x, pos_y,
                log_detail("log.lostTo", &[&attacker_name]),
            );
        }
    }
}

#[reducer]
pub fn process_sun_swarm_arrival(ctx: &ReducerContext, job: SunSwarmArrivalSchedule) {
    if !is_scheduler(ctx, "process_sun_swarm_arrival") { return; }
    let Some(swarm) = ctx.db.sun_swarm().swarm_id().find(job.swarm_id) else { return; };
    if swarm.target_black_hole {
        process_sun_swarm_black_hole_arrival(ctx, swarm);
        return;
    }
    let Some(target) = ctx.db.sun().sun_id().find(swarm.target_sun_id) else {
        ctx.db.sun_swarm().swarm_id().delete(swarm.swarm_id);
        return;
    };

    let arriving_probes = swarm.probe_count;
    ctx.db.sun_swarm().swarm_id().delete(swarm.swarm_id);

    if arriving_probes == 0 { return; }

    // Sun super-probes fight the garrison directly (no conversion). The shared helper
    // runs combat and every ownership-derived side effect.
    apply_sun_combat(ctx, target, swarm.owner_id, arriving_probes);
}

// ── Sun Attack Automation ─────────────────────────────────────────────────────

#[reducer]
pub fn set_sun_attack_automation(
    ctx: &ReducerContext,
    source_sun_id: u64,
    target_sun_id: u64,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    set_sun_attack_automation_as(ctx, sender, source_sun_id, target_sun_id)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn set_sun_attack_automation_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_sun_id: u64,
    target_sun_id: u64,
) -> Result<(), String> {
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let source = ctx.db.sun().sun_id().find(source_sun_id)
        .ok_or("Source sun not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source sun".to_string());
    }
    let target = ctx.db.sun().sun_id().find(target_sun_id)
        .ok_or("Target sun not found")?;
    if source_sun_id == target_sun_id {
        return Err("Cannot target the same sun".to_string());
    }
    // Upsert. The player picks no threshold for a sun→sun relay, so the column holds the
    // number it actually fires at: one super-probe within a galaxy, or the smallest payload
    // the border leaves something of across one. `sun_relay_stored_threshold` is the one
    // definition, shared with the firing path in `reschedule_sun_automation`.
    let Some(threshold) = sun_relay_stored_threshold(ctx, &source, target.galaxy_id) else {
        return Err(UNREACHABLE_GALAXY_ERR.to_string());
    };
    if ctx.db.sun_attack_automation().source_sun_id().find(source_sun_id).is_some() {
        ctx.db.sun_attack_automation().source_sun_id().update(SunAttackAutomation {
            source_sun_id,
            owner_id: sender,
            target_sun_id,
            target_black_hole: false,
            threshold,
        });
    } else {
        ctx.db.sun_attack_automation().insert(SunAttackAutomation {
            source_sun_id,
            owner_id: sender,
            target_sun_id,
            target_black_hole: false,
            threshold,
        });
    }
    reschedule_sun_automation(ctx, source_sun_id);
    Ok(())
}

#[reducer]
pub fn clear_sun_attack_automation(
    ctx: &ReducerContext,
    source_sun_id: u64,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    clear_sun_attack_automation_as(ctx, sender, source_sun_id)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn clear_sun_attack_automation_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_sun_id: u64,
) -> Result<(), String> {
    let auto = ctx.db.sun_attack_automation().source_sun_id().find(source_sun_id)
        .ok_or("No attack automation for this sun")?;
    if auto.owner_id != sender {
        return Err("Not your automation".to_string());
    }
    ctx.db.sun_attack_automation().source_sun_id().delete(source_sun_id);
    reschedule_sun_automation(ctx, source_sun_id);
    Ok(())
}

#[reducer]
pub fn process_sun_automation(ctx: &ReducerContext, _job: SunAutomationSchedule) {
    if !is_scheduler(ctx, "process_sun_automation") { return; }
    reschedule_sun_automation(ctx, _job.sun_id);
}

/// Reschedule sun automation: try to launch if at capacity, otherwise schedule for later.
fn reschedule_sun_automation(ctx: &ReducerContext, sun_id: u64) {
    // 1. Clear existing schedules
    let existing: Vec<u64> = ctx.db.sun_automation_schedule().sun_id()
        .filter(sun_id)
        .map(|s| s.scheduled_id)
        .collect();
    for id in existing {
        ctx.db.sun_automation_schedule().scheduled_id().delete(id);
    }

    // 2. Validate
    let Some(sun) = ctx.db.sun().sun_id().find(sun_id) else { return };
    let Some(owner_id) = sun.owner_id else { return };

    // 3. Clean stale automation
    if let Some(auto) = ctx.db.sun_attack_automation().source_sun_id().find(sun_id) {
        if auto.owner_id != owner_id {
            ctx.db.sun_attack_automation().source_sun_id().delete(sun_id);
            return;
        }
    } else {
        return; // No automation set
    }

    let auto = ctx.db.sun_attack_automation().source_sun_id().find(sun_id).unwrap();

    // 3b. Resolve the target (a sun, or a galaxy's black hole) *before* the threshold
    // gate below. A sun has no production timer — this function only runs on a combat
    // event or an explicit set/clear — so validating the target only on the firing path
    // would let a relay aimed at a deleted sun or a collapsed galaxy's black hole dangle
    // indefinitely whenever the garrison sits below threshold.
    let target_pos = if auto.target_black_hole {
        ctx.db.black_hole().galaxy_id().find(auto.target_sun_id).map(|b| (b.position_x, b.position_y, b.galaxy_id))
    } else {
        ctx.db.sun().sun_id().find(auto.target_sun_id).map(|s| (s.position_x, s.position_y, s.galaxy_id))
    };
    let Some((tx, ty, target_galaxy_id)) = target_pos else {
        // Target gone — remove stale automation
        ctx.db.sun_attack_automation().source_sun_id().delete(sun_id);
        return;
    };

    // 4. Try to act: a sun's garrison only changes via combat (no auto-production),
    // so there is no future time to schedule toward. Launch the whole garrison
    // immediately whenever it is at/above the relay threshold; otherwise do nothing
    // and wait for the next combat event to call this again. A black-hole relay fires at
    // its player-configured `threshold` (>= MEGAPROBE_COST, so it always converts to at
    // least one megaprobe); a sun→sun relay fires at SUN_ATTACK_AUTO_THRESHOLD.
    // A black-hole relay converts 100:1 on arrival, so it must clear the conversion floor
    // (raised by the border toll across a border) however low its stored threshold was
    // written. A sun→sun relay converts nothing and fires as soon as it has a garrison —
    // except across a border, where the toll alone would destroy a garrison that small.
    // Firing at SUN_ATTACK_AUTO_THRESHOLD there used to deliver one super-probe per firing
    // whatever the toll said, because the loss was floored at 1; now it would deliver zero,
    // so the relay waits for a payload the border leaves something of.
    //
    // The floor is re-derived from the CURRENT toll on every firing rather than trusted
    // from the row, because the toll moves as the target galaxy fills up or empties out.
    // A relay whose target has emptied out to unreachable holds its garrison instead of
    // burning it against a border nothing crosses; it resumes on its own if the galaxy is
    // settled again.
    //
    // Both branches go through `relay_stored_threshold`, the function the setters write
    // with, so what a row says it waits for is what it waits for. Its sun→sun arm ignores
    // the column, which is what keeps a row written before that was true — they stored
    // TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN — firing at 1 instead of suddenly holding out
    // for 100 super-probes.
    let toll = border_toll(ctx, sun.galaxy_id, target_galaxy_id);
    let kind = if auto.target_black_hole {
        LaunchKind::SunBlackHole
    } else {
        LaunchKind::SunSun
    };
    let Some((floor, _)) = relay_threshold_range(kind, toll) else { return };
    let threshold = relay_stored_threshold(kind, auto.threshold.max(floor), floor);
    if sun.probe_count >= threshold {
        let dist_gu = distance_grid_units(sun.position_x, sun.position_y, tx, ty);
        let (gcx, gcy) = galaxy_center(ctx, sun.galaxy_id);
        let base_travel_ms = compute_travel_time_ms(dist_gu, sun.position_x, sun.position_y, gcx, gcy);
        let travel_ms = if pos_near_friendly_sun(ctx, sun.position_x, sun.position_y, owner_id) {
            let vel_level = get_player_upgrade_level(ctx, owner_id, 0); // 0 = Velocity
            let multiplier = 1.0 + balance::TECH_VELOCITY_PER_LEVEL * vel_level as f64;
            (base_travel_ms as f64 / multiplier) as u64
        } else {
            base_travel_ms
        };
        let arrival_time = ctx.timestamp + std::time::Duration::from_millis(travel_ms);
        // Trimmed to what converts, exactly as a manual launch is — a planet relay goes
        // through `do_launch_swarm`, which owns the same rule for the tier below. What sits
        // above the last whole conversion stays on the sun and counts toward the next
        // firing instead of being debited and destroyed on arrival. The border toll then
        // takes its share of whatever does fly.
        //
        // The remainder is always under the threshold, so this cannot re-fire on itself:
        // the gap between two loss-free payloads is the payload floor, and `threshold` is
        // at or above it. `None` needs a garrison nothing survives, which the threshold
        // above already rules out.
        let payload = loss_free_payload(sun.probe_count, unit_cost(kind, false, 0), toll)
            .unwrap_or(sun.probe_count);
        let launched = apply_cross_galaxy_loss(payload, toll);
        put_sun(ctx, Sun {
            probe_count: sun.probe_count - payload,
            last_update_tick: ctx.timestamp,
            ..sun
        });
        let swarm = ctx.db.sun_swarm().insert(SunSwarm {
            swarm_id: 0,
            owner_id: owner_id,
            source_sun_id: sun_id,
            source_x: sun.position_x,
            source_y: sun.position_y,
            target_x: tx,
            target_y: ty,
            target_sun_id: auto.target_sun_id,
            probe_count: launched,
            launch_time: ctx.timestamp,
            arrival_time,
            target_black_hole: auto.target_black_hole,
        });
        ctx.db.sun_swarm_arrival_schedule().insert(SunSwarmArrivalSchedule {
            scheduled_id: 0,
            scheduled_at: ScheduleAt::Time(arrival_time),
            swarm_id: swarm.swarm_id,
        });
    }
}

// ── Game Logs ─────────────────────────────────────────────────────────────────

/// Marks `GameLog::detail` as a structured payload rather than a finished sentence.
///
/// Rows written before this change carry no marker and hold English composed here. The
/// client renders those verbatim, which is what the player already saw, so there is no
/// migration: `MAX_LOGS_PER_PLAYER` pruning retires them. Parsing free-form English back
/// into arguments would be strictly worse than waiting.
const LOG_MARK: char = '\u{1}';

/// Separates the message key from its arguments.
///
/// A control character, not '|'. `set_username` validates length and nothing else, so a
/// player can put a pipe in their name, which already corrupted the clan logs that used
/// `format!("{}|{}", ..)` as an ad-hoc payload.
const LOG_SEP: char = '\u{1F}';

/// Build a `detail` payload.
///
/// `key` names an entry in the client's catalogue (client/src/i18n/en.ts, the `log.*`
/// keys); `args` are substituted positionally. The sentence is composed on the client, in
/// the reader's language, so nothing here is English any more.
fn log_detail(key: &str, args: &[&str]) -> String {
    let mut out = String::with_capacity(48);
    out.push(LOG_MARK);
    out.push_str(key);
    for arg in args {
        out.push(LOG_SEP);
        // Usernames and clan names are unvalidated beyond length. One control character
        // in a name would otherwise shift every argument after it.
        out.extend(arg.chars().filter(|c| !c.is_control()));
    }
    out
}

fn insert_log(
    ctx: &ReducerContext,
    player_id: Identity,
    log_type: &str,
    planet_id: u64,
    planet_x: i32,
    planet_y: i32,
    detail: String,
) {
    // Skip generation if the player has unsubscribed from this log type. The row
    // is never created, so it neither shows in the Logs panel nor pushes.
    if let Some(pref) = ctx.db.log_preference().identity().find(player_id) {
        if pref.disabled_types.split(',').any(|t| t == log_type) {
            return;
        }
    }

    ctx.db.game_log().insert(GameLog {
        log_id: 0,
        player_id,
        log_type: log_type.to_string(),
        planet_id,
        planet_x,
        planet_y,
        timestamp: ctx.timestamp,
        detail,
    });

    // Prune oldest logs beyond the cap
    let mut logs: Vec<u64> = ctx.db.game_log().player_id().filter(player_id)
        .map(|l| l.log_id)
        .collect();
    if logs.len() > MAX_LOGS_PER_PLAYER {
        logs.sort_unstable();
        let to_remove = logs.len() - MAX_LOGS_PER_PLAYER;
        for &id in &logs[..to_remove] {
            ctx.db.game_log().log_id().delete(id);
        }
    }
}

fn username_for_identity(ctx: &ReducerContext, identity: Identity) -> String {
    ctx.db.player().identity().find(identity)
        .map(|p| if p.username.is_empty() { "Guest".to_string() } else { p.username })
        .unwrap_or_else(|| "Unknown".to_string())
}

#[reducer]
pub fn mark_logs_seen(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if ctx.db.player().identity().find(sender).is_none() {
        return Err("Player not found".to_string());
    }

    // Find the highest log_id for this player
    let max_log_id = ctx.db.game_log().player_id().filter(sender)
        .map(|l| l.log_id)
        .max()
        .unwrap_or(0);

    update_private(ctx, sender, |pp| pp.last_seen_log_id = max_log_id);
    Ok(())
}

/// Set the caller's log subscription preferences.
///
/// `disabled_types` is a comma-separated list of `log_type` values to unsubscribe
/// from. Pass an empty string to subscribe to everything.
#[reducer]
pub fn set_log_preferences(ctx: &ReducerContext, disabled_types: String) -> Result<(), String> {
    let id = acting_identity(ctx);
    if let Some(existing) = ctx.db.log_preference().identity().find(id) {
        ctx.db.log_preference().identity().update(LogPreference {
            disabled_types,
            ..existing
        });
    } else {
        ctx.db.log_preference().insert(LogPreference {
            identity: id,
            disabled_types,
        });
    }
    Ok(())
}

#[reducer]
pub fn send_chat_message(ctx: &ReducerContext, content: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    if player.eliminated {
        return Err("Eliminated players cannot chat".to_string());
    }

    let trimmed = content.trim().to_string();
    if trimmed.is_empty() {
        return Err("Message cannot be empty".to_string());
    }
    if trimmed.len() > MAX_CHAT_MESSAGE_LENGTH {
        return Err(format!("Message too long (max {} characters)", MAX_CHAT_MESSAGE_LENGTH));
    }

    let sender_name = if player.username.is_empty() { "Guest".to_string() } else { player.username.clone() };

    let inserted = ctx.db.chat_message().insert(ChatMessage {
        message_id: 0,
        sender_identity: sender,
        sender_name,
        content: trimmed,
        timestamp: ctx.timestamp,
    });

    // Track the newest message for the unread dot, so clients need not hold the backlog.
    // Only the insert updates this: the prune below removes the OLDEST rows, which can
    // never be the newest one.
    let head = ChatHead {
        id: CHAT_HEAD_ID,
        latest_message_id: inserted.message_id,
        latest_sender: sender,
    };
    if ctx.db.chat_head().id().find(CHAT_HEAD_ID).is_some() {
        ctx.db.chat_head().id().update(head);
    } else {
        ctx.db.chat_head().insert(head);
    }

    // Prune oldest messages beyond the cap
    let mut ids: Vec<u64> = ctx.db.chat_message().iter()
        .map(|m| m.message_id)
        .collect();
    if ids.len() > MAX_CHAT_MESSAGES {
        ids.sort_unstable();
        let to_remove = ids.len() - MAX_CHAT_MESSAGES;
        for &id in &ids[..to_remove] {
            ctx.db.chat_message().message_id().delete(id);
        }
    }

    Ok(())
}

#[reducer]
pub fn mark_chat_seen(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if ctx.db.player().identity().find(sender).is_none() {
        return Err("Player not found".to_string());
    }

    let max_message_id = ctx.db.chat_message().iter()
        .map(|m| m.message_id)
        .max()
        .unwrap_or(0);

    update_private(ctx, sender, |pp| pp.last_seen_chat_id = max_message_id);
    Ok(())
}

#[reducer]
pub fn send_clan_chat_message(ctx: &ReducerContext, content: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    if player.eliminated {
        return Err("Eliminated players cannot chat".to_string());
    }

    let membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan_id = membership.clan_id;

    let trimmed = content.trim().to_string();
    if trimmed.is_empty() {
        return Err("Message cannot be empty".to_string());
    }
    if trimmed.len() > MAX_CHAT_MESSAGE_LENGTH {
        return Err(format!("Message too long (max {} characters)", MAX_CHAT_MESSAGE_LENGTH));
    }

    let sender_name = if player.username.is_empty() { "Guest".to_string() } else { player.username.clone() };

    ctx.db.clan_chat_message().insert(ClanChatMessage {
        message_id: 0,
        clan_id,
        sender_identity: sender,
        sender_name,
        content: trimmed,
        timestamp: ctx.timestamp,
    });

    // Prune oldest clan messages beyond the cap
    let mut ids: Vec<u64> = ctx.db.clan_chat_message().clan_id().filter(clan_id)
        .map(|m| m.message_id)
        .collect();
    if ids.len() > MAX_CLAN_CHAT_MESSAGES {
        ids.sort_unstable();
        let to_remove = ids.len() - MAX_CLAN_CHAT_MESSAGES;
        for &id in &ids[..to_remove] {
            ctx.db.clan_chat_message().message_id().delete(id);
        }
    }

    Ok(())
}

#[reducer]
pub fn mark_clan_chat_seen(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if ctx.db.player().identity().find(sender).is_none() {
        return Err("Player not found".to_string());
    }

    let membership = ctx.db.clan_member().player_id().filter(sender).next();
    let max_message_id = match membership {
        Some(m) => ctx.db.clan_chat_message().clan_id().filter(m.clan_id)
            .map(|msg| msg.message_id)
            .max()
            .unwrap_or(0),
        None => 0,
    };

    update_private(ctx, sender, |pp| pp.last_seen_clan_chat_id = max_message_id);
    Ok(())
}

#[reducer]
pub fn upgrade_planet(ctx: &ReducerContext, planet_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    upgrade_planet_as(ctx, sender, planet_id)
}

/// One manual upgrade, ownership check included. Split out of the reducer so
/// `upgrade_planets_bulk` applies exactly this and not a second copy of it.
///
/// Distinct from `do_upgrade_planet`, which takes an already-resolved planet and
/// already-materialized probes because the Command Center has both in hand.
// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn upgrade_planet_as(
    ctx: &ReducerContext,
    sender: Identity,
    planet_id: u64,
) -> Result<(), String> {
    let _upgrader = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let planet = ctx.db.planet().planet_id().find(planet_id)
        .ok_or("Planet not found")?;
    if planet.owner_id != Some(sender) {
        return Err("You don't own this planet".to_string());
    }
    let (up_interval, up_rate) = effective_interval_and_rate(ctx, &planet);
    let (current_probes, new_tick) = apply_production_with_interval(&planet, ctx.timestamp, up_interval, up_rate);
    do_upgrade_planet(ctx, planet, current_probes, new_tick)?;
    // Level changed — update weighted count and reschedule automation
    recount_planets(ctx, sender);
    reschedule_planet_automation(ctx, planet_id);
    touch_active(ctx, sender);
    Ok(())
}



#[reducer]
pub fn register_service(ctx: &ReducerContext) -> Result<(), String> {
    let sender = ctx.sender();
    let key = "service".to_string();
    if let Some(existing) = ctx.db.service_config().key().find(&key) {
        if existing.service_identity == sender {
            return Ok(()); // idempotent
        }
        return Err("Service identity already registered".to_string());
    }
    ctx.db.service_config().insert(ServiceConfig {
        key,
        service_identity: sender,
    });
    Ok(())
}

/// Service-only reducer: grant premium currency to a player. Called by the
/// Stripe webhook (client/server.ts) after a one-time pack purchase completes.
/// `session_id` is the Stripe checkout session id and makes the grant idempotent:
/// a redelivered webhook (Stripe guarantees at-least-once) grants exactly once.
#[reducer]
pub fn grant_credits(
    ctx: &ReducerContext,
    identity_hex: String,
    amount: u64,
    session_id: String,
) -> Result<(), String> {
    require_service(ctx)?;
    // Idempotency: if this checkout session was already granted, no-op so a webhook
    // redelivery can't double-credit.
    if !session_id.is_empty() && ctx.db.processed_purchase().session_id().find(&session_id).is_some() {
        return Ok(());
    }
    // The checkout carries the *device* identity. For a user who logged in on a
    // second device that identity is an alias whose own player row was discarded,
    // so credit the account's primary identity — otherwise the purchase is lost.
    let device_identity = parse_identity(&identity_hex)?;
    let target_identity = primary_identity(ctx, device_identity);
    // A PURCHASE only ever lands on a verified account: a guest has no way to prove the
    // identity is theirs on the next device, so paying into one would strand the money.
    // (The in-world payouts do reach guests — see `process_meteorite_expiry` and
    // `collapse_galaxy` — because they are earned in-world, not paid for.)
    require_verified_player(ctx, target_identity)?;
    // Record the session in the same (transactional) reducer as the grant, so the
    // two can never diverge — if the grant rolls back, so does the record.
    if !session_id.is_empty() {
        ctx.db.processed_purchase().insert(ProcessedPurchase {
            session_id,
            timestamp: ctx.timestamp,
        });
    }
    add_credits(ctx, target_identity, amount);
    Ok(())
}

/// Service-only reducer: record that an account passed a Cloudflare Turnstile check.
///
/// Called by `POST /api/attest` in the Express server once siteverify has accepted the
/// token. Verification cannot happen here: reducers may not make network calls, and the
/// Turnstile secret has no business inside the WASM module.
///
/// Takes the DEVICE identity and resolves it through `primary_identity`, like
/// `grant_credits` and `register_push_subscription` — the attestation belongs to the
/// account, not the browser that happened to solve the challenge.
///
/// Deliberately does NOT require a player row to exist: the first attestation happens
/// before `play_as_guest`, which is the whole point of gating account creation.
#[reducer]
pub fn record_attestation(
    ctx: &ReducerContext,
    identity_hex: String,
    ttl_ms: u64,
) -> Result<(), String> {
    require_service(ctx)?;

    let target = primary_identity(ctx, parse_identity(&identity_hex)?);
    let ttl = clamp_attestation_ttl(ttl_ms);
    let expires_at = ctx.timestamp + std::time::Duration::from_millis(ttl);

    let row = HumanAttestation {
        identity: target,
        expires_at,
        verified_at: ctx.timestamp,
    };
    if ctx.db.human_attestation().identity().find(target).is_some() {
        ctx.db.human_attestation().identity().update(row);
    } else {
        ctx.db.human_attestation().insert(row);
    }
    Ok(())
}

/// Service-only reducer: switch the browser check on or off.
///
/// Pushed by Express on every service connect from whether `TURNSTILE_SECRET_KEY` is
/// configured, so enforcement follows deployment configuration without a republish. See
/// `AttestationConfig` for why a missing row means "not enforcing".
#[reducer]
pub fn set_attestation_enforcement(ctx: &ReducerContext, enforce: bool) -> Result<(), String> {
    require_service(ctx)?;

    let key = "attestation".to_string();
    let row = AttestationConfig { key: key.clone(), enforce };
    if ctx.db.attestation_config().key().find(&key).is_some() {
        ctx.db.attestation_config().key().update(row);
    } else {
        ctx.db.attestation_config().insert(row);
    }
    log::info!("attestation enforcement set to {}", enforce);
    Ok(())
}

/// Service-only reducer: store a pending verification code.
#[reducer]
pub fn store_pending_code(
    ctx: &ReducerContext,
    identity_hex: String,
    email: String,
    code: String,
    expires_at_us: u64,
) -> Result<(), String> {
    require_service(ctx)?;

    let target = parse_identity(&identity_hex)?;

    // Delete any existing code for this identity
    ctx.db.pending_verification().identity().delete(target);

    // Insert new code
    ctx.db.pending_verification().insert(PendingVerification {
        identity: target,
        email,
        code,
        attempts: 0,
        expires_at: Timestamp::from_micros_since_unix_epoch(expires_at_us as i64),
    });
    Ok(())
}

/// Service-only reducer: increment attempts for a pending verification code.
#[reducer]
pub fn increment_pending_attempts(
    ctx: &ReducerContext,
    identity_hex: String,
) -> Result<(), String> {
    require_service(ctx)?;

    let target = parse_identity(&identity_hex)?;

    if let Some(pending) = ctx.db.pending_verification().identity().find(target) {
        ctx.db.pending_verification().identity().update(PendingVerification {
            attempts: pending.attempts + 1,
            ..pending
        });
    }
    Ok(())
}

/// Service-only reducer: delete a pending verification code.
#[reducer]
pub fn delete_pending_code(
    ctx: &ReducerContext,
    identity_hex: String,
) -> Result<(), String> {
    require_service(ctx)?;

    let target = parse_identity(&identity_hex)?;
    ctx.db.pending_verification().identity().delete(target);
    Ok(())
}

/// Service-only reducer: verify a player's email (or recover an existing account).
/// Called by the Express server after validating the 6-digit code.
#[reducer]
pub fn verify_email(
    ctx: &ReducerContext,
    identity_hex: String,
    email: String,
) -> Result<(), String> {
    require_service(ctx)?;

    let target = parse_identity(&identity_hex)?;

    // The email is either unowned (→ SIGN UP: this identity claims it) or already
    // owned by another account (→ LOG IN: alias this device to that account and
    // discard its guest). The only value a guest can hold is credits (meteorites and
    // referral rewards) and the invites it has outstanding; `discard_guest_account`
    // carries both over, so nothing is lost either way.
    let existing_owner = ctx.db.player_email().iter().find(|pe| {
        pe.identity != target && pe.email == email
    });

    if let Some(owner) = existing_owner {
        // Resolve this device to the guest account it currently belongs to. The
        // player row and verified flag live under the *primary* identity; this
        // device may be a mere alias (a second device already logged into this
        // account), so acting on the raw device identity would miss the real account.
        let account = primary_identity(ctx, target);
        // The true primary behind the owning row, in case that row is itself an alias.
        // Resolved before the guard below, because the guard needs to know whether the
        // address belongs to somebody else or to this very account.
        let primary = primary_identity(ctx, owner.identity);

        // The email belongs to a DIFFERENT account. If this one is already its own
        // verified account, this is an attempt to *change* to a taken address — reject it
        // (just as sign-up refuses a taken email) rather than destroying this account.
        // Only an unverified guest may claim a taken email, and for a guest it means "log
        // into that existing account" (discarding the guest, whose credits follow it).
        //
        // `account == primary` is not that case: the address already belongs to THIS
        // account, and we are on one of its device aliases. The `find` above skips only
        // `target`, the raw device identity, whereas the email row lives under the
        // primary — so a verified player re-entering their own address on a second device
        // landed here and was told it belonged to somebody else. It is a re-verification,
        // so fall through to the idempotent relink below.
        if account != primary
            && ctx.db.player().identity().find(account).map_or(false, |p| p.verified)
        {
            return Err("That email is already in use by another account".to_string());
        }

        // ── LOG IN (guest → existing account) ──
        if account != primary {
            // Discard the guest player this device belongs to (it lives under
            // `account`, not the raw device identity), carrying its credits into the
            // account being logged into.
            discard_guest_account(ctx, account, primary);

            // Re-point every identity that resolved to the old guest account —
            // the account identity itself and all of its device aliases — at the
            // target account's primary, so every device the guest used follows it
            // into the account it logged into. Resolution is single-hop, so aliases
            // must point straight at `primary`, never at the now-discarded account.
            let stale_aliases: Vec<Identity> = ctx.db.identity_link().iter()
                .filter(|l| l.primary_identity == account)
                .map(|l| l.identity)
                .collect();
            for id in stale_aliases {
                ctx.db.identity_link().identity().delete(id);
                if id != primary {
                    ctx.db.identity_link().insert(IdentityLink {
                        identity: id,
                        primary_identity: primary,
                    });
                }
            }
            ctx.db.identity_link().identity().delete(account);
            ctx.db.identity_link().insert(IdentityLink {
                identity: account,
                primary_identity: primary,
            });
        }

        // Ensure this device itself aliases the target account. Covers the
        // unaliased-guest case (account == target) and refreshes any stale link.
        ctx.db.identity_link().identity().delete(target);
        if target != primary {
            ctx.db.identity_link().insert(IdentityLink {
                identity: target,
                primary_identity: primary,
            });
        }

        // Ensure the account's primary player is marked verified.
        if let Some(player) = ctx.db.player().identity().find(primary) {
            if !player.verified {
                ctx.db.player().identity().update(Player {
                    verified: true,
                    ..player
                });
            }
        }
    } else {
        // ── SIGN UP ──
        // The email is unowned: this identity claims it and becomes a verified
        // account, keeping all of its guest progress in place. Handles both a
        // fresh registration and an email change to another unowned address.
        //
        // Account state (the player row, verified flag, email) lives under the
        // *primary* identity. When this device is only an alias — a second device
        // logged into this account by the LOG IN branch above, which puts the player
        // under the primary and links the device to it — writing to the raw device
        // identity would leave the actual player row unverified and strand the
        // user on the guest screen. Resolve to the account identity first.
        //
        // This resolution is why `play_as_guest` must never link a device on a
        // fingerprint match: a device aliased onto somebody else's account would
        // register its own address straight onto that account, verified.
        let account = primary_identity(ctx, target);
        // A device alias must never own its own email row; the account's email
        // belongs under the primary. Drop any row mistakenly stored under the
        // device (self-heals data written before this resolution existed).
        if account != target {
            ctx.db.player_email().identity().delete(target);
        }
        if ctx.db.player_email().identity().find(account).is_some() {
            ctx.db.player_email().identity().update(PlayerEmail {
                identity: account,
                email,
                token: None,
            });
        } else {
            ctx.db.player_email().insert(PlayerEmail {
                identity: account,
                email,
                token: None,
            });
        }
        // Player may not exist yet (login-before-play flow); mark verified if present.
        if let Some(player) = ctx.db.player().identity().find(account) {
            if !player.verified {
                ctx.db.player().identity().update(Player {
                    verified: true,
                    ..player
                });
            }
        }
    }

    Ok(())
}

#[reducer]
pub fn register_push_subscription(
    ctx: &ReducerContext,
    identity_hex: String,
    endpoint: String,
    p256dh: String,
    auth: String,
) -> Result<(), String> {
    require_service(ctx)?;

    // Store under the account's primary identity: game logs are written under the
    // primary, and the notifier looks subscriptions up by that identity. Registering
    // under a device alias would silently deliver no pushes to that device.
    let device = parse_identity(&identity_hex)?;
    let target = primary_identity(ctx, device);

    // Check for existing endpoint — update keys if found (they may change on re-subscribe)
    let existing: Option<u64> = ctx.db.push_subscription().identity().filter(target)
        .find(|s| s.endpoint == endpoint)
        .map(|s| s.sub_id);
    if let Some(id) = existing {
        ctx.db.push_subscription().sub_id().delete(id);
    }

    ctx.db.push_subscription().insert(PushSubscription {
        sub_id: 0,
        identity: target,
        endpoint,
        p256dh,
        auth,
    });
    Ok(())
}

#[reducer]
pub fn unregister_push_subscription(
    ctx: &ReducerContext,
    identity_hex: String,
    endpoint: String,
) -> Result<(), String> {
    require_service(ctx)?;

    // Resolve to the account's primary identity to match how subscriptions are
    // stored by `register_push_subscription`.
    let device = parse_identity(&identity_hex)?;
    let target = primary_identity(ctx, device);

    let to_delete: Vec<u64> = ctx.db.push_subscription().identity().filter(target)
        .filter(|s| s.endpoint == endpoint)
        .map(|s| s.sub_id)
        .collect();
    for id in to_delete {
        ctx.db.push_subscription().sub_id().delete(id);
    }
    Ok(())
}

#[reducer]
pub fn set_attack_automation(
    ctx: &ReducerContext,
    source_planet_id: u64,
    target_planet_id: u64,
    threshold: u32,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    set_attack_automation_as(ctx, sender, source_planet_id, target_planet_id, threshold)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn set_attack_automation_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_planet_id: u64,
    target_planet_id: u64,
    threshold: u32,
) -> Result<(), String> {
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let source = ctx.db.planet().planet_id().find(source_planet_id)
        .ok_or("Source planet not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source planet".to_string());
    }
    let target = ctx.db.planet().planet_id().find(target_planet_id)
        .ok_or("Target planet not found")?;
    if source_planet_id == target_planet_id {
        return Err("Cannot target the same planet".to_string());
    }
    // A planet→planet relay converts nothing, so it keeps the non-tiered range whatever the
    // border costs. The range is still asked for the target's toll, because an unreachable
    // target has no workable threshold at all. Checked after the target is resolved, which
    // is what makes the toll knowable here.
    let Some((floor, ceiling)) = relay_threshold_range(
        LaunchKind::PlanetPlanet,
        border_toll(ctx, source.galaxy_id, target.galaxy_id),
    ) else {
        return Err(UNREACHABLE_GALAXY_ERR.to_string());
    };
    if !(floor..=ceiling).contains(&threshold) {
        return Err(format!("Threshold must be between {} and {}", floor, ceiling));
    }
    // A meteorite lives at most METEORITE_LIFETIME_MS and then takes its body with it,
    // so an automation aimed at one would fire a few times and spend the rest of its
    // life pointing at a planet id that no longer exists. Taking a meteorite is a
    // manual `launch_swarm`.
    if ctx.db.meteorite().planet_id().find(target_planet_id).is_some() {
        return Err("Cannot automate attacks on a meteorite".to_string());
    }
    // Upsert (planet target → target_sun_id = 0).
    ctx.db.attack_automation().source_planet_id().delete(source_planet_id);
    ctx.db.attack_automation().insert(AttackAutomation {
        source_planet_id,
        owner_id: sender,
        target_planet_id,
        target_sun_id: 0,
        threshold,
    });
    // Reschedule automation (clears any stale schedule and recomputes)
    reschedule_planet_automation(ctx, source_planet_id);
    Ok(())
}

/// Set a planet to auto-attack a SUN: once it reaches ATTACK_AUTOMATION_THRESHOLD
/// probes it launches them all at the sun (converting 100:1 to super-probes on
/// arrival). One auto-target per planet — this replaces any planet-target attack
/// automation, and `set_attack_automation` replaces this.
#[reducer]
pub fn set_planet_sun_attack_automation(
    ctx: &ReducerContext,
    source_planet_id: u64,
    target_sun_id: u64,
    threshold: u32,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    set_planet_sun_attack_automation_as(
        ctx, sender, source_planet_id, target_sun_id, threshold,
    )
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn set_planet_sun_attack_automation_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_planet_id: u64,
    target_sun_id: u64,
    threshold: u32,
) -> Result<(), String> {
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let source = ctx.db.planet().planet_id().find(source_planet_id)
        .ok_or("Source planet not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source planet".to_string());
    }
    let target = ctx.db.sun().sun_id().find(target_sun_id)
        .ok_or("Target sun not found")?;
    // Planet→sun probes convert 100:1 into super-probes on arrival, so the threshold uses
    // the higher "tiered" range (>= one full conversion). A relay across a galaxy border
    // pays the toll on EVERY firing, so its floor rises with that toll — otherwise the
    // planet's whole output would arrive as zero, forever.
    let Some((floor, ceiling)) = relay_threshold_range(
        LaunchKind::PlanetSun,
        border_toll(ctx, source.galaxy_id, target.galaxy_id),
    ) else {
        return Err(UNREACHABLE_GALAXY_ERR.to_string());
    };
    if !(floor..=ceiling).contains(&threshold) {
        return Err(format!("Threshold must be between {} and {}", floor, ceiling));
    }
    // Upsert (sun target → target_planet_id = 0).
    ctx.db.attack_automation().source_planet_id().delete(source_planet_id);
    ctx.db.attack_automation().insert(AttackAutomation {
        source_planet_id,
        owner_id: sender,
        target_planet_id: 0,
        target_sun_id,
        threshold,
    });
    reschedule_planet_automation(ctx, source_planet_id);
    Ok(())
}

#[reducer]
pub fn clear_attack_automation(
    ctx: &ReducerContext,
    source_planet_id: u64,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    clear_attack_automation_as(ctx, sender, source_planet_id)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn clear_attack_automation_as(
    ctx: &ReducerContext,
    sender: Identity,
    source_planet_id: u64,
) -> Result<(), String> {
    let auto = ctx.db.attack_automation().source_planet_id().find(source_planet_id)
        .ok_or("No attack automation for this planet")?;
    if auto.owner_id != sender {
        return Err("Not your automation".to_string());
    }
    ctx.db.attack_automation().source_planet_id().delete(source_planet_id);
    // Reschedule: may still have upgrade automation, or clear stale schedule
    reschedule_planet_automation(ctx, source_planet_id);
    Ok(())
}

#[reducer]
pub fn set_upgrade_automation(
    ctx: &ReducerContext,
    planet_id: u64,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    set_upgrade_automation_as(ctx, sender, planet_id)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn set_upgrade_automation_as(
    ctx: &ReducerContext,
    sender: Identity,
    planet_id: u64,
) -> Result<(), String> {
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let planet = ctx.db.planet().planet_id().find(planet_id)
        .ok_or("Planet not found")?;
    if planet.owner_id != Some(sender) {
        return Err("You don't own this planet".to_string());
    }
    // Nothing for the automation to do: `do_upgrade_planet` refuses a meteorite, and it
    // produces nothing, so the row would sit there until the body expired under it.
    if ctx.db.meteorite().planet_id().find(planet_id).is_some() {
        return Err("A meteorite cannot be upgraded".to_string());
    }
    if ctx.db.upgrade_automation().planet_id().find(planet_id).is_none() {
        ctx.db.upgrade_automation().insert(UpgradeAutomation {
            planet_id,
            owner_id: sender,
        });
    }
    // Reschedule automation (clears any stale schedule and recomputes)
    reschedule_planet_automation(ctx, planet_id);
    Ok(())
}

#[reducer]
pub fn clear_upgrade_automation(
    ctx: &ReducerContext,
    planet_id: u64,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    clear_upgrade_automation_as(ctx, sender, planet_id)
}

// Deliberately NOT gated by `allow_action`: the Command Center's slices, its scheduled
// continuations and the bulk reducers all reach the world through here, so a gate at this
// level would cap a whole batch at `ACTION_BUDGET_MAX` bodies. The gate belongs in the
// `#[reducer]` entry points only.
fn clear_upgrade_automation_as(
    ctx: &ReducerContext,
    sender: Identity,
    planet_id: u64,
) -> Result<(), String> {
    let auto = ctx.db.upgrade_automation().planet_id().find(planet_id)
        .ok_or("No upgrade automation for this planet")?;
    if auto.owner_id != sender {
        return Err("Not your automation".to_string());
    }
    ctx.db.upgrade_automation().planet_id().delete(planet_id);
    // Reschedule: may still have attack automation, or clear stale schedule
    reschedule_planet_automation(ctx, planet_id);
    Ok(())
}

#[reducer]
pub fn process_planet_automation(ctx: &ReducerContext, _job: PlanetAutomationSchedule) {
    if !is_scheduler(ctx, "process_planet_automation") { return; }
    // Use reschedule which does a thorough cleanup of all schedules + re-evaluate
    reschedule_planet_automation(ctx, _job.planet_id);
}

/// Single entry point for all automation scheduling.
/// 1. Clears existing schedules
/// 2. Materializes probes (DB becomes fresh)
/// 3. Cleans stale automations
/// 4. Tries to act (upgrade first, then attack)
/// 5. Schedules for the future based on materialized state
///
/// Called when: automation toggled, probes depart/arrive, planet upgraded,
/// or a scheduled automation fires.
fn reschedule_planet_automation(ctx: &ReducerContext, planet_id: u64) {
    // ── 1. Clear all existing schedules ──
    let existing: Vec<u64> = ctx.db.planet_automation_schedule().planet_id()
        .filter(planet_id)
        .map(|s| s.scheduled_id)
        .collect();
    for id in existing {
        ctx.db.planet_automation_schedule().scheduled_id().delete(id);
    }

    // ── 2. Validate: planet, owner ──
    let Some(planet) = ctx.db.planet().planet_id().find(planet_id) else { return };
    let Some(owner_id) = planet.owner_id else { return };
    let Some(_player) = ctx.db.player().identity().find(owner_id) else { return };

    // ── 3. Materialize probes (using effective interval and rate which may be boosted by sun) ──
    let (interval, rate) = effective_interval_and_rate(ctx, &planet);
    let (current_probes, new_tick) = apply_production_with_interval(&planet, ctx.timestamp, interval, rate);
    if new_tick != planet.last_update_tick || current_probes != planet.probe_count {
        put_planet(ctx, Planet {
            probe_count: current_probes,
            last_update_tick: new_tick,
            ..planet
        });
    }

    // ── 4. Clean stale automations ──
    if let Some(auto) = ctx.db.upgrade_automation().planet_id().find(planet_id) {
        // A meteorite is checked here as well as in the setter, so the inline upgrade in
        // step 5 cannot act on a row that predates the setter's refusal.
        if auto.owner_id != owner_id {
            ctx.db.upgrade_automation().planet_id().delete(planet_id);
        } else if planet.level >= MAX_LEVEL {
            ctx.db.upgrade_automation().planet_id().delete(planet_id);
        } else if ctx.db.meteorite().planet_id().find(planet_id).is_some() {
            ctx.db.upgrade_automation().planet_id().delete(planet_id);
        }
    }
    if let Some(auto) = ctx.db.attack_automation().source_planet_id().find(planet_id) {
        // Drop the automation if the owner changed, or if its target body is gone (its
        // galaxy may have been collapsed). Checking the target here as well as on the
        // firing path below clears it the next time we look at this planet, instead of
        // only once it next reaches its threshold.
        let target_gone = if auto.target_sun_id != 0 {
            ctx.db.sun().sun_id().find(auto.target_sun_id).is_none()
        } else {
            ctx.db.planet().planet_id().find(auto.target_planet_id).is_none()
        };
        if auto.owner_id != owner_id || target_gone {
            ctx.db.attack_automation().source_planet_id().delete(planet_id);
        }
    }

    // ── 5. Try to act (upgrade has priority) ──
    if let Some(_) = ctx.db.upgrade_automation().planet_id().find(planet_id) {
        let mut probes_left = current_probes;
        let mut new_level = planet.level;
        while new_level < MAX_LEVEL {
            let cost = upgrade_cost(new_level);
            if probes_left >= cost {
                probes_left -= cost;
                new_level += 1;
            } else {
                break;
            }
        }
        if new_level != planet.level {
            put_planet(ctx, Planet {
                probe_count: probes_left,
                level: new_level,
                last_update_tick: new_tick,
                ..planet
            });
            recount_planets(ctx, owner_id);
        }
        // Step 4's staleness check ran against the level this planet had on entry, so a
        // run that takes it TO MAX_LEVEL leaves the row behind. Nothing then schedules
        // for it (`schedule_automation` needs `level < MAX_LEVEL`), so without this the
        // row survives until some unrelated event pokes the planet — and the radial menu
        // shows Auto lit on a planet that can never upgrade again.
        if new_level >= MAX_LEVEL {
            ctx.db.upgrade_automation().planet_id().delete(planet_id);
        }
    }

    // Re-read planet: state may have changed from upgrade above
    let Some(planet) = ctx.db.planet().planet_id().find(planet_id) else { return };
    let current_probes = planet.probe_count;
    let last_tick = planet.last_update_tick;

    if let Some(attack_auto) = ctx.db.attack_automation().source_planet_id().find(planet_id) {
        // `None` is an unreachable target galaxy: hold, do not fire. Firing would fail the
        // launch and take the automation row down with it for something the player did not
        // do and that can reverse itself as the target galaxy is settled.
        let threshold = effective_planet_attack_threshold(ctx, &attack_auto, planet.galaxy_id);
        if threshold.is_some_and(|t| current_probes >= t) {
            if attack_auto.target_sun_id != 0 {
                // Auto-attack a sun: launch all probes (they convert 100:1 to
                // super-probes on arrival).
                if let Some(sun) = ctx.db.sun().sun_id().find(attack_auto.target_sun_id) {
                    let result = do_launch_swarm(
                        ctx, owner_id, planet,
                        0, attack_auto.target_sun_id, sun.position_x, sun.position_y,
                        current_probes, current_probes, last_tick,
                    );
                    if result.is_err() {
                        ctx.db.attack_automation().source_planet_id().delete(planet_id);
                    }
                } else {
                    // Target sun gone — remove stale automation
                    ctx.db.attack_automation().source_planet_id().delete(planet_id);
                }
            } else if let Some(target) = ctx.db.planet().planet_id().find(attack_auto.target_planet_id) {
                let result = do_launch_swarm(
                    ctx, owner_id, planet,
                    attack_auto.target_planet_id, 0, target.position_x, target.position_y,
                    current_probes, current_probes, last_tick,
                );
                if result.is_err() {
                    // Launch impossible (attrition) — remove automation, target unreachable
                    ctx.db.attack_automation().source_planet_id().delete(planet_id);
                }
            } else {
                // Target planet gone — remove stale automation
                ctx.db.attack_automation().source_planet_id().delete(planet_id);
            }
        }
    }

    // ── 6. Schedule next automation ──
    // Re-read planet: state may have changed from attack above
    let Some(planet) = ctx.db.planet().planet_id().find(planet_id) else { return };
    schedule_automation(ctx, planet);
}

/// Insert a schedule for the next automation action on a planet.
/// Assumes the planet's probe_count and last_update_tick are already materialized,
/// and that the caller already tried to act (so if probes >= threshold, the action
/// either succeeded — draining the planet — or was impossible and automation was removed).
fn schedule_automation(ctx: &ReducerContext, planet: Planet) {
    let attack_auto = ctx.db.attack_automation().source_planet_id().find(planet.planet_id);
    let has_upgrade = ctx.db.upgrade_automation().planet_id().find(planet.planet_id).is_some();

    if !((has_upgrade && planet.level < MAX_LEVEL) || attack_auto.is_some()) {
        return; // nothing reachable via production
    }
    // Resolve the planet's friendly-sun proximity once for both threshold and interval.
    // Threshold = whichever active automation fires first: upgrade at upgrade_cost(level),
    // attack at the automation's configured threshold.
    let (interval, rate) = effective_interval_and_rate(ctx, &planet);
    if rate == 0 {
        // A meteorite produces nothing, so no threshold is ever reached by waiting.
        // Its automations still fire reactively, from the arrival path that calls
        // `reschedule_planet_automation` after probes land.
        return;
    }
    let mut threshold: Option<u32> = None;
    if has_upgrade && planet.level < MAX_LEVEL {
        threshold = Some(upgrade_cost(planet.level));
    }
    if let Some(attack_threshold) = attack_auto
        .as_ref()
        .and_then(|auto| effective_planet_attack_threshold(ctx, auto, planet.galaxy_id))
    {
        threshold = Some(threshold.map_or(attack_threshold, |t| t.min(attack_threshold)));
    }
    let Some(threshold) = threshold else { return };

    if planet.probe_count >= threshold {
        // Already at/above threshold but action wasn't taken (shouldn't normally happen).
        // Don't busy-loop — rely on next reactive trigger (swarm arrival, etc.).
        return;
    }

    // Schedule at exactly when probes reach threshold. A level-L planet makes L
    // probes per interval, so divide the shortfall by the rate (rounding up).
    // If this time is in the past or very near (scheduler fired slightly early),
    // SpacetimeDB will fire it again immediately — correctly retrying.
    let probes_needed = threshold - planet.probe_count;
    let ticks_needed = probes_needed.div_ceil(rate.max(1)) as u64;
    let delay_ms = ticks_needed * interval;
    let fire_at = planet.last_update_tick + std::time::Duration::from_millis(delay_ms);

    ctx.db.planet_automation_schedule().insert(PlanetAutomationSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(fire_at),
        planet_id: planet.planet_id,
    });
}



/// Record the language the caller reads the game in.
///
/// Everything drawn in the browser takes the language from the client; this is stored only
/// so the asynchronous emails, which are composed with no request in scope, can be sent in
/// it. Validated rather than trusted: the value reaches an email template.
#[reducer]
pub fn set_locale(ctx: &ReducerContext, locale: String) -> Result<(), String> {
    if locale.len() > 8
        || !locale.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("Invalid locale".to_string());
    }
    update_private(ctx, acting_identity(ctx), |pp| pp.locale = Some(locale.clone()));
    Ok(())
}

#[reducer]
pub fn set_username(ctx: &ReducerContext, username: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    if !player.verified {
        return Err("Must verify email before setting username".to_string());
    }
    let trimmed = username.trim().to_string();
    if trimmed.is_empty() || trimmed.len() > 24 {
        return Err("Username must be 1–24 characters".to_string());
    }
    // Enforce uniqueness using btree index on username_lower (O(1) lookup)
    let lower = trimmed.to_lowercase();
    let taken = ctx.db.player().username_lower().filter(&lower)
        .any(|p| p.identity != sender);
    if taken {
        return Err("Username already taken".to_string());
    }
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    ctx.db.player().identity().update(Player {
        username: trimmed,
        username_lower: lower,
        ..player
    });
    Ok(())
}

#[reducer]
pub fn set_color(ctx: &ReducerContext, hue: u16) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    if hue >= 360 {
        return Err("Hue must be 0–359".to_string());
    }
    // Recoloring costs premium currency (the free spawn color is set directly
    // in play_as_guest, bypassing this reducer), so it requires a verified account.
    let player = require_verified_player(ctx, sender)?;
    let pp = effective_private(ctx, sender).ok_or("Player not found")?;
    if pp.credits < SET_COLOR_COST_CREDITS {
        return Err("Not enough credits".to_string());
    }
    ctx.db.player().identity().update(Player {
        color: hue,
        ..player
    });
    update_private(ctx, sender, |p| p.credits -= SET_COLOR_COST_CREDITS);
    Ok(())
}

#[reducer]
pub fn set_animation(ctx: &ReducerContext, animation: u8) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if animation >= ANIMATION_COUNT {
        return Err("Unknown animation".to_string());
    }
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    // Animation 0 ("None") is always available; any other style must be owned
    // (bought with credits via `buy_skin`).
    if animation != 0
        && !ctx.db.player_unlock().player_id().filter(&sender)
            .any(|u| u.item_kind == 0 && u.item_id == animation as u32)
    {
        return Err("Skin not owned".to_string());
    }
    ctx.db.player().identity().update(Player {
        animation,
        ..player
    });
    Ok(())
}

/// Buy a skin (animation) with premium currency. Idempotent-safe: rejects if
/// the player already owns it.
#[reducer]
pub fn buy_skin(ctx: &ReducerContext, item_id: u32) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    if item_id == 0 || item_id >= ANIMATION_COUNT as u32 {
        return Err("Unknown skin".to_string());
    }
    // Cosmetics are premium content — only verified accounts may own them.
    require_verified_player(ctx, sender)?;
    let already_owned = ctx.db.player_unlock().player_id().filter(&sender)
        .any(|u| u.item_kind == 0 && u.item_id == item_id);
    if already_owned {
        return Err("Already owned".to_string());
    }
    let price = skin_price_credits(item_id as u8);
    let pp = effective_private(ctx, sender).ok_or("Player not found")?;
    if pp.credits < price {
        return Err("Not enough credits".to_string());
    }
    update_private(ctx, sender, |p| p.credits -= price);
    ctx.db.player_unlock().insert(PlayerUnlock {
        unlock_id: 0,
        player_id: sender,
        item_kind: 0,
        item_id,
    });
    Ok(())
}

/// Milliseconds since the unix epoch, the unit the subscription arithmetic works in.
fn timestamp_ms(t: Timestamp) -> u64 {
    t.to_duration_since_unix_epoch().unwrap_or_default().as_millis() as u64
}

/// New expiry after buying or renewing: the period is added to whichever is later,
/// now or the current expiry. Renewing early therefore extends rather than restarts,
/// so a player never burns paid days by topping up before they run out.
fn extended_expiry_ms(now_ms: u64, current_expiry_ms: u64, period_days: u64) -> u64 {
    now_ms.max(current_expiry_ms) + period_days * SUBSCRIPTION_PERIOD_MS_PER_DAY
}

/// Credits and days for a Command Center rental plan. 0 is the month, 1 is the
/// single day. An unknown id has no price, so it cannot fall through to a cheap one.
fn command_center_plan(plan: u8) -> Option<(u64, u64)> {
    match plan {
        0 => Some((COMMAND_CENTER_COST_CREDITS, COMMAND_CENTER_PERIOD_DAYS)),
        1 => Some((COMMAND_CENTER_DAY_COST_CREDITS, COMMAND_CENTER_DAY_PERIOD_DAYS)),
        _ => None,
    }
}

/// Buy or renew Command Center access. `plan` selects the month (0) or the
/// single day (1); renewing early extends whichever period is running rather
/// than restarting it.
#[reducer]
pub fn buy_command_center(ctx: &ReducerContext, plan: u8) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    // Rented features are premium content — only verified accounts may hold one.
    require_verified_player(ctx, sender)?;

    let (cost, days) = command_center_plan(plan).ok_or("Unknown rental plan")?;

    let pp = effective_private(ctx, sender).ok_or("Player not found")?;
    if pp.credits < cost {
        return Err("Not enough credits".to_string());
    }

    let existing = find_subscription(ctx, sender, FEATURE_COMMAND_CENTER);
    let current_expiry_ms = existing.as_ref().map(|s| timestamp_ms(s.expires_at)).unwrap_or(0);
    let expires_ms = extended_expiry_ms(
        timestamp_ms(ctx.timestamp),
        current_expiry_ms,
        days,
    );
    let expires_at = Timestamp::from_micros_since_unix_epoch((expires_ms * 1000) as i64);

    update_private(ctx, sender, |p| p.credits -= cost);
    match existing {
        Some(s) => {
            ctx.db.feature_subscription().subscription_id().update(FeatureSubscription {
                expires_at,
                ..s
            });
        }
        None => {
            ctx.db.feature_subscription().insert(FeatureSubscription {
                subscription_id: 0,
                player_id: sender,
                feature_id: FEATURE_COMMAND_CENTER,
                expires_at,
            });
        }
    }
    touch_active(ctx, sender);
    Ok(())
}

// ══ Command Center ════════════════════════════════════════════════════════════
//
// A query over the caller's own bodies: pick one SUBJECT, stack FILTERS, pick one
// ACTION. The whole evaluator below is pure so it can be unit tested without a
// `ReducerContext` (same reasoning as `collapse_eligibility`), and so the client can
// mirror it in client/src/commandCenter.ts to show a live match count before Apply.
//
// The client refuses to build an invalid query and `request_valid` refuses to run
// one, so a hand-crafted reducer call gains nothing.

const SUBJECT_PLANET: u8 = balance::SUBJECT_PLANET;
const SUBJECT_SUN: u8 = balance::SUBJECT_SUN;
const SUBJECT_BLACK_HOLE: u8 = balance::SUBJECT_BLACK_HOLE;

// Filter ops. Ids are wire format: never renumber, only append.
const F_PROBES_GT: u8 = balance::F_PROBES_GT;
const F_PROBES_LT: u8 = balance::F_PROBES_LT;
const F_IN_GALAXY: u8 = balance::F_IN_GALAXY;
const F_WITHIN_RADIUS: u8 = balance::F_WITHIN_RADIUS;
const F_LEVEL_GT: u8 = balance::F_LEVEL_GT;
const F_LEVEL_LT: u8 = balance::F_LEVEL_LT;
const F_LEVEL_EQ: u8 = balance::F_LEVEL_EQ;
const F_MAX_LEVEL: u8 = balance::F_MAX_LEVEL;
const F_NOT_MAX_LEVEL: u8 = balance::F_NOT_MAX_LEVEL;
const F_CAN_UPGRADE: u8 = balance::F_CAN_UPGRADE;
const F_HAS_UPGRADE_AUTO: u8 = balance::F_HAS_UPGRADE_AUTO;
const F_NO_UPGRADE_AUTO: u8 = balance::F_NO_UPGRADE_AUTO;
const F_NEAR_FRIENDLY_SUN: u8 = balance::F_NEAR_FRIENDLY_SUN;
const F_NOT_NEAR_FRIENDLY_SUN: u8 = balance::F_NOT_NEAR_FRIENDLY_SUN;
const F_HAS_ATTACK_AUTO: u8 = balance::F_HAS_ATTACK_AUTO;
const F_NO_ATTACK_AUTO: u8 = balance::F_NO_ATTACK_AUTO;
/// Planet: automation aims at another planet. Sun: relay aims at another sun.
const F_AUTO_TARGETS_SAME_TIER: u8 = balance::F_AUTO_TARGETS_SAME_TIER;
/// Planet: automation aims at a sun. Sun: relay aims at the black hole.
const F_AUTO_TARGETS_UPPER_TIER: u8 = balance::F_AUTO_TARGETS_UPPER_TIER;
const F_AUTO_THRESHOLD_GT: u8 = balance::F_AUTO_THRESHOLD_GT;
const F_AUTO_THRESHOLD_LT: u8 = balance::F_AUTO_THRESHOLD_LT;
/// Neither upgrade nor attack automation: the body's output is piling up unused.
const F_NO_AUTOMATION: u8 = balance::F_NO_AUTOMATION;
const F_UNDER_ATTACK: u8 = balance::F_UNDER_ATTACK;
const F_PLANETS_IN_RADIUS_GT: u8 = balance::F_PLANETS_IN_RADIUS_GT;
const F_OWNER_MINE: u8 = balance::F_OWNER_MINE;
const F_OWNER_NEUTRAL: u8 = balance::F_OWNER_NEUTRAL;
const F_OWNER_HOSTILE: u8 = balance::F_OWNER_HOSTILE;
const F_COLLAPSE_READY: u8 = balance::F_COLLAPSE_READY;
const F_SUN_CONTROL_GTE: u8 = balance::F_SUN_CONTROL_GTE;

// Action ops. Same wire-format rule.
const A_SET_UPGRADE_AUTO: u8 = balance::A_SET_UPGRADE_AUTO;
const A_CLEAR_UPGRADE_AUTO: u8 = balance::A_CLEAR_UPGRADE_AUTO;
const A_UPGRADE_ONCE: u8 = balance::A_UPGRADE_ONCE;
const A_UPGRADE_MAX: u8 = balance::A_UPGRADE_MAX;
const A_CLEAR_ATTACK_AUTO: u8 = balance::A_CLEAR_ATTACK_AUTO;
const A_RELAY_NEAREST_SUN: u8 = balance::A_RELAY_NEAREST_SUN;
const A_RELAY_PICKED_TARGET: u8 = balance::A_RELAY_PICKED_TARGET;
const A_SEND_NEAREST_SUN: u8 = balance::A_SEND_NEAREST_SUN;
const A_SEND_PICKED_TARGET: u8 = balance::A_SEND_PICKED_TARGET;
const A_SEND_NEAREST_NEUTRAL_PLANET: u8 = balance::A_SEND_NEAREST_NEUTRAL_PLANET;
const A_SEND_NEAREST_NEUTRAL_SUN: u8 = balance::A_SEND_NEAREST_NEUTRAL_SUN;
/// Nearest planet owned by a player named in the request. The only action that needs
/// an identity, which is why `run_command` takes one beside the request.
const A_SEND_NEAREST_PLAYER_PLANET: u8 = balance::A_SEND_NEAREST_PLAYER_PLANET;
const A_RELAY_BLACK_HOLE: u8 = balance::A_RELAY_BLACK_HOLE;
const A_RELAY_PICKED_SUN: u8 = balance::A_RELAY_PICKED_SUN;
const A_CLEAR_RELAY: u8 = balance::A_CLEAR_RELAY;
const A_SEND_BLACK_HOLE: u8 = balance::A_SEND_BLACK_HOLE;
const A_SEND_PICKED_SUN: u8 = balance::A_SEND_PICKED_SUN;
const A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN: u8 = balance::A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN;
/// Hands the matched set to the caller's map selection. Nothing to run here, but it needs
/// an op because `save_command_preset` stores the action a player picked, and this is the
/// one action every subject offers.
const A_SELECT_ON_MAP: u8 = balance::A_SELECT_ON_MAP;

/// What `BodyFacts.nearest_target` holds for an action. The field is a bare id with
/// no tier tag: only one action runs per request, so the action implies which table
/// the id belongs to. This also names the candidate set the slice has to collect.
const TARGET_KIND_NONE: u8 = 0;
const TARGET_KIND_FRIENDLY_SUN: u8 = 1;
const TARGET_KIND_NEUTRAL_SUN: u8 = 2;
const TARGET_KIND_NEUTRAL_PLANET: u8 = 3;
const TARGET_KIND_BLACK_HOLE: u8 = 4;
/// Planets owned by the request's `target_player`.
const TARGET_KIND_PLAYER_PLANET: u8 = 5;

/// Per-body outcome of an action, computed before anything is written. The panel
/// reports these as "N will change / M skipped", which is why a no-op and a
/// below-the-floor skip are distinguished rather than both being "no".
const OUTCOME_CHANGE: u8 = 0;
const OUTCOME_NOOP: u8 = 1;
const OUTCOME_UNDER_FLOOR: u8 = 2;

/// Ownership of a body relative to the caller. Only meaningful for the black-hole
/// subject, the one subject that can list bodies the caller does not own.
const OWNER_REL_MINE: u8 = 0;
const OWNER_REL_NEUTRAL: u8 = 1;
const OWNER_REL_HOSTILE: u8 = 2;

const COMMAND_MAX_FILTERS: usize = balance::COMMAND_MAX_FILTERS;
/// Percent operands for the "send N% of the garrison" actions.
const COMMAND_PERCENT_MIN: u32 = balance::COMMAND_PERCENT_MIN;
const COMMAND_PERCENT_MAX: u32 = balance::COMMAND_PERCENT_MAX;

/// Saved queries one player may keep.
const MAX_COMMAND_PRESETS: usize = balance::MAX_COMMAND_PRESETS;
const MAX_PRESET_NAME_LENGTH: usize = balance::MAX_PRESET_NAME_LENGTH;

#[derive(SpacetimeType, Clone, Debug, PartialEq)]
pub struct CommandFilter {
    /// One of the `F_*` constants.
    pub op: u8,
    /// Operands. Arity is fixed per op and checked by `request_valid`: 0 for flags,
    /// 1 for comparisons, 3 for `F_WITHIN_RADIUS` (x, y, distance).
    pub values: Vec<i64>,
}

#[derive(SpacetimeType, Clone, Debug, PartialEq)]
pub struct CommandRequest {
    /// One of the `SUBJECT_*` constants.
    pub subject: u8,
    pub filters: Vec<CommandFilter>,
    /// One of the `A_*` constants.
    pub action: u8,
    /// Automation threshold or send percentage, per `action_value_range`.
    pub action_value: u32,
    /// Body picked on the map for the `*_PICKED_*` actions; 0 otherwise.
    pub target_id: u64,
    /// Whether `target_id` names a sun. Ignored when the action needs no target.
    pub target_is_sun: bool,
}

/// Everything the evaluator can ask about one body, flattened so it needs no
/// `ReducerContext`. The expensive fields (`under_attack`, `near_friendly_sun`,
/// `nearby_planets`, `nearest_target`) are only filled in when the request
/// actually asks for them — see `facts_needs_*`.
/// Deliberately NOT `Default`: `payload_floor` defaulting to 0 would collapse every
/// send floor to `max(1)` and make the preview promise a launch the reducer refuses.
/// Without the derive the compiler lists every construction site, tests included.
#[derive(Clone, Debug)]
pub struct BodyFacts {
    pub id: u64,
    pub probes: u32,
    /// 0 for suns and black holes, which have no level.
    pub level: u32,
    pub galaxy_id: u64,
    pub x: i32,
    pub y: i32,
    /// Probes needed for the next level; 0 at max level.
    pub upgrade_cost: u32,
    /// Whether this planet is a meteorite, which bars every upgrade action on it.
    /// Always false for suns and black holes, which have no level to buy.
    pub meteorite: bool,
    pub has_upgrade_auto: bool,
    pub has_attack_auto: bool,
    pub auto_target_id: u64,
    /// Planet: the automation aims at a sun. Sun: the relay aims at a black hole.
    pub auto_targets_upper_tier: bool,
    pub auto_threshold: u32,
    pub near_friendly_sun: bool,
    pub under_attack: bool,
    /// One of the `OWNER_REL_*` constants.
    pub owner_rel: u8,
    /// Planets of the caller within `SUN_RADIUS` (sun subject only).
    pub nearby_planets: u32,
    /// Percent of this galaxy's suns held by the caller and their clan.
    pub sun_control_pct: u32,
    /// Whether this body currently satisfies the full collapse gate.
    pub collapse_ready: bool,
    /// Where this body's per-body targeting actions would aim: a planet's nearest
    /// friendly sun, or a sun's own galaxy black hole. 0 when there is none, which
    /// makes those actions a no-op rather than an error.
    pub nearest_target: u64,
    /// Smallest payload this body's send action is accepted at, already folding in the
    /// Conversion discount and the border toll. Produced by `payload_floor` — the same
    /// call `launch_*_as` gates on — so the preview cannot disagree with the launcher.
    /// 0 when the request sends nothing, `FLOOR_UNREACHABLE` when the target galaxy takes
    /// no launch at all.
    ///
    /// The floor arrives here pre-computed rather than as ingredients on purpose: with no
    /// unit cost and no border toll reachable from `BodyFacts`, `action_outcome`
    /// physically cannot re-derive a floor, which is how the two drifted apart before.
    pub payload_floor: u32,
    /// Lowest threshold this body's relay action is accepted at, from
    /// `relay_threshold_range`. 0 when the request sets no automation,
    /// `FLOOR_UNREACHABLE` when the target galaxy takes no relay at all.
    pub threshold_floor: u32,
}

/// The `payload_floor` / `threshold_floor` of a body whose target galaxy is unreachable.
///
/// Tested for by name in `send_outcome` and `relay_outcome` rather than left to the
/// ordinary `payload < floor` comparison: a body sitting on `u32::MAX` probes would
/// compare equal and slip through as a change the reducer then refuses.
const FLOOR_UNREACHABLE: u32 = u32::MAX;

/// Number of operands `op` takes, or `None` if `op` is not a filter.
fn filter_arity(op: u8) -> Option<usize> {
    match op {
        F_WITHIN_RADIUS => Some(3),
        F_PROBES_GT | F_PROBES_LT | F_IN_GALAXY | F_LEVEL_GT | F_LEVEL_LT | F_LEVEL_EQ
        | F_AUTO_THRESHOLD_GT | F_AUTO_THRESHOLD_LT | F_PLANETS_IN_RADIUS_GT
        | F_SUN_CONTROL_GTE => Some(1),
        F_MAX_LEVEL | F_NOT_MAX_LEVEL | F_CAN_UPGRADE | F_HAS_UPGRADE_AUTO
        | F_NO_UPGRADE_AUTO | F_NEAR_FRIENDLY_SUN | F_NOT_NEAR_FRIENDLY_SUN
        | F_HAS_ATTACK_AUTO | F_NO_ATTACK_AUTO | F_AUTO_TARGETS_SAME_TIER
        | F_AUTO_TARGETS_UPPER_TIER | F_NO_AUTOMATION | F_UNDER_ATTACK
        | F_OWNER_MINE | F_OWNER_NEUTRAL | F_OWNER_HOSTILE | F_COLLAPSE_READY => Some(0),
        _ => None,
    }
}

fn filter_allows_subject(op: u8, subject: u8) -> bool {
    match op {
        // Every subject has a garrison and lives in a galaxy at a position.
        F_PROBES_GT | F_PROBES_LT | F_IN_GALAXY | F_WITHIN_RADIUS => true,
        // Levels, upgrade automation and sun proximity are planet-only concepts.
        F_LEVEL_GT | F_LEVEL_LT | F_LEVEL_EQ | F_MAX_LEVEL | F_NOT_MAX_LEVEL
        | F_CAN_UPGRADE | F_HAS_UPGRADE_AUTO | F_NO_UPGRADE_AUTO
        | F_NEAR_FRIENDLY_SUN | F_NOT_NEAR_FRIENDLY_SUN
        | F_NO_AUTOMATION => subject == SUBJECT_PLANET,
        // Planets and suns both launch from automation and can be attacked.
        F_HAS_ATTACK_AUTO | F_NO_ATTACK_AUTO | F_AUTO_TARGETS_SAME_TIER
        | F_AUTO_TARGETS_UPPER_TIER | F_AUTO_THRESHOLD_GT | F_AUTO_THRESHOLD_LT
        | F_UNDER_ATTACK => subject == SUBJECT_PLANET || subject == SUBJECT_SUN,
        F_PLANETS_IN_RADIUS_GT => subject == SUBJECT_SUN,
        // The black hole is the only subject that lists bodies the caller may not own.
        F_OWNER_MINE | F_OWNER_NEUTRAL | F_OWNER_HOSTILE | F_COLLAPSE_READY
        | F_SUN_CONTROL_GTE => subject == SUBJECT_BLACK_HOLE,
        _ => false,
    }
}

/// Filters that cannot coexist because no body could satisfy both.
fn filters_conflict(a: u8, b: u8) -> bool {
    let pair = |x: u8, y: u8| (a == x && b == y) || (a == y && b == x);
    pair(F_HAS_UPGRADE_AUTO, F_NO_UPGRADE_AUTO)
        || pair(F_HAS_ATTACK_AUTO, F_NO_ATTACK_AUTO)
        || pair(F_NEAR_FRIENDLY_SUN, F_NOT_NEAR_FRIENDLY_SUN)
        || pair(F_MAX_LEVEL, F_NOT_MAX_LEVEL)
        || pair(F_AUTO_TARGETS_SAME_TIER, F_AUTO_TARGETS_UPPER_TIER)
        // A maxed planet has nothing to upgrade to, and cannot be below a level cap.
        || pair(F_MAX_LEVEL, F_CAN_UPGRADE)
        || pair(F_MAX_LEVEL, F_LEVEL_LT)
        // An exact level pins what the range filters would bound.
        || pair(F_LEVEL_EQ, F_LEVEL_GT)
        || pair(F_LEVEL_EQ, F_LEVEL_LT)
        // "No automation at all" contradicts requiring either kind.
        || pair(F_NO_AUTOMATION, F_HAS_UPGRADE_AUTO)
        || pair(F_NO_AUTOMATION, F_HAS_ATTACK_AUTO)
        // Ownership is exactly one of the three.
        || pair(F_OWNER_MINE, F_OWNER_NEUTRAL)
        || pair(F_OWNER_MINE, F_OWNER_HOSTILE)
        || pair(F_OWNER_NEUTRAL, F_OWNER_HOSTILE)
        // Only a black hole you own can be collapse-ready.
        || pair(F_COLLAPSE_READY, F_OWNER_NEUTRAL)
        || pair(F_COLLAPSE_READY, F_OWNER_HOSTILE)
}

/// A filter that only means something alongside another one. Asking about the
/// automation's target or threshold presumes the body has automation at all.
fn filter_requires(op: u8) -> Option<u8> {
    match op {
        F_AUTO_TARGETS_SAME_TIER | F_AUTO_TARGETS_UPPER_TIER
        | F_AUTO_THRESHOLD_GT | F_AUTO_THRESHOLD_LT => Some(F_HAS_ATTACK_AUTO),
        _ => None,
    }
}

/// CPU one body costs for this action. The total a command spends is this times the
/// number of bodies it actually changes, so the price scales with reach.
///
/// The tiers: a flag or a cleared automation is bookkeeping and costs 1. A relay writes
/// a standing order, so 2. A send launches probes now, so 5. Resolving an unclaimed
/// target is expansion, the strongest thing the panel does, and costs 30 for a planet
/// and 40 for a sun — 100 planets sending at unclaimed planets is exactly a full pool.
/// Aiming a whole empire at one player's planets is priced at double the unclaimed
/// planet, 60, so a full pool is 50 of them.
///
/// Must mirror `ACTION_CPU_COST` in client/src/commandCenter.ts; shared/fixtures/cpu-costs.json
/// fails the build if the two drift.
fn action_cpu_cost(action: u8) -> u32 {
    // An unknown op never reaches here: `action_allows_subject` rejects it first. Priced at
    // a full pool rather than free so a new action added without a price is unusable
    // instead of unlimited.
    balance::ACTION_CPU_COSTS
        .iter()
        .find(|(_, op, _)| *op == action)
        .map_or(CPU_MAX, |(_, _, cpu)| *cpu)
}

fn action_allows_subject(action: u8, subject: u8) -> bool {
    match action {
        A_SET_UPGRADE_AUTO | A_CLEAR_UPGRADE_AUTO | A_UPGRADE_ONCE | A_UPGRADE_MAX
        | A_CLEAR_ATTACK_AUTO | A_RELAY_NEAREST_SUN | A_RELAY_PICKED_TARGET
        | A_SEND_NEAREST_SUN | A_SEND_PICKED_TARGET | A_SEND_NEAREST_NEUTRAL_PLANET
        | A_SEND_NEAREST_NEUTRAL_SUN | A_SEND_NEAREST_PLAYER_PLANET => subject == SUBJECT_PLANET,
        A_RELAY_BLACK_HOLE | A_RELAY_PICKED_SUN | A_CLEAR_RELAY | A_SEND_BLACK_HOLE
        | A_SEND_PICKED_SUN | A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN => subject == SUBJECT_SUN,
        // Selecting is not a write, so every subject takes it. Black holes have no
        // bulk action beyond it: you hold a handful, and collapsing a galaxy stays a
        // deliberate per-galaxy click. `run_command` still refuses this op — it is
        // valid to store and to count, not to run.
        A_SELECT_ON_MAP => true,
        _ => false,
    }
}

/// Inclusive range `action_value` must fall in, or `None` if the action ignores it.
fn action_value_range(action: u8) -> Option<(u32, u32)> {
    // Derived from the pairing lookups rather than from its own list of actions, so a new
    // send or relay cannot be added without a pairing — it would fall through to `None`
    // and fail its own operand validation immediately instead of silently inheriting a
    // plausible range. `req` is synthesised because the range is per ACTION, not per body:
    // `request_valid` runs before a single row is read and cannot know a body's galaxy, so
    // it states the widest range any body could accept and `relay_outcome` narrows it
    // per body against `BodyFacts.threshold_floor`.
    let probe = CommandRequest {
        subject: SUBJECT_PLANET,
        filters: Vec::new(),
        action,
        action_value: 0,
        target_id: 0,
        // Both variants are consulted below; a picked target's real kind is unknown here.
        target_is_sun: false,
    };
    if request_launch_kind(&probe).is_some() {
        return Some((COMMAND_PERCENT_MIN, COMMAND_PERCENT_MAX));
    }
    // The widest threshold range any body could accept: the lowest floor and the highest
    // ceiling across both target kinds, in-galaxy (a border only ever raises the floor).
    // A_RELAY_PICKED_SUN is absent from the relay lookup's threshold-taking set on
    // purpose: sun→sun relays fire as soon as the garrison is non-empty, so
    // `set_sun_attack_automation` takes no threshold at all.
    if req_relay_takes_threshold(action) {
        let mut lo = u32::MAX;
        let mut hi = 0;
        for target_is_sun in [false, true] {
            if let Some(kind) = request_relay_kind(&CommandRequest { target_is_sun, ..probe.clone() }) {
                // In-galaxy, so never `None`: a toll of 0 is always crossable.
                if let Some((f, c)) = relay_threshold_range(kind, 0) {
                    lo = lo.min(f);
                    hi = hi.max(c);
                }
            }
        }
        return Some((lo, hi));
    }
    None
}

/// Whether the player picks this relay's threshold. A sun→sun relay does not — the setter
/// writes `relay_stored_threshold` itself — so its `action_value` is unconstrained.
fn req_relay_takes_threshold(action: u8) -> bool {
    !matches!(action, A_RELAY_PICKED_SUN)
        && matches!(action, A_RELAY_NEAREST_SUN | A_RELAY_PICKED_TARGET | A_RELAY_BLACK_HOLE)
}

/// What kind of map-picked target the action needs: 0 none, 1 a planet or a sun,
/// 2 a sun specifically.
fn action_target_requirement(action: u8) -> u8 {
    match action {
        A_RELAY_PICKED_TARGET | A_SEND_PICKED_TARGET => 1,
        A_RELAY_PICKED_SUN | A_SEND_PICKED_SUN => 2,
        _ => 0,
    }
}

/// Probes that would actually leave the body for a "send N%" action. Floors, so a
/// small garrison at a low percentage contributes nothing and is reported as skipped
/// rather than silently launching a zero-probe swarm (which the launch reducers reject).
fn payload_for(percent: u32, probes: u32) -> u32 {
    ((probes as u64 * percent as u64) / 100) as u32
}

/// Whether one filter holds for one body. Pure by construction: everything it needs
/// is already in `BodyFacts`.
fn filter_matches(f: &CommandFilter, b: &BodyFacts) -> bool {
    // Missing operands cannot match; `request_valid` rejects them long before here.
    let v0 = f.values.first().copied().unwrap_or(0);
    match f.op {
        F_PROBES_GT => (b.probes as i64) > v0,
        F_PROBES_LT => (b.probes as i64) < v0,
        F_IN_GALAXY => b.galaxy_id == v0 as u64,
        F_WITHIN_RADIUS => {
            let (x, y, d) = (v0, f.values[1], f.values[2]);
            let (dx, dy) = ((b.x as i64) - x, (b.y as i64) - y);
            dx * dx + dy * dy <= d * d
        }
        F_LEVEL_GT => (b.level as i64) > v0,
        F_LEVEL_LT => (b.level as i64) < v0,
        F_LEVEL_EQ => (b.level as i64) == v0,
        F_MAX_LEVEL => b.level >= MAX_LEVEL,
        F_NOT_MAX_LEVEL => b.level < MAX_LEVEL,
        F_CAN_UPGRADE => !b.meteorite && b.level < MAX_LEVEL && b.probes >= b.upgrade_cost,
        F_HAS_UPGRADE_AUTO => b.has_upgrade_auto,
        F_NO_UPGRADE_AUTO => !b.has_upgrade_auto,
        F_NEAR_FRIENDLY_SUN => b.near_friendly_sun,
        F_NOT_NEAR_FRIENDLY_SUN => !b.near_friendly_sun,
        F_HAS_ATTACK_AUTO => b.has_attack_auto,
        F_NO_ATTACK_AUTO => !b.has_attack_auto,
        F_AUTO_TARGETS_SAME_TIER => b.has_attack_auto && !b.auto_targets_upper_tier,
        F_AUTO_TARGETS_UPPER_TIER => b.has_attack_auto && b.auto_targets_upper_tier,
        F_AUTO_THRESHOLD_GT => b.has_attack_auto && (b.auto_threshold as i64) > v0,
        F_AUTO_THRESHOLD_LT => b.has_attack_auto && (b.auto_threshold as i64) < v0,
        F_NO_AUTOMATION => !b.has_upgrade_auto && !b.has_attack_auto,
        F_UNDER_ATTACK => b.under_attack,
        F_PLANETS_IN_RADIUS_GT => (b.nearby_planets as i64) > v0,
        F_OWNER_MINE => b.owner_rel == OWNER_REL_MINE,
        F_OWNER_NEUTRAL => b.owner_rel == OWNER_REL_NEUTRAL,
        F_OWNER_HOSTILE => b.owner_rel == OWNER_REL_HOSTILE,
        F_COLLAPSE_READY => b.collapse_ready,
        F_SUN_CONTROL_GTE => (b.sun_control_pct as i64) >= v0,
        _ => false,
    }
}

fn all_filters_match(filters: &[CommandFilter], b: &BodyFacts) -> bool {
    filters.iter().all(|f| filter_matches(f, b))
}

/// What applying `req`'s action to `b` would do, before anything is written.
/// Returns one of the `OUTCOME_*` constants.
/// Which pairing this request launches at, from this body's point of view. The lookup
/// that picks BOTH the floor and the reducer, so an action cannot be priced as one
/// pairing and executed as another. The picked-target actions resolve on `target_is_sun`.
fn request_launch_kind(req: &CommandRequest) -> Option<LaunchKind> {
    match req.action {
        A_SEND_NEAREST_SUN | A_SEND_NEAREST_NEUTRAL_SUN => Some(LaunchKind::PlanetSun),
        A_SEND_NEAREST_NEUTRAL_PLANET | A_SEND_NEAREST_PLAYER_PLANET => Some(LaunchKind::PlanetPlanet),
        A_SEND_PICKED_TARGET => Some(if req.target_is_sun {
            LaunchKind::PlanetSun
        } else {
            LaunchKind::PlanetPlanet
        }),
        A_SEND_BLACK_HOLE => Some(LaunchKind::SunBlackHole),
        A_SEND_PICKED_SUN | A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN => Some(LaunchKind::SunSun),
        _ => None,
    }
}

/// The automation counterpart of `request_launch_kind`.
fn request_relay_kind(req: &CommandRequest) -> Option<LaunchKind> {
    match req.action {
        A_RELAY_NEAREST_SUN => Some(LaunchKind::PlanetSun),
        A_RELAY_PICKED_TARGET => Some(if req.target_is_sun {
            LaunchKind::PlanetSun
        } else {
            LaunchKind::PlanetPlanet
        }),
        A_RELAY_BLACK_HOLE => Some(LaunchKind::SunBlackHole),
        A_RELAY_PICKED_SUN => Some(LaunchKind::SunSun),
        _ => None,
    }
}

/// Where this action aims from this body: the id picked on the map for the picked-target
/// actions, the body's own resolved candidate otherwise. 0 means nothing to aim at, which
/// every caller treats as a no-op rather than an error.
fn action_target_for(req: &CommandRequest, b: &BodyFacts) -> u64 {
    if action_target_requirement(req.action) != 0 {
        req.target_id
    } else {
        b.nearest_target
    }
}

/// What applying `req`'s action to `b` would do, before anything is written.
/// Returns one of the `OUTCOME_*` constants.
///
/// Holds no floor, no unit cost and no tier flag of its own: every number arrives on
/// `BodyFacts` from the same `launch_spec` calls the reducers gate on, and every tier
/// question is asked of `LaunchKind`. What is left is shape — is there a target, is it
/// me, is the row already what we would write.
fn action_outcome(req: &CommandRequest, b: &BodyFacts) -> u8 {
    let noop = |cond: bool| if cond { OUTCOME_CHANGE } else { OUTCOME_NOOP };
    match req.action {
        // Automation on a maxed planet is dropped by `reschedule_planet_automation`
        // as stale, so setting it there changes nothing. A meteorite refuses every
        // upgrade action, so a batch that sweeps one reports it as a no-op rather than
        // failing the slice on it.
        A_SET_UPGRADE_AUTO => noop(!b.meteorite && !b.has_upgrade_auto && b.level < MAX_LEVEL),
        A_CLEAR_UPGRADE_AUTO => noop(b.has_upgrade_auto),
        A_UPGRADE_ONCE | A_UPGRADE_MAX => {
            noop(!b.meteorite && b.level < MAX_LEVEL && b.probes >= b.upgrade_cost)
        }
        A_CLEAR_ATTACK_AUTO | A_CLEAR_RELAY => noop(b.has_attack_auto),
        // Every match is selected, by definition.
        A_SELECT_ON_MAP => OUTCOME_CHANGE,
        _ => match (request_launch_kind(req), request_relay_kind(req)) {
            (Some(kind), None) => send_outcome(req, b, kind),
            (None, Some(kind)) => relay_outcome(req, b, kind),
            _ => OUTCOME_NOOP,
        },
    }
}

/// A launch: does it have somewhere to go, and does the payload clear the floor the
/// launch reducer will gate on?
fn send_outcome(req: &CommandRequest, b: &BodyFacts, kind: LaunchKind) -> u8 {
    let target = action_target_for(req, b);
    // A galaxy with nothing left to aim at resolves to 0. That is a no-op, not an error:
    // the body simply has nowhere to expand.
    if target == 0 {
        return OUTCOME_NOOP;
    }
    // Sending at yourself is not a thing the launch reducers allow — but only a same-tier
    // pairing can express it, since the two tiers draw ids from different tables.
    if same_tier(kind) && target == b.id {
        return OUTCOME_NOOP;
    }
    if b.payload_floor == FLOOR_UNREACHABLE
        || payload_for(req.action_value, b.probes) < b.payload_floor.max(1)
    {
        OUTCOME_UNDER_FLOOR
    } else {
        OUTCOME_CHANGE
    }
}

/// An automation: same target questions, then the threshold the setter would actually
/// write against the range it enforces, then whether the row is already identical.
fn relay_outcome(req: &CommandRequest, b: &BodyFacts, kind: LaunchKind) -> u8 {
    let target = action_target_for(req, b);
    if target == 0 {
        return OUTCOME_NOOP;
    }
    // A body aimed at itself would relay into its own garrison forever.
    if same_tier(kind) && target == b.id {
        return OUTCOME_NOOP;
    }
    // `threshold_floor` is this body's `relay_threshold_range(kind, ..).0`, which is what a
    // sun→sun relay stores — so the two arguments below are the two the setter will use.
    let stored = relay_stored_threshold(kind, req.action_value, b.threshold_floor);
    if b.threshold_floor == FLOOR_UNREACHABLE || stored < b.threshold_floor {
        return OUTCOME_UNDER_FLOOR;
    }
    if b.has_attack_auto
        && b.auto_target_id == target
        && b.auto_targets_upper_tier == relay_targets_upper_tier(kind)
        && b.auto_threshold == stored
    {
        OUTCOME_NOOP
    } else {
        OUTCOME_CHANGE
    }
}

/// Reject any query the panel would refuse to build. Runs before a single row is
/// read, matching how the threshold reducers validate first.
/// Resolve the `target_player` argument that rides beside a request. An empty string
/// means "no player named", which is what every action but
/// `A_SEND_NEAREST_PLAYER_PLANET` must send.
fn parse_target_player(hex: &str) -> Result<Identity, String> {
    if hex.is_empty() {
        return Ok(Identity::ZERO);
    }
    parse_identity(hex)
}

/// Whether the action aims at a player named in the request rather than at a body.
fn action_needs_target_player(action: u8) -> bool {
    nearest_target_kind(action) == TARGET_KIND_PLAYER_PLANET
}

/// That the named player actually exists. Split out of `request_valid` because it is
/// the one check that needs a row lookup, and `request_valid` is kept pure so the whole
/// evaluator stays unit-testable without a `ReducerContext`.
fn target_player_exists(ctx: &ReducerContext, req: &CommandRequest, target_player: Identity) -> Result<(), String> {
    if action_needs_target_player(req.action)
        && ctx.db.player().identity().find(target_player).is_none()
    {
        return Err("Player not found".to_string());
    }
    Ok(())
}

fn request_valid(req: &CommandRequest, target_player: Identity) -> Result<(), String> {
    if req.subject > SUBJECT_BLACK_HOLE {
        return Err("Unknown subject".to_string());
    }
    if req.filters.len() > COMMAND_MAX_FILTERS {
        return Err(format!("At most {} filters", COMMAND_MAX_FILTERS));
    }

    for (i, f) in req.filters.iter().enumerate() {
        let arity = filter_arity(f.op).ok_or("Unknown filter")?;
        if f.values.len() != arity {
            return Err("Wrong number of filter operands".to_string());
        }
        if !filter_allows_subject(f.op, req.subject) {
            return Err("Filter does not apply to this subject".to_string());
        }
        if f.op == F_WITHIN_RADIUS && f.values[2] < 0 {
            return Err("Radius must not be negative".to_string());
        }
        for other in req.filters.iter().skip(i + 1) {
            if other.op == f.op {
                return Err("Duplicate filter".to_string());
            }
            if filters_conflict(f.op, other.op) {
                return Err("Contradictory filters".to_string());
            }
        }
        if let Some(required) = filter_requires(f.op) {
            if !req.filters.iter().any(|o| o.op == required) {
                return Err("Filter needs the automation filter alongside it".to_string());
            }
        }
    }

    // An impossible range is always a mistake: the panel disables Apply on one, so
    // reaching here means the request was hand-built.
    let value_of = |op: u8| req.filters.iter().find(|f| f.op == op).map(|f| f.values[0]);
    for (gt, lt) in [
        (F_PROBES_GT, F_PROBES_LT),
        (F_LEVEL_GT, F_LEVEL_LT),
        (F_AUTO_THRESHOLD_GT, F_AUTO_THRESHOLD_LT),
    ] {
        if let (Some(lo), Some(hi)) = (value_of(gt), value_of(lt)) {
            // `> lo` and `< hi` leaves nothing unless there is an integer between them.
            if lo + 1 >= hi {
                return Err("No body can match that range".to_string());
            }
        }
    }

    if !action_allows_subject(req.action, req.subject) {
        return Err("Action does not apply to this subject".to_string());
    }
    if let Some((min, max)) = action_value_range(req.action) {
        if req.action_value < min || req.action_value > max {
            return Err(format!("Value must be between {} and {}", min, max));
        }
    }
    match action_target_requirement(req.action) {
        0 => {}
        1 => {
            if req.target_id == 0 {
                return Err("Pick a target on the map".to_string());
            }
        }
        _ => {
            if req.target_id == 0 || !req.target_is_sun {
                return Err("Pick a sun on the map".to_string());
            }
        }
    }

    // The target player is checked both ways round: an action that needs one must name
    // a real player, and an action that does not must name nobody, so a stray argument
    // cannot ride along on a request that never reads it.
    if action_needs_target_player(req.action) {
        if target_player == Identity::ZERO {
            return Err("Choose a player".to_string());
        }
    } else if target_player != Identity::ZERO {
        return Err("That action takes no player".to_string());
    }
    Ok(())
}

/// Which candidate set the action resolves `nearest_target` against, and so which
/// one a slice has to collect. `TARGET_KIND_NONE` means the action ignores the field
/// and neither side pays for the scan.
fn nearest_target_kind(action: u8) -> u8 {
    match action {
        A_RELAY_NEAREST_SUN | A_SEND_NEAREST_SUN => TARGET_KIND_FRIENDLY_SUN,
        A_SEND_NEAREST_NEUTRAL_SUN | A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN => TARGET_KIND_NEUTRAL_SUN,
        A_SEND_NEAREST_NEUTRAL_PLANET => TARGET_KIND_NEUTRAL_PLANET,
        A_SEND_NEAREST_PLAYER_PLANET => TARGET_KIND_PLAYER_PLANET,
        A_RELAY_BLACK_HOLE | A_SEND_BLACK_HOLE => TARGET_KIND_BLACK_HOLE,
        _ => TARGET_KIND_NONE,
    }
}

fn request_needs_nearest_target(req: &CommandRequest) -> bool {
    nearest_target_kind(req.action) != TARGET_KIND_NONE
}

fn request_needs_under_attack(req: &CommandRequest) -> bool {
    req.filters.iter().any(|f| f.op == F_UNDER_ATTACK)
}

fn request_needs_nearby_planets(req: &CommandRequest) -> bool {
    req.filters.iter().any(|f| f.op == F_PLANETS_IN_RADIUS_GT)
}

// ── Running a command ─────────────────────────────────────────────────────────
//
// A command over a large empire cannot run in one transaction, so it runs in
// bounded slices: each pass examines at most `COMMAND_SCAN_LIMIT` bodies and
// changes at most `COMMAND_BATCH_SIZE` of them, then schedules a continuation from
// the last id it looked at. Filters are re-evaluated on resume rather than the id
// list being snapshotted, which is the same best-effort-at-processing-time
// behaviour `reschedule_planet_automation` already has.

/// Bodies mutated per transaction.
const COMMAND_BATCH_SIZE: u32 = balance::COMMAND_BATCH_SIZE;
/// Bodies examined per transaction, whether or not they match. Bounds the cost of
/// a very selective filter over a very large empire.
const COMMAND_SCAN_LIMIT: usize = 1000;
/// Delay before a continuation slice runs. Long enough to yield between
/// transactions, short enough that a command feels immediate.
const COMMAND_CONTINUATION_DELAY_MS: u64 = 50;

#[table(accessor = command_continuation_schedule, scheduled(process_command_continuation))]
pub struct CommandContinuationSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub owner_id: Identity,
    pub request: CommandRequest,
    /// Resume strictly above this body id.
    pub cursor: u64,
    pub matched_so_far: u32,
    pub changed_so_far: u32,
    pub skipped_so_far: u32,
    /// The player `A_SEND_NEAREST_PLAYER_PLANET` aims at; `Identity::ZERO` for every
    /// other action.
    ///
    /// A column of its own rather than a field on `CommandRequest`, because `request`
    /// is a column of this table: widening that struct changes an existing column's
    /// type, which SpacetimeDB refuses without a manual migration. A new last column
    /// with a default is the additive shape the automigration does accept, the same
    /// reasoning as `Planet.owner_key`.
    #[default(Identity::ZERO)]
    pub target_player: Identity,
}

/// One Command Center query the player saved under a name, so a sweep they run every
/// session can be rebuilt with one click instead of one filter at a time.
///
/// `target_player` sits beside `request` rather than inside it for the same reason it
/// does on `CommandContinuationSchedule`: `CommandRequest` is a column here too.
#[table(accessor = command_preset, public)]
pub struct CommandPreset {
    #[primary_key]
    #[auto_inc]
    pub preset_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    pub name: String,
    pub request: CommandRequest,
    /// The player a player-targeting action aims at; `Identity::ZERO` for every other
    /// action.
    pub target_player: Identity,
}

/// Trim a preset name and strip control characters, or `None` when nothing usable is
/// left. Control characters go for the same reason `log_detail` drops them: a name is
/// rendered straight into the panel, and one of them would shift the row around it.
fn sanitize_preset_name(name: &str) -> Option<String> {
    let cleaned: String = name.chars().filter(|c| !c.is_control()).collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.to_string())
}

#[derive(Clone, Copy, Default, Debug, PartialEq)]
struct CommandTally {
    matched: u32,
    changed: u32,
    skipped: u32,
}

impl CommandTally {
    fn add(&mut self, other: CommandTally) {
        self.matched += other.matched;
        self.changed += other.changed;
        self.skipped += other.skipped;
    }
}

/// Suns in `galaxy_id` owned by `owner` or one of their allies, as (id, x, y).
/// Collected once per galaxy per slice — a per-body scan would be quadratic.
fn friendly_suns_in_galaxy(ctx: &ReducerContext, owner: Identity, galaxy_id: u64) -> Vec<(u64, i32, i32)> {
    ctx.db.sun().galaxy_id().filter(galaxy_id)
        .filter(|s| match s.owner_id {
            Some(o) => o == owner || are_allied(ctx, o, owner),
            None => false,
        })
        .map(|s| (s.sun_id, s.position_x, s.position_y))
        .collect()
}

/// Unclaimed suns in `galaxy_id`, as (id, x, y). Same shape and the same
/// once-per-galaxy-per-slice caching as `friendly_suns_in_galaxy`. A galaxy holds on
/// the order of 150 suns (`SUN_MIN_SEPARATION` thins them), so the linear
/// `nearest_sun_id` over this list is cheap enough to keep.
fn neutral_suns_in_galaxy(ctx: &ReducerContext, galaxy_id: u64) -> Vec<(u64, i32, i32)> {
    ctx.db.sun().galaxy_id().filter(galaxy_id)
        .filter(|s| s.owner_id.is_none())
        .map(|s| (s.sun_id, s.position_x, s.position_y))
        .collect()
}

/// Cell size for `BodyGrid`, in grid units. A galaxy is 2 * GALAXY_RADIUS across, so
/// this is at most 32 x 32 cells.
const BODY_GRID_CELL: i32 = 16;

/// Bucketed nearest-body lookup over one galaxy's unclaimed planets. Unlike suns,
/// planets number in the tens of thousands per galaxy, so the linear scan
/// `nearest_sun_id` does would be O(bodies x planets) over a slice.
struct BodyGrid {
    cells: HashMap<(i32, i32), Vec<(u64, i32, i32)>>,
    empty: bool,
}

impl BodyGrid {
    fn build(items: impl Iterator<Item = (u64, i32, i32)>) -> Self {
        let mut cells: HashMap<(i32, i32), Vec<(u64, i32, i32)>> = HashMap::new();
        let mut empty = true;
        for item in items {
            empty = false;
            cells.entry(Self::key(item.1, item.2)).or_default().push(item);
        }
        BodyGrid { cells, empty }
    }

    fn key(x: i32, y: i32) -> (i32, i32) {
        (x.div_euclid(BODY_GRID_CELL), y.div_euclid(BODY_GRID_CELL))
    }

    /// Id of the body nearest (x, y), or 0 when the grid is empty. Ties go to the lowest
    /// id, as in `nearest_sun_id`, so the answer does not depend on which order the rings
    /// and buckets happened to be walked in.
    ///
    /// Rings expand outward from the query cell. A cell at ring `k` is at least
    /// `(k - 1) * BODY_GRID_CELL` away, so once a candidate at distance `d` is found
    /// the search only has to reach ring `ceil(d / BODY_GRID_CELL)` before it can
    /// stop. That makes this exact, not an approximation — and exact for the tie-break
    /// too: every ring that can hold a body at distance `d` is at most
    /// `floor(d / BODY_GRID_CELL) + 1`, which the stopping condition always passes.
    fn nearest(&self, x: i32, y: i32) -> u64 {
        self.nearest_excluding(x, y, 0)
    }

    /// `nearest`, skipping one id. Only the player-planet target kind needs it: when the
    /// chosen player is the caller, a planet's closest candidate is itself at distance 0,
    /// which would resolve every body to a target `launch_swarm` then refuses. Every other
    /// kind draws from a set the source body cannot be in.
    fn nearest_excluding(&self, x: i32, y: i32, exclude: u64) -> u64 {
        if self.empty { return 0; }
        let (cx, cy) = Self::key(x, y);
        // A galaxy spans 2 * GALAXY_RADIUS; past that there is nothing left to find.
        let max_ring = 2 * GALAXY_RADIUS / BODY_GRID_CELL + 2;
        let mut best: Option<(u64, i64)> = None;
        let mut ring = 0;
        loop {
            for (gx, gy) in Self::ring_cells(cx, cy, ring) {
                let Some(bucket) = self.cells.get(&(gx, gy)) else { continue };
                for &(id, bx, by) in bucket {
                    if id == exclude { continue; }
                    let (dx, dy) = ((bx - x) as i64, (by - y) as i64);
                    let d2 = dx * dx + dy * dy;
                    if best.map_or(true, |(bid, bd)| d2 < bd || (d2 == bd && id < bid)) {
                        best = Some((id, d2));
                    }
                }
            }
            if let Some((_, d2)) = best {
                // Stop once every remaining ring is further away than the best hit.
                let d = (d2 as f64).sqrt();
                let needed = (d / BODY_GRID_CELL as f64).ceil() as i32 + 1;
                if ring >= needed { break; }
            }
            ring += 1;
            if ring > max_ring { break; }
        }
        best.map_or(0, |(id, _)| id)
    }

    /// The cells exactly `ring` steps from (cx, cy) in Chebyshev distance: the square
    /// shell, not the filled square, so no cell is visited twice.
    fn ring_cells(cx: i32, cy: i32, ring: i32) -> Vec<(i32, i32)> {
        if ring == 0 { return vec![(cx, cy)]; }
        let mut out = Vec::new();
        for d in -ring..=ring {
            out.push((cx + d, cy - ring));
            out.push((cx + d, cy + ring));
        }
        for d in (-ring + 1)..ring {
            out.push((cx - ring, cy + d));
            out.push((cx + ring, cy + d));
        }
        out
    }
}

/// Unclaimed planets in `galaxy_id`, bucketed for nearest lookup.
fn neutral_planet_grid(ctx: &ReducerContext, galaxy_id: u64) -> BodyGrid {
    let meteorites = meteorite_planet_ids(ctx);
    BodyGrid::build(
        ctx.db.planet().galaxy_id().filter(galaxy_id)
            .filter(|p| p.owner_id.is_none() && !meteorites.contains(&p.planet_id))
            .map(|p| (p.planet_id, p.position_x, p.position_y)),
    )
}

/// Id of the sun nearest (x, y), or 0 for an empty list. Pure so the tie-break and
/// the empty case are testable.
///
/// Ties go to the LOWEST id, compared explicitly rather than left to whichever candidate
/// the loop reached first. `suns` arrives in whatever order its source produced —
/// `friendly_suns_in_galaxy` walks a btree index, the client mirror walks its local row
/// cache — so "first wins" made two equidistant suns resolve differently on the two sides,
/// and the Command Center's preview promised a target that Apply then did not use. It also
/// made a continuation slice free to change its mind mid-batch.
///
/// Mirrored client-side as `nearestSun` in client/src/commandCenterFacts.ts.
fn nearest_sun_id(suns: &[(u64, i32, i32)], x: i32, y: i32) -> u64 {
    let mut best: Option<(u64, i64)> = None;
    for &(id, sx, sy) in suns {
        let (dx, dy) = ((sx - x) as i64, (sy - y) as i64);
        let d2 = dx * dx + dy * dy;
        if best.map_or(true, |(bid, bd)| d2 < bd || (d2 == bd && id < bid)) {
            best = Some((id, d2));
        }
    }
    best.map_or(0, |(id, _)| id)
}

/// Per-galaxy candidate sets for `nearest_target`, collected at most once per galaxy
/// per slice — a per-body scan would be quadratic. Only one kind is ever needed per
/// request, since the request carries exactly one action.
struct CandidateCache {
    kind: u8,
    owner: Identity,
    /// The player `TARGET_KIND_PLAYER_PLANET` aims at; `Identity::ZERO` otherwise.
    target_player: Identity,
    suns: HashMap<u64, Vec<(u64, i32, i32)>>,
    planets: HashMap<u64, BodyGrid>,
    /// The target player's whole empire has been bucketed. Unlike the other kinds this
    /// is not per galaxy: one pass over their planets fills every galaxy at once, so a
    /// caller spread over three galaxies walks the target's empire once, not three times.
    player_planets_built: bool,
}

impl CandidateCache {
    fn new(kind: u8, owner: Identity, target_player: Identity) -> Self {
        CandidateCache {
            kind,
            owner,
            target_player,
            suns: HashMap::new(),
            planets: HashMap::new(),
            player_planets_built: false,
        }
    }

    /// Bucket every planet the target player owns, by galaxy. Enumerated through the
    /// `owner_key` index, so this walks one player's empire rather than a galaxy's tens
    /// of thousands of planets — the opposite trade from `neutral_planet_grid`, which
    /// has no owner to narrow by.
    fn build_player_planets(&mut self, ctx: &ReducerContext) {
        let mut by_galaxy: HashMap<u64, Vec<(u64, i32, i32)>> = HashMap::new();
        for p in ctx.db.planet().owner_key().filter(self.target_player) {
            by_galaxy.entry(p.galaxy_id).or_default().push((p.planet_id, p.position_x, p.position_y));
        }
        for (galaxy_id, items) in by_galaxy {
            self.planets.insert(galaxy_id, BodyGrid::build(items.into_iter()));
        }
        self.player_planets_built = true;
    }

    /// The nearest target for a body at (x, y) in `galaxy_id`, or 0 for none.
    /// `self_id` is the body doing the asking, which no target kind may return.
    /// Candidates never cross a galaxy border: a cross-galaxy launch loses
    /// CROSS_GALAXY_LOSS_PCT, so the nearest body in another galaxy is not the
    /// cheapest target even when it is the closest one.
    fn nearest(&mut self, ctx: &ReducerContext, galaxy_id: u64, x: i32, y: i32, self_id: u64) -> u64 {
        if self.kind == TARGET_KIND_PLAYER_PLANET {
            if !self.player_planets_built {
                self.build_player_planets(ctx);
            }
            // A galaxy the target player holds nothing in has no bucket at all, which is
            // the no-op case rather than an empty-grid one.
            return self.planets.get(&galaxy_id)
                .map_or(0, |grid| grid.nearest_excluding(x, y, self_id));
        }
        match self.kind {
            TARGET_KIND_FRIENDLY_SUN => {
                let owner = self.owner;
                let suns = self.suns.entry(galaxy_id)
                    .or_insert_with(|| friendly_suns_in_galaxy(ctx, owner, galaxy_id));
                nearest_sun_id(suns, x, y)
            }
            TARGET_KIND_NEUTRAL_SUN => {
                let suns = self.suns.entry(galaxy_id)
                    .or_insert_with(|| neutral_suns_in_galaxy(ctx, galaxy_id));
                nearest_sun_id(suns, x, y)
            }
            TARGET_KIND_NEUTRAL_PLANET => {
                let grid = self.planets.entry(galaxy_id)
                    .or_insert_with(|| neutral_planet_grid(ctx, galaxy_id));
                grid.nearest(x, y)
            }
            // A sun's black-hole target is its own galaxy, when one exists there.
            TARGET_KIND_BLACK_HOLE => {
                if ctx.db.black_hole().galaxy_id().find(galaxy_id).is_some() { galaxy_id } else { 0 }
            }
            _ => 0,
        }
    }
}

/// Whether a hostile swarm is currently inbound at this planet.
fn planet_under_attack(ctx: &ReducerContext, planet_id: u64, owner: Identity) -> bool {
    ctx.db.swarm().target_planet_id().filter(planet_id)
        .any(|s| s.target_sun_id == 0 && s.owner_id != owner && !are_allied(ctx, s.owner_id, owner))
}

/// Whether a hostile swarm is currently inbound at this sun, from either tier.
fn sun_under_attack(ctx: &ReducerContext, sun_id: u64, owner: Identity) -> bool {
    let hostile = |o: Identity| o != owner && !are_allied(ctx, o, owner);
    ctx.db.swarm().target_sun_id().filter(sun_id).any(|s| hostile(s.owner_id))
        // A sun-swarm row with this `target_sun_id` may be a black-hole swarm
        // carrying a galaxy id, so the flag has to be checked first.
        || ctx.db.sun_swarm().target_sun_id().filter(sun_id)
            .any(|s| !s.target_black_hole && hostile(s.owner_id))
}

/// A map-picked target, resolved once per slice rather than per body. Exactly one
/// of the two ids is non-zero. Coordinates are not carried: the launch reducers look
/// the target up themselves, so holding a stale copy here would only invite drift.
struct PickedTarget {
    planet_id: u64,
    sun_id: u64,
    /// Which galaxy it sits in, so each body can price the border toll against its own.
    /// Unlike coordinates this cannot drift — a body never changes galaxy.
    galaxy_id: u64,
}

fn resolve_picked_target(ctx: &ReducerContext, req: &CommandRequest) -> Option<PickedTarget> {
    if action_target_requirement(req.action) == 0 {
        return None;
    }
    if req.target_is_sun {
        let s = ctx.db.sun().sun_id().find(req.target_id)?;
        Some(PickedTarget { planet_id: 0, sun_id: s.sun_id, galaxy_id: s.galaxy_id })
    } else {
        let p = ctx.db.planet().planet_id().find(req.target_id)?;
        // `set_attack_automation` refuses a meteorite, so a relay pointed at one would
        // fail on every body in the empire. Resolve it as no target instead: the slice
        // then stops before it starts, the same as for a target that has vanished.
        // Sending at a meteorite is still fine — only the automation is barred.
        if req.action == A_RELAY_PICKED_TARGET
            && ctx.db.meteorite().planet_id().find(p.planet_id).is_some()
        {
            return None;
        }
        Some(PickedTarget { planet_id: p.planet_id, sun_id: 0, galaxy_id: p.galaxy_id })
    }
}

/// Apply one planet action to one already-matched planet. Reuses the ordinary
/// reducers' bodies wherever they are cheap, so validation and rescheduling stay in
/// exactly one place. The exception is upgrading: `upgrade_planet` ends with
/// `recount_planets`, which walks every planet the owner holds (plus the meteorite
/// table) and re-evaluates their quests, which would make a batch quadratic. An upgrade
/// changes no ownership, so the count cannot move and `do_upgrade_planet` is used
/// directly instead; the quest half of `recount_planets` is hoisted to once per slice at
/// the end of `run_command_slice`.
///
/// `owner` is passed in rather than resolved from `ctx.sender()`, and every call below
/// goes to a `*_as` variant for that reason. A continuation slice runs inside
/// `process_command_continuation`, a SCHEDULED reducer, where `ctx.sender()` is the
/// module's own identity — so the reducers' own `acting_identity(ctx)` would resolve to
/// an identity with no `player` row, every action would fail its ownership check, and
/// `run_command_slice` would silently count zero changes for every slice after the first.
fn apply_planet_action(
    ctx: &ReducerContext,
    owner: Identity,
    req: &CommandRequest,
    planet: Planet,
    probes: u32,
    new_tick: Timestamp,
    facts: &BodyFacts,
    picked: &Option<PickedTarget>,
) -> Result<(), String> {
    let planet_id = planet.planet_id;
    match req.action {
        A_SET_UPGRADE_AUTO => set_upgrade_automation_as(ctx, owner, planet_id),
        A_CLEAR_UPGRADE_AUTO => clear_upgrade_automation_as(ctx, owner, planet_id),
        A_CLEAR_ATTACK_AUTO => clear_attack_automation_as(ctx, owner, planet_id),
        A_UPGRADE_ONCE => {
            do_upgrade_planet(ctx, planet, probes, new_tick)?;
            reschedule_planet_automation(ctx, planet_id);
            Ok(())
        }
        A_UPGRADE_MAX => {
            // Each level costs more than the last, so this terminates at MAX_LEVEL
            // or as soon as the remaining probes fall short.
            let mut state = Some((planet, probes, new_tick));
            while let Some((p, have, tick)) = state.take() {
                if p.level >= MAX_LEVEL || have < upgrade_cost(p.level) {
                    break;
                }
                do_upgrade_planet(ctx, p, have, tick)?;
                state = ctx.db.planet().planet_id().find(planet_id)
                    .map(|n| (n.probe_count, n.last_update_tick, n))
                    .map(|(pc, lt, n)| (n, pc, lt));
            }
            reschedule_planet_automation(ctx, planet_id);
            Ok(())
        }
        A_RELAY_NEAREST_SUN => {
            set_planet_sun_attack_automation_as(ctx, owner, planet_id, facts.nearest_target, req.action_value)
        }
        A_RELAY_PICKED_TARGET => {
            let t = picked.as_ref().ok_or("Target not found")?;
            if t.sun_id != 0 {
                set_planet_sun_attack_automation_as(ctx, owner, planet_id, t.sun_id, req.action_value)
            } else {
                set_attack_automation_as(ctx, owner, planet_id, t.planet_id, req.action_value)
            }
        }
        A_SEND_NEAREST_SUN => {
            let payload = payload_for(req.action_value, probes);
            launch_swarm_at_sun_as(ctx, owner, planet_id, facts.nearest_target, payload)
        }
        A_SEND_PICKED_TARGET => {
            let t = picked.as_ref().ok_or("Target not found")?;
            let payload = payload_for(req.action_value, probes);
            if t.sun_id != 0 {
                launch_swarm_at_sun_as(ctx, owner, planet_id, t.sun_id, payload)
            } else {
                launch_swarm_as(ctx, owner, planet_id, t.planet_id, payload)
            }
        }
        // Both resolve a planet per body and launch the same way; only the candidate set
        // they were resolved against differs.
        A_SEND_NEAREST_NEUTRAL_PLANET | A_SEND_NEAREST_PLAYER_PLANET => {
            let payload = payload_for(req.action_value, probes);
            launch_swarm_as(ctx, owner, planet_id, facts.nearest_target, payload)
        }
        A_SEND_NEAREST_NEUTRAL_SUN => {
            let payload = payload_for(req.action_value, probes);
            launch_swarm_at_sun_as(ctx, owner, planet_id, facts.nearest_target, payload)
        }
        _ => Err("Action does not apply to planets".to_string()),
    }
}

/// The sun counterpart of `apply_planet_action`; `owner` is threaded for the same
/// reason. See there.
fn apply_sun_action(
    ctx: &ReducerContext,
    owner: Identity,
    req: &CommandRequest,
    sun: &Sun,
    facts: &BodyFacts,
    picked: &Option<PickedTarget>,
) -> Result<(), String> {
    let sun_id = sun.sun_id;
    match req.action {
        A_CLEAR_RELAY => clear_sun_attack_automation_as(ctx, owner, sun_id),
        A_RELAY_BLACK_HOLE => {
            set_sun_black_hole_attack_automation_as(ctx, owner, sun_id, facts.nearest_target, req.action_value)
        }
        A_RELAY_PICKED_SUN => {
            let t = picked.as_ref().ok_or("Target not found")?;
            set_sun_attack_automation_as(ctx, owner, sun_id, t.sun_id)
        }
        A_SEND_BLACK_HOLE => {
            let payload = payload_for(req.action_value, sun.probe_count);
            launch_sun_swarm_at_black_hole_as(ctx, owner, sun_id, facts.nearest_target, payload)
        }
        A_SEND_PICKED_SUN => {
            let t = picked.as_ref().ok_or("Target not found")?;
            let payload = payload_for(req.action_value, sun.probe_count);
            launch_sun_swarm_as(ctx, owner, sun_id, t.sun_id, payload)
        }
        A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN => {
            let payload = payload_for(req.action_value, sun.probe_count);
            launch_sun_swarm_as(ctx, owner, sun_id, facts.nearest_target, payload)
        }
        _ => Err("Action does not apply to suns".to_string()),
    }
}

/// Everything a slice resolves once, because none of it depends on the body being
/// examined. Threading it keeps `planet_facts` flat: the owner's Conversion level is a
/// per-slice constant, and looking it up per body would put an index scan in the loop.
struct SliceContext {
    needs: FactNeeds,
    /// The caller's Conversion level. The only tech that moves a launch floor.
    conversion_level: u32,
    /// The pairing this request launches at, and the one it automates at. At most one is
    /// ever `Some`; both are `None` for the upgrade and clear actions.
    launch: Option<LaunchKind>,
    relay: Option<LaunchKind>,
    /// Galaxy of the map-picked target, for the border toll. `None` when the action needs
    /// no picked target, or when that target has vanished.
    picked_galaxy: Option<u64>,
    /// The picked target galaxy's border toll, resolved once per slice. Read only for
    /// bodies OUTSIDE `picked_galaxy`; a body already in it pays nothing. The per-body
    /// targeting actions never cross a border (see `nearest_target`), so this is the only
    /// toll a slice can charge.
    picked_galaxy_toll: u32,
}

impl SliceContext {
    fn build(
        ctx: &ReducerContext,
        owner: Identity,
        req: &CommandRequest,
        picked_galaxy: Option<u64>,
    ) -> Self {
        SliceContext {
            needs: FactNeeds::of(req),
            conversion_level: get_player_upgrade_level(ctx, owner, 4), // 4 = Conversion
            launch: request_launch_kind(req),
            relay: request_relay_kind(req),
            picked_galaxy,
            // 0 stands in when there is no picked target; `floors` never reads it then.
            picked_galaxy_toll: picked_galaxy
                .and_then(|g| ctx.db.galaxy().galaxy_id().find(g))
                .map_or(0, |g| g.cross_loss_pct),
        }
    }

    /// The two floors for a body in `galaxy_id` with this friendly-sun proximity.
    fn floors(&self, galaxy_id: u64, near_friendly_sun: bool) -> (u32, u32) {
        let toll = match self.picked_galaxy {
            Some(g) if g != galaxy_id => self.picked_galaxy_toll,
            _ => 0,
        };
        body_floors(
            self.launch,
            self.relay,
            near_friendly_sun,
            self.conversion_level,
            toll,
        )
    }
}

/// `(payload_floor, threshold_floor)` for a body, from the request's pairings and the
/// body's own circumstances. Both come from `launch_spec`, so they are exactly the
/// numbers the launch reducer and the automation setter gate on.
///
/// An unreachable target galaxy comes back as `FLOOR_UNREACHABLE` rather than a fourth
/// state, because 0 is already taken here for "the request does not do this". The outcome
/// functions test for it by name, so the preview reports those bodies as skipped, which is
/// what the reducer will do with them.
///
/// Pure and free-standing so `mod tests` — which cannot build a `ReducerContext` — can
/// produce the same numbers a real slice would, instead of asserting against hand-written
/// floors the server might never generate.
fn body_floors(
    launch: Option<LaunchKind>,
    relay: Option<LaunchKind>,
    near_friendly_sun: bool,
    conversion_level: u32,
    loss_pct: u32,
) -> (u32, u32) {
    (
        launch.map_or(0, |k| {
            payload_floor(k, near_friendly_sun, conversion_level, loss_pct)
                .unwrap_or(FLOOR_UNREACHABLE)
        }),
        relay.map_or(0, |k| {
            relay_threshold_range(k, loss_pct).map_or(FLOOR_UNREACHABLE, |(lo, _)| lo)
        }),
    )
}

/// The opt-in facts a request actually reads, decided once per request so no body
/// pays for a spatial query nobody asked about. Mirrored by `factNeeds` client-side.
#[derive(Clone, Copy)]
struct FactNeeds {
    under_attack: bool,
    nearest_target: bool,
    nearby_planets: bool,
}

impl FactNeeds {
    fn of(req: &CommandRequest) -> Self {
        FactNeeds {
            under_attack: request_needs_under_attack(req),
            nearest_target: request_needs_nearest_target(req),
            nearby_planets: request_needs_nearby_planets(req),
        }
    }
}

/// Flatten one planet into the facts the evaluator reads, alongside the live probe
/// count and tick its action will need. Shared by `run_command_slice` and
/// `preview_command`, so the preview evaluates exactly what Apply would.
fn planet_facts(
    ctx: &ReducerContext,
    planet: &Planet,
    sender: Identity,
    slice: &SliceContext,
    cache: &mut CandidateCache,
) -> (BodyFacts, u32, Timestamp) {
    let id = planet.planet_id;
    // ONE spatial scan, feeding all three things that need it: the production interval,
    // the `near_friendly_sun` fact, and the Conversion-priced launch floor.
    let near_owner = planet_near_friendly_sun(ctx, planet);
    let (payload_floor, threshold_floor) = slice.floors(planet.galaxy_id, near_owner.is_some());
    let (interval, rate) = interval_and_rate_near(ctx, planet, near_owner);
    let (probes, new_tick) = apply_production_with_interval(planet, ctx.timestamp, interval, rate);
    let auto = ctx.db.attack_automation().source_planet_id().find(id);
    let facts = BodyFacts {
        id,
        probes,
        level: planet.level,
        galaxy_id: planet.galaxy_id,
        x: planet.position_x,
        y: planet.position_y,
        upgrade_cost: if planet.level >= MAX_LEVEL { 0 } else { upgrade_cost(planet.level) },
        // Unconditional, unlike the `FactNeeds` fields: this is one indexed lookup on a
        // table that holds at most METEORITE_MAX_PER_GALAXY rows per galaxy, and every
        // upgrade action reads it.
        meteorite: ctx.db.meteorite().planet_id().find(id).is_some(),
        has_upgrade_auto: ctx.db.upgrade_automation().planet_id().find(id).is_some(),
        has_attack_auto: auto.is_some(),
        auto_target_id: auto.as_ref().map_or(0, |a| {
            if a.target_sun_id != 0 { a.target_sun_id } else { a.target_planet_id }
        }),
        auto_targets_upper_tier: auto.as_ref().map_or(false, |a| a.target_sun_id != 0),
        auto_threshold: auto.as_ref().map_or(0, |a| a.threshold),
        near_friendly_sun: near_owner.is_some(),
        under_attack: slice.needs.under_attack && planet_under_attack(ctx, id, sender),
        owner_rel: OWNER_REL_MINE,
        nearby_planets: 0,
        sun_control_pct: 0,
        collapse_ready: false,
        nearest_target: if slice.needs.nearest_target {
            cache.nearest(ctx, planet.galaxy_id, planet.position_x, planet.position_y, id)
        } else {
            0
        },
        payload_floor,
        threshold_floor,
    };
    (facts, probes, new_tick)
}

/// The sun counterpart of `planet_facts`. A sun has no level and no upgrade, so those
/// fields are the tier-agnostic zeros `BodyFacts` documents.
fn sun_facts(
    ctx: &ReducerContext,
    sun: &Sun,
    sender: Identity,
    slice: &SliceContext,
    cache: &mut CandidateCache,
) -> BodyFacts {
    let id = sun.sun_id;
    // A sun launches super-probes it already holds, so nothing converts on the way out
    // and no Conversion discount applies — hence `near = false`, `conversion = 0`.
    let (payload_floor, threshold_floor) = slice.floors(sun.galaxy_id, false);
    let auto = ctx.db.sun_attack_automation().source_sun_id().find(id);
    BodyFacts {
        id,
        probes: sun.probe_count,
        level: 0,
        galaxy_id: sun.galaxy_id,
        x: sun.position_x,
        y: sun.position_y,
        upgrade_cost: 0,
        meteorite: false,
        has_upgrade_auto: false,
        has_attack_auto: auto.is_some(),
        auto_target_id: auto.as_ref().map_or(0, |a| a.target_sun_id),
        auto_targets_upper_tier: auto.as_ref().map_or(false, |a| a.target_black_hole),
        auto_threshold: auto.as_ref().map_or(0, |a| a.threshold),
        near_friendly_sun: false,
        under_attack: slice.needs.under_attack && sun_under_attack(ctx, id, sender),
        owner_rel: OWNER_REL_MINE,
        nearby_planets: if slice.needs.nearby_planets {
            planets_in_radius(ctx, sun.position_x, sun.position_y)
                .iter()
                .filter(|p| p.owner_id == Some(sender))
                .count() as u32
        } else {
            0
        },
        sun_control_pct: 0,
        collapse_ready: false,
        nearest_target: if slice.needs.nearest_target {
            cache.nearest(ctx, sun.galaxy_id, sun.position_x, sun.position_y, id)
        } else {
            0
        },
        payload_floor,
        threshold_floor,
    }
}

/// Ids of the caller's bodies for this subject, above `cursor`, in ascending order.
/// Auto-inc ids are not handed out in order, so sorting is what makes the cursor a real
/// resume point rather than an arbitrary one.
///
/// Goes through `owned_planet_ids` / `owned_sun_ids` rather than probing the `owner_key`
/// mirror directly, for the fallback they carry: `publish` and the `migration_update` call
/// in scripts/publish-*.sh are separate transactions with a live gap between them, and
/// inside that gap every pre-existing row still reads `Identity::ZERO` from the column
/// default. Probing the mirror there reports nobody as owning anything, so the Command
/// Center would find zero bodies for every player until the migration landed.
fn command_subject_ids(ctx: &ReducerContext, sender: Identity, subject: u8, cursor: u64) -> Vec<u64> {
    let mut ids: Vec<u64> = match subject {
        SUBJECT_PLANET => owned_planet_ids(ctx, sender).filter(|id| *id > cursor).collect(),
        SUBJECT_SUN => owned_sun_ids(ctx, sender).filter(|id| *id > cursor).collect(),
        // Black holes have no server-side action; the subject exists only so the
        // panel can filter and focus them client-side.
        _ => Vec::new(),
    };
    ids.sort_unstable();
    ids
}

/// Run one bounded slice. Returns the slice's tally and, when the subject is not
/// yet exhausted, the cursor to resume from.
fn run_command_slice(
    ctx: &ReducerContext,
    sender: Identity,
    req: &CommandRequest,
    target_player: Identity,
    cursor: u64,
) -> (CommandTally, Option<u64>) {
    let picked = resolve_picked_target(ctx, req);
    // A picked-target action whose target has since vanished changes nothing; stop
    // rather than walking the whole empire to fail on every body.
    if action_target_requirement(req.action) != 0 && picked.is_none() {
        return (CommandTally::default(), None);
    }
    let slice = SliceContext::build(ctx, sender, req, picked.as_ref().map(|p| p.galaxy_id));

    let ids = command_subject_ids(ctx, sender, req.subject, cursor);

    let mut cache = CandidateCache::new(nearest_target_kind(req.action), sender, target_player);
    let mut tally = CommandTally::default();
    // Bodies `action_outcome` said would change that the reducer then refused. Always
    // zero when the preview and the reducers agree, which is the whole point of pricing
    // both from `launch_spec` — so a non-zero count is a bug report, not a game event,
    // and it goes to the server log rather than the player's. Counted per slice and not
    // carried in `CommandTally`: persisting it would mean a column on
    // `command_continuation_schedule`, and the warning has already fired by then.
    let mut refused = 0u32;
    let mut examined = 0usize;
    let mut last = cursor;
    let mut exhausted = true;

    // CPU is charged per body that actually changes, not per body matched: an action that
    // finds a flag already set, or a send under the conversion floor, costs nothing. That
    // is what makes a repeat sweep free and keeps a player from paying for a body some
    // race refused. Accumulated across the slice and written once at the end — one
    // `update_private` per slice, not per body.
    //
    // `run_command` already priced the whole command and refused it if it did not fit, so
    // `budget` running out here means the pool moved underneath the batch: a continuation
    // overlapping a second command, or an empire past `COMMAND_PREVIEW_SCAN_LIMIT` whose
    // price was a lower bound. The command stops where it is rather than overdrawing.
    let unit_cost = action_cpu_cost(req.action);
    let mut budget = player_cpu(ctx, sender);
    let mut spent = 0u32;
    let mut out_of_cpu = false;

    for id in ids {
        if examined >= COMMAND_SCAN_LIMIT || tally.changed >= COMMAND_BATCH_SIZE {
            exhausted = false;
            break;
        }
        if unit_cost > budget {
            out_of_cpu = true;
            break;
        }
        examined += 1;
        last = id;

        if req.subject == SUBJECT_PLANET {
            let Some(planet) = ctx.db.planet().planet_id().find(id) else { continue };
            // A continuation runs in a later transaction, so ownership may have
            // flipped since the first slice.
            if planet.owner_id != Some(sender) { continue; }

            let (facts, probes, new_tick) = planet_facts(ctx, &planet, sender, &slice, &mut cache);

            if !all_filters_match(&req.filters, &facts) { continue; }
            tally.matched += 1;
            match action_outcome(req, &facts) {
                OUTCOME_CHANGE => {
                    // A body that fails its action (a race with an arriving swarm,
                    // say) is simply not counted as changed. One body must never
                    // abort the batch.
                    if apply_planet_action(ctx, sender, req, planet, probes, new_tick, &facts, &picked).is_ok() {
                        tally.changed += 1;
                        budget -= unit_cost;
                        spent += unit_cost;
                    } else {
                        refused += 1;
                    }
                }
                OUTCOME_UNDER_FLOOR => tally.skipped += 1,
                _ => {}
            }
        } else {
            let Some(sun) = ctx.db.sun().sun_id().find(id) else { continue };
            if sun.owner_id != Some(sender) { continue; }

            let facts = sun_facts(ctx, &sun, sender, &slice, &mut cache);

            if !all_filters_match(&req.filters, &facts) { continue; }
            tally.matched += 1;
            match action_outcome(req, &facts) {
                OUTCOME_CHANGE => {
                    if apply_sun_action(ctx, sender, req, &sun, &facts, &picked).is_ok() {
                        tally.changed += 1;
                        budget -= unit_cost;
                        spent += unit_cost;
                    } else {
                        refused += 1;
                    }
                }
                OUTCOME_UNDER_FLOOR => tally.skipped += 1,
                _ => {}
            }
        }
    }

    // An upgrade can satisfy QUEST_UPGRADE_PLANET, and `apply_planet_action` skips the
    // per-body `recount_planets` that would normally notice — that call is O(planets
    // owned) and paying it once per body would make a batch quadratic. Evaluating once
    // per SLICE credits the quest in the same transaction instead of leaving it for the
    // player's next reconnect. Unconditional rather than gated on the action, so the next
    // action that can satisfy a quest is covered without anyone remembering to add it;
    // `evaluate_quests` early-outs to a single index probe once all three are done.
    //
    // `write_planet_count` is deliberately not called: none of these actions changes
    // ownership, so the cached count cannot have moved.
    evaluate_quests(ctx, sender);

    spend_cpu(ctx, sender, spent);

    if refused > 0 {
        log::warn!(
            "run_command_slice: action {} previewed {} changes but {} were refused by the \
             reducer — action_outcome and the launch/automation gate disagree",
            req.action, tally.changed + refused, refused,
        );
    }

    // Out of CPU ends the command: reporting `None` for the cursor is what stops
    // `finish_or_continue` from queueing the rest, and the summary in the game log then
    // shows fewer changed than matched, which is how the player sees it stopped short.
    (tally, if exhausted || out_of_cpu { None } else { Some(last) })
}

/// Summary of a finished command, written to the game log so the player sees what a batch
/// actually did without watching the map.
///
/// The subject is passed through as a name rather than a noun: picking "planet" over
/// "planets" is the catalogue's job, and doing it here meant the module carried English
/// plural rules for one language.
fn command_summary(req: &CommandRequest, tally: CommandTally) -> String {
    let subject = match req.subject {
        SUBJECT_SUN => "sun",
        SUBJECT_BLACK_HOLE => "blackhole",
        _ => "planet",
    };
    let key = if tally.skipped > 0 { "log.commandSkipped" } else { "log.command" };
    let mut args = vec![
        subject.to_string(),
        tally.changed.to_string(),
        tally.matched.to_string(),
    ];
    if tally.skipped > 0 {
        args.push(tally.skipped.to_string());
    }
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    log_detail(key, &refs)
}

/// Queue the rest of a command, or log its summary when there is no rest.
fn finish_or_continue(
    ctx: &ReducerContext,
    sender: Identity,
    req: &CommandRequest,
    target_player: Identity,
    tally: CommandTally,
    next_cursor: Option<u64>,
) {
    match next_cursor {
        Some(cursor) => {
            ctx.db.command_continuation_schedule().insert(CommandContinuationSchedule {
                scheduled_id: 0,
                scheduled_at: ScheduleAt::Time(
                    ctx.timestamp + std::time::Duration::from_millis(COMMAND_CONTINUATION_DELAY_MS),
                ),
                owner_id: sender,
                request: req.clone(),
                cursor,
                matched_so_far: tally.matched,
                changed_so_far: tally.changed,
                skipped_so_far: tally.skipped,
                target_player,
            });
        }
        None => {
            insert_log(ctx, sender, LOG_TYPE_COMMAND, 0, 0, 0, command_summary(req, tally));
        }
    }
}

/// CPU the caller can spend right now, without materializing it.
fn player_cpu(ctx: &ReducerContext, sender: Identity) -> u32 {
    match effective_private(ctx, sender) {
        Some(pp) => cpu_available(pp.cpu, pp.cpu_tick_ms, timestamp_ms(ctx.timestamp)),
        None => 0,
    }
}

/// Take `cost` CPU off the caller. Regen is materialized in the same write, so the pool
/// and its tick never disagree. Saturating rather than checked: the callers have already
/// decided the spend is affordable, and a batch must not abort mid-slice over arithmetic.
fn spend_cpu(ctx: &ReducerContext, sender: Identity, cost: u32) {
    if cost == 0 {
        return;
    }
    let now_ms = timestamp_ms(ctx.timestamp);
    update_private(ctx, sender, |pp| {
        let (pool, tick) = apply_cpu_regen(pp.cpu, pp.cpu_tick_ms, now_ms);
        pp.cpu = pool.saturating_sub(cost);
        pp.cpu_tick_ms = tick;
    });
}

// ── Bulk actions ──────────────────────────────────────────────────────────────
//
// The map's multi-select applies one action to a whole box-selection. It used to do that
// by firing one reducer per body, which made an ordinary gesture indistinguishable from a
// script: a selection is uncapped, and the Command Center's "select the matches on the map"
// action can hand it thousands of bodies. These reducers take the selection in one call
// instead, so `allow_action` charges a gesture one token rather than one per planet.
//
// Every one of them loops over the same `*_as` helper the single-body reducer calls, so
// there is no second copy of any rule: ownership, thresholds, payload floors and the
// cross-galaxy toll are all checked exactly where they always were.
//
// A body that fails is SKIPPED and the loop continues. That is what N separate calls
// already did — one rejection never stopped the others — and it matters in practice
// because a box-select over a patch of map easily includes a meteorite or a planet that
// has drifted below its floor. Swallowing the error is safe because every `*_as` helper
// validates before it writes, so a rejected body leaves nothing half-applied. Propagating
// instead would roll back the whole gesture over one bad planet.

/// The four (source, target) pairings a bulk action can address, on the wire. Mirrors
/// `LaunchKind` and the client's four `AttackDescriptor.key` values; `bulk_launch_kind`
/// is the only place the mapping lives.
const BULK_KIND_PLANET_PLANET: u8 = balance::BULK_KIND_PLANET_PLANET;
const BULK_KIND_PLANET_SUN: u8 = balance::BULK_KIND_PLANET_SUN;
const BULK_KIND_SUN_SUN: u8 = balance::BULK_KIND_SUN_SUN;
const BULK_KIND_SUN_BLACK_HOLE: u8 = balance::BULK_KIND_SUN_BLACK_HOLE;

/// Resolve a wire pairing to the `LaunchKind` the rest of the module speaks.
fn bulk_launch_kind(kind: u8) -> Result<LaunchKind, String> {
    match kind {
        BULK_KIND_PLANET_PLANET => Ok(LaunchKind::PlanetPlanet),
        BULK_KIND_PLANET_SUN => Ok(LaunchKind::PlanetSun),
        BULK_KIND_SUN_SUN => Ok(LaunchKind::SunSun),
        BULK_KIND_SUN_BLACK_HOLE => Ok(LaunchKind::SunBlackHole),
        _ => Err("Unknown launch pairing".to_string()),
    }
}

/// One body of a bulk launch. Carries its own `probe_count` because the client already
/// computes a different payload per source (a percentage of that source's own stockpile,
/// filtered against that source's own floor), and re-deriving it here would be a second
/// implementation of `computeSendCount` to keep in step. It grants no authority a client
/// does not already have by making N single calls.
#[derive(SpacetimeType, Clone, Debug)]
pub struct BulkLaunch {
    pub source_id: u64,
    pub probe_count: u32,
}

/// Refuse a selection too large to apply in one transaction. `BULK_MAX_BODIES` is
/// `COMMAND_BATCH_SIZE`, the per-transaction write budget the Command Center already runs
/// at; the client chunks anything bigger into several calls.
fn bulk_len_valid(len: usize) -> Result<(), String> {
    if len == 0 {
        return Err("No bodies selected".to_string());
    }
    if len > BULK_MAX_BODIES {
        return Err(format!("Too many bodies in one call (max {})", BULK_MAX_BODIES));
    }
    Ok(())
}

/// Log what a bulk call skipped. One line per gesture, not per body: a 200-planet
/// selection where every planet is under its floor would otherwise be 200 log lines.
fn log_bulk_skips(reducer: &str, attempted: usize, skipped: usize, last_error: Option<String>) {
    if skipped == 0 {
        return;
    }
    log::info!(
        "{}: applied {} of {} bodies; last skip: {}",
        reducer,
        attempted - skipped,
        attempted,
        last_error.unwrap_or_default(),
    );
}

/// Launch from many sources at one target in a single call.
#[reducer]
pub fn launch_swarm_bulk(
    ctx: &ReducerContext,
    kind: u8,
    target_id: u64,
    launches: Vec<BulkLaunch>,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let kind = bulk_launch_kind(kind)?;
    bulk_len_valid(launches.len())?;

    let attempted = launches.len();
    let mut skipped = 0usize;
    let mut last_error = None;
    for l in launches {
        let result = match kind {
            LaunchKind::PlanetPlanet =>
                launch_swarm_as(ctx, sender, l.source_id, target_id, l.probe_count),
            LaunchKind::PlanetSun =>
                launch_swarm_at_sun_as(ctx, sender, l.source_id, target_id, l.probe_count),
            LaunchKind::SunSun =>
                launch_sun_swarm_as(ctx, sender, l.source_id, target_id, l.probe_count),
            LaunchKind::SunBlackHole =>
                launch_sun_swarm_at_black_hole_as(ctx, sender, l.source_id, target_id, l.probe_count),
        };
        if let Err(e) = result {
            skipped += 1;
            last_error = Some(e);
        }
    }
    log_bulk_skips("launch_swarm_bulk", attempted, skipped, last_error);
    Ok(())
}

/// Point many sources' attack automation at one target in a single call.
///
/// `threshold` is ignored for sun→sun, which fires as soon as its garrison is non-empty —
/// the same asymmetry `set_sun_attack_automation` already has.
#[reducer]
pub fn set_relay_bulk(
    ctx: &ReducerContext,
    kind: u8,
    target_id: u64,
    source_ids: Vec<u64>,
    threshold: u32,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let kind = bulk_launch_kind(kind)?;
    bulk_len_valid(source_ids.len())?;

    let attempted = source_ids.len();
    let mut skipped = 0usize;
    let mut last_error = None;
    for source_id in source_ids {
        let result = match kind {
            LaunchKind::PlanetPlanet =>
                set_attack_automation_as(ctx, sender, source_id, target_id, threshold),
            LaunchKind::PlanetSun =>
                set_planet_sun_attack_automation_as(ctx, sender, source_id, target_id, threshold),
            LaunchKind::SunSun =>
                set_sun_attack_automation_as(ctx, sender, source_id, target_id),
            LaunchKind::SunBlackHole =>
                set_sun_black_hole_attack_automation_as(ctx, sender, source_id, target_id, threshold),
        };
        if let Err(e) = result {
            skipped += 1;
            last_error = Some(e);
        }
    }
    log_bulk_skips("set_relay_bulk", attempted, skipped, last_error);
    Ok(())
}

/// Clear the attack automation on many sources in a single call. Only the source half of
/// `kind` is read: clearing does not care what the automation used to point at.
#[reducer]
pub fn clear_relay_bulk(
    ctx: &ReducerContext,
    kind: u8,
    source_ids: Vec<u64>,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let kind = bulk_launch_kind(kind)?;
    bulk_len_valid(source_ids.len())?;

    let attempted = source_ids.len();
    let mut skipped = 0usize;
    let mut last_error = None;
    for source_id in source_ids {
        let result = match kind {
            LaunchKind::PlanetPlanet | LaunchKind::PlanetSun =>
                clear_attack_automation_as(ctx, sender, source_id),
            LaunchKind::SunSun | LaunchKind::SunBlackHole =>
                clear_sun_attack_automation_as(ctx, sender, source_id),
        };
        if let Err(e) = result {
            skipped += 1;
            last_error = Some(e);
        }
    }
    log_bulk_skips("clear_relay_bulk", attempted, skipped, last_error);
    Ok(())
}

/// Upgrade many planets once each, in a single call.
#[reducer]
pub fn upgrade_planets_bulk(ctx: &ReducerContext, planet_ids: Vec<u64>) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    bulk_len_valid(planet_ids.len())?;

    let attempted = planet_ids.len();
    let mut skipped = 0usize;
    let mut last_error = None;
    for planet_id in planet_ids {
        if let Err(e) = upgrade_planet_as(ctx, sender, planet_id) {
            skipped += 1;
            last_error = Some(e);
        }
    }
    log_bulk_skips("upgrade_planets_bulk", attempted, skipped, last_error);
    Ok(())
}

/// Set or clear upgrade automation on many planets in a single call.
#[reducer]
pub fn set_upgrade_automation_bulk(
    ctx: &ReducerContext,
    planet_ids: Vec<u64>,
    enable: bool,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    bulk_len_valid(planet_ids.len())?;

    let attempted = planet_ids.len();
    let mut skipped = 0usize;
    let mut last_error = None;
    for planet_id in planet_ids {
        let result = if enable {
            set_upgrade_automation_as(ctx, sender, planet_id)
        } else {
            clear_upgrade_automation_as(ctx, sender, planet_id)
        };
        if let Err(e) = result {
            skipped += 1;
            last_error = Some(e);
        }
    }
    log_bulk_skips("set_upgrade_automation_bulk", attempted, skipped, last_error);
    Ok(())
}

/// Apply one Command Center query to every body of the caller's that matches it.
#[reducer]
pub fn run_command(
    ctx: &ReducerContext,
    req: CommandRequest,
    // Beside the request rather than inside it: `CommandRequest` is a column of
    // `command_continuation_schedule`, and widening it would need a manual migration.
    // Empty for every action that does not name a player. Hex string, matching
    // `invite_to_clan` and the other player-targeting reducers.
    target_player_hex: String,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    require_feature(ctx, sender, FEATURE_COMMAND_CENTER)?;
    let target_player = parse_target_player(&target_player_hex)?;
    request_valid(&req, target_player)?;
    target_player_exists(ctx, &req, target_player)?;
    // The one op `request_valid` accepts that has nothing to run: the selection lives in
    // the caller's browser. It is accepted there so a preset can hold it, and refused
    // here so nothing pretends to have swept an empire.
    if req.action == A_SELECT_ON_MAP {
        return Err("Selecting on the map happens in your browser".to_string());
    }

    // Price the whole command before running any of it. A batch that ran until the pool
    // dried up would leave an empire half-swept, and for a send that means probes already
    // in flight from an arbitrary prefix of it — so a command the player cannot pay for
    // runs none of it and says so.
    //
    // `count_command` truncates over `COMMAND_PREVIEW_SCAN_LIMIT` bodies, which makes the
    // price a lower bound for empires past that size. Gating on the lower bound is
    // deliberate: the alternative is refusing the largest empires outright. The running
    // check in `run_command_slice` stops the tail if it outruns the pool.
    let unit_cost = action_cpu_cost(req.action);
    let available = player_cpu(ctx, sender);
    // One change past what the pool covers is enough to refuse; counting further would
    // only produce a bigger number for the same answer.
    let cap = available / unit_cost.max(1) + 1;
    let (projected, _truncated) = count_command(ctx, sender, &req, target_player, Some(cap));
    let cost = unit_cost.saturating_mul(projected.changed);
    if cost > available {
        return Err(format!("Not enough CPU: {} needed, {} available", cost, available));
    }

    let (tally, next_cursor) = run_command_slice(ctx, sender, &req, target_player, 0);
    finish_or_continue(ctx, sender, &req, target_player, tally, next_cursor);
    touch_active(ctx, sender);
    Ok(())
}

/// Save the caller's current query under a name, overwriting a preset of the same name.
///
/// The request goes through `request_valid`, the same gate `run_command` uses, so a saved
/// preset is always a query that could be applied. That includes the target checks: an
/// action that picks a target on the map has to have one picked before it can be saved.
/// The one exception is `A_SELECT_ON_MAP`, which is stored but never run.
#[reducer]
pub fn save_command_preset(
    ctx: &ReducerContext,
    name: String,
    req: CommandRequest,
    target_player_hex: String,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    require_feature(ctx, sender, FEATURE_COMMAND_CENTER)?;
    let target_player = parse_target_player(&target_player_hex)?;
    request_valid(&req, target_player)?;
    target_player_exists(ctx, &req, target_player)?;

    let name = sanitize_preset_name(&name).ok_or("Name cannot be empty")?;
    if name.chars().count() > MAX_PRESET_NAME_LENGTH {
        return Err(format!("Name must be at most {} characters", MAX_PRESET_NAME_LENGTH));
    }

    // Same name, same preset. Overwriting is what a player editing a saved sweep expects,
    // and it keeps the name the handle rather than making them delete before re-saving.
    let name_lower = name.to_lowercase();
    let existing = ctx.db.command_preset().owner_id().filter(sender)
        .find(|p| p.name.to_lowercase() == name_lower);
    if let Some(existing) = existing {
        ctx.db.command_preset().preset_id().update(CommandPreset {
            name,
            request: req,
            target_player,
            ..existing
        });
        return Ok(());
    }

    if ctx.db.command_preset().owner_id().filter(sender).count() >= MAX_COMMAND_PRESETS {
        return Err(format!("At most {} presets", MAX_COMMAND_PRESETS));
    }
    ctx.db.command_preset().insert(CommandPreset {
        preset_id: 0,
        owner_id: sender,
        name,
        request: req,
        target_player,
    });
    Ok(())
}

/// Delete one of the caller's presets.
///
/// No `require_feature`: a player whose rent has lapsed must still be able to clear out
/// what they saved while it ran.
#[reducer]
pub fn delete_command_preset(ctx: &ReducerContext, preset_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let preset = ctx.db.command_preset().preset_id().find(preset_id)
        .ok_or("Preset not found")?;
    if preset.owner_id != sender {
        return Err("Not your preset".to_string());
    }
    ctx.db.command_preset().preset_id().delete(preset_id);
    Ok(())
}

/// What `run_command` would do, without doing it.
#[derive(SpacetimeType, Clone, Debug, PartialEq)]
pub struct CommandPreview {
    pub matched: u32,
    pub changed: u32,
    pub skipped: u32,
    /// The walk stopped at `COMMAND_PREVIEW_SCAN_LIMIT`, so the counts are a lower
    /// bound rather than a total.
    pub truncated: bool,
}

/// Bodies a preview examines before it gives up and reports a lower bound. Higher
/// than `COMMAND_SCAN_LIMIT` because a preview writes nothing and wants the whole
/// total, but still bounded: this runs inside one transaction.
const COMMAND_PREVIEW_SCAN_LIMIT: usize = balance::COMMAND_PREVIEW_SCAN_LIMIT;

/// What a Command Center query would do, without doing it, and whether the walk was cut
/// short at `COMMAND_PREVIEW_SCAN_LIMIT` (in which case the counts are a lower bound).
///
/// Two callers: the panel's preview, and the CPU gate in `run_command`, which needs the
/// price of the whole command before it applies any of it. It walks the same bodies
/// through the same `planet_facts` / `sun_facts`, `all_filters_match` and `action_outcome`
/// that `run_command_slice` uses, so both answers are the server's own rather than a
/// second implementation of it. Writes nothing.
///
/// `stop_after_changed` cuts the walk short once that many changes are counted. The gate
/// only needs to know whether the price clears the pool, not what it would have been, and
/// this is what keeps a player hammering Apply on an unaffordable command from paying for
/// a `COMMAND_PREVIEW_SCAN_LIMIT` walk every time. The preview passes `None`.
fn count_command(
    ctx: &ReducerContext,
    sender: Identity,
    req: &CommandRequest,
    target_player: Identity,
    stop_after_changed: Option<u32>,
) -> (CommandTally, bool) {
    // A picked-target action whose target has vanished would change nothing.
    let picked = resolve_picked_target(ctx, req);
    if action_target_requirement(req.action) != 0 && picked.is_none() {
        return (CommandTally::default(), false);
    }
    let slice = SliceContext::build(ctx, sender, req, picked.as_ref().map(|p| p.galaxy_id));

    let mut cache = CandidateCache::new(nearest_target_kind(req.action), sender, target_player);
    let mut tally = CommandTally::default();
    let mut examined = 0usize;
    let mut truncated = false;

    for id in command_subject_ids(ctx, sender, req.subject, 0) {
        if examined >= COMMAND_PREVIEW_SCAN_LIMIT {
            truncated = true;
            break;
        }
        if stop_after_changed.is_some_and(|cap| tally.changed >= cap) {
            truncated = true;
            break;
        }
        examined += 1;

        let facts = if req.subject == SUBJECT_PLANET {
            let Some(planet) = ctx.db.planet().planet_id().find(id) else { continue };
            if planet.owner_id != Some(sender) { continue; }
            planet_facts(ctx, &planet, sender, &slice, &mut cache).0
        } else {
            let Some(sun) = ctx.db.sun().sun_id().find(id) else { continue };
            if sun.owner_id != Some(sender) { continue; }
            sun_facts(ctx, &sun, sender, &slice, &mut cache)
        };

        if !all_filters_match(&req.filters, &facts) { continue; }
        tally.matched += 1;
        match action_outcome(req, &facts) {
            OUTCOME_CHANGE => tally.changed += 1,
            OUTCOME_UNDER_FLOOR => tally.skipped += 1,
            _ => {}
        }
    }

    (tally, truncated)
}

/// Count what a Command Center query would do, so the panel can show exact numbers
/// for actions it cannot evaluate itself. A planet's nearest unclaimed neighbour is
/// the case that forces this: the client only subscribes to its own bodies, so it has
/// no unclaimed ones to measure against.
///
/// This is a procedure rather than a reducer because only a procedure can return a
/// value to the caller. It reads and writes nothing, but `with_tx` is how a procedure
/// gets database access at all.
///
/// Deliberately NOT behind `require_feature`: the panel is explorable without renting it,
/// so a player can build a query, read real counts and see what a command would cost
/// before paying for the ability to press Apply. `run_command` is where the rent is
/// enforced. The walk is bounded and covers only the caller's own bodies, so what this
/// opens up is a read-only count of things the caller already owns.
#[spacetimedb::procedure]
fn preview_command(
    ctx: &mut spacetimedb::ProcedureContext,
    req: CommandRequest,
    target_player_hex: String,
) -> CommandPreview {
    let sender = ctx.sender();
    ctx.with_tx(|ctx| {
        // A procedure's panic message goes back to the caller, which is the only way
        // to signal failure from a procedure that returns a plain value.
        // `acting_identity` reads it off a ReducerContext; inside a procedure the
        // sender has to be carried in and resolved the same way.
        let sender = primary_identity(ctx, sender);
        let target_player = match parse_target_player(&target_player_hex)
            .and_then(|p| request_valid(&req, p).and(target_player_exists(ctx, &req, p)).map(|_| p))
        {
            Ok(p) => p,
            Err(e) => panic!("{}", e),
        };

        let (tally, truncated) = count_command(ctx, sender, &req, target_player, None);
        CommandPreview {
            matched: tally.matched,
            changed: tally.changed,
            skipped: tally.skipped,
            truncated,
        }
    })
}

#[reducer]
fn process_command_continuation(ctx: &ReducerContext, job: CommandContinuationSchedule) {
    if !is_scheduler(ctx, "process_command_continuation") { return; }
    // The subscription is re-checked on every slice: letting a lapsed subscription
    // finish a queued batch would make the expiry meaningless for large empires.
    if require_feature(ctx, job.owner_id, FEATURE_COMMAND_CENTER).is_err() {
        return;
    }
    let mut tally = CommandTally {
        matched: job.matched_so_far,
        changed: job.changed_so_far,
        skipped: job.skipped_so_far,
    };
    let (slice, next_cursor) =
        run_command_slice(ctx, job.owner_id, &job.request, job.target_player, job.cursor);
    tally.add(slice);
    finish_or_continue(ctx, job.owner_id, &job.request, job.target_player, tally, next_cursor);
}

#[reducer]
pub fn set_email_unsubscribed(ctx: &ReducerContext, identity_hex: String, unsubscribed: bool) -> Result<(), String> {
    let sender = ctx.sender();
    let actor = acting_identity(ctx);

    // Determine target: service can unsubscribe any player, players can only unsubscribe themselves
    let target = if let Some(service) = ctx.db.service_config().key().find(&"service".to_string()) {
        if service.service_identity == sender {
            parse_identity(&identity_hex)?
        } else {
            actor
        }
    } else {
        actor
    };

    if ctx.db.player().identity().find(target).is_none() {
        return Err("Player not found".to_string());
    }
    update_private(ctx, target, |pp| pp.email_unsubscribed = unsubscribed);
    Ok(())
}

// ── Clan Reducers ─────────────────────────────────────────────────────────────

#[reducer]
pub fn create_clan(ctx: &ReducerContext, name: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    // Validate name
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Clan name cannot be empty".to_string());
    }
    if trimmed.len() > MAX_CLAN_NAME_LENGTH {
        return Err(format!("Clan name must be at most {} characters", MAX_CLAN_NAME_LENGTH));
    }

    // Check uniqueness (case-insensitive)
    let name_lower = trimmed.to_lowercase();
    if ctx.db.clan().name_lower().filter(&name_lower).next().is_some() {
        return Err("A clan with that name already exists".to_string());
    }

    // Check player is not already in a clan
    if ctx.db.clan_member().player_id().filter(sender).next().is_some() {
        return Err("You are already in a clan".to_string());
    }

    // Create clan
    let clan = ctx.db.clan().insert(Clan {
        clan_id: 0,
        name: trimmed,
        name_lower,
        leader: sender,
        timestamp: ctx.timestamp,
    });

    // Add founder as member (owner is tracked via Clan.leader)
    ctx.db.clan_member().insert(ClanMember {
        member_id: 0,
        clan_id: clan.clan_id,
        player_id: sender,
        timestamp: ctx.timestamp,
        role: CLAN_ROLE_MEMBER,
    });

    touch_active(ctx, sender);
    Ok(())
}

/// Returns true if `sender` is the owner (`Clan.leader`) or an elected leader
/// (member with `role == CLAN_ROLE_LEADER`) of the given clan.
fn is_clan_manager(ctx: &ReducerContext, clan_id: u64, sender: Identity) -> bool {
    if let Some(clan) = ctx.db.clan().clan_id().find(clan_id) {
        if clan.leader == sender {
            return true;
        }
    }
    if let Some(member) = ctx.db.clan_member().player_id().filter(sender).next() {
        if member.clan_id == clan_id && member.role == CLAN_ROLE_LEADER {
            return true;
        }
    }
    false
}

#[reducer]
pub fn invite_to_clan(ctx: &ReducerContext, target_hex: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let target = parse_identity(&target_hex)?;

    if sender == target {
        return Err("Cannot invite yourself".to_string());
    }

    let _target_player = ctx.db.player().identity().find(target)
        .ok_or("Target player not found")?;

    // Sender must be in a clan and be the owner or a leader
    let membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(membership.clan_id)
        .ok_or("Clan not found")?;
    if !is_clan_manager(ctx, clan.clan_id, sender) {
        return Err("Only clan leaders can invite players".to_string());
    }

    // Target must not already be in a clan
    if ctx.db.clan_member().player_id().filter(target).next().is_some() {
        return Err("Target player is already in a clan".to_string());
    }

    // Check clan is not full
    let member_count = ctx.db.clan_member().clan_id().filter(clan.clan_id).count();
    if member_count >= MAX_CLAN_MEMBERS {
        return Err(format!("Clan is full (max {} members)", MAX_CLAN_MEMBERS));
    }

    // Check if invite already pending
    if ctx.db.clan_invite().to_player().filter(target)
        .any(|inv| inv.clan_id == clan.clan_id)
    {
        return Err("Invite already pending for this player".to_string());
    }

    ctx.db.clan_invite().insert(ClanInvite {
        invite_id: 0,
        clan_id: clan.clan_id,
        to_player: target,
        from_player: sender,
        timestamp: ctx.timestamp,
    });

    // Log for the target player
    let sender_name = username_for_identity(ctx, sender);
    insert_log(
        ctx, target, LOG_TYPE_CLAN_INVITE,
        0, _target_player.home_x, _target_player.home_y,
        log_detail("log.clanInvite", &[&clan.name, &sender_name]),
    );

    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn accept_clan_invite(ctx: &ReducerContext, invite_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let invite = ctx.db.clan_invite().invite_id().find(invite_id)
        .ok_or("Clan invite not found")?;
    if invite.to_player != sender {
        return Err("Not your invite to accept".to_string());
    }

    // Ensure player is not already in a clan
    if ctx.db.clan_member().player_id().filter(sender).next().is_some() {
        return Err("You are already in a clan".to_string());
    }

    // Ensure clan still exists
    let clan = ctx.db.clan().clan_id().find(invite.clan_id)
        .ok_or("Clan no longer exists")?;

    // Check clan is not full
    let member_count = ctx.db.clan_member().clan_id().filter(clan.clan_id).count();
    if member_count >= MAX_CLAN_MEMBERS {
        return Err(format!("Clan is full (max {} members)", MAX_CLAN_MEMBERS));
    }

    // Add player to clan
    ctx.db.clan_member().insert(ClanMember {
        member_id: 0,
        clan_id: clan.clan_id,
        player_id: sender,
        timestamp: ctx.timestamp,
        role: CLAN_ROLE_MEMBER,
    });

    // Delete the invite
    ctx.db.clan_invite().invite_id().delete(invite_id);

    // Also delete any other pending invites for this player
    let other_invites: Vec<u64> = ctx.db.clan_invite().to_player().filter(sender)
        .map(|inv| inv.invite_id)
        .collect();
    for id in other_invites {
        ctx.db.clan_invite().invite_id().delete(id);
    }

    // Log for the clan leader
    let joiner_name = username_for_identity(ctx, sender);
    let leader = ctx.db.player().identity().find(clan.leader);
    let (px, py) = leader.map_or((0, 0), |p| (p.home_x, p.home_y));
    insert_log(
        ctx, clan.leader, LOG_TYPE_CLAN_JOINED,
        0, px, py,
        // The clan's name, not `sender`. The other two clan logs pair a name with a name;
        // this one interpolated the joiner's raw Identity, so the leader's notification
        // read "Ada — c200a7e1f3b4...". Nothing depended on that.
        log_detail("log.clanJoined", &[&joiner_name, &clan.name]),
    );

    // Check if clan membership change affects sun ownership
    check_suns_for_alliance_change(ctx, sender, clan.leader);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn reject_clan_invite(ctx: &ReducerContext, invite_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let invite = ctx.db.clan_invite().invite_id().find(invite_id)
        .ok_or("Clan invite not found")?;
    if invite.to_player != sender {
        return Err("Not your invite to reject".to_string());
    }
    ctx.db.clan_invite().invite_id().delete(invite_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn withdraw_clan_invite(ctx: &ReducerContext, invite_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let invite = ctx.db.clan_invite().invite_id().find(invite_id)
        .ok_or("Clan invite not found")?;

    // Must be the clan owner or a leader
    let clan = ctx.db.clan().clan_id().find(invite.clan_id)
        .ok_or("Clan not found")?;
    if !is_clan_manager(ctx, clan.clan_id, sender) {
        return Err("Only clan leaders can withdraw invites".to_string());
    }

    ctx.db.clan_invite().invite_id().delete(invite_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn leave_clan(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(membership.clan_id)
        .ok_or("Clan not found")?;

    if clan.leader == sender {
        return Err("The leader cannot leave the clan. Use disband instead.".to_string());
    }

    let leader_id = clan.leader;
    ctx.db.clan_member().member_id().delete(membership.member_id);

    // Check if leaving affects sun ownership
    check_suns_for_alliance_change(ctx, sender, leader_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn kick_from_clan(ctx: &ReducerContext, target_hex: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let target = parse_identity(&target_hex)?;

    // Sender must be in a clan and be the leader
    let sender_membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(sender_membership.clan_id)
        .ok_or("Clan not found")?;
    if clan.leader != sender {
        return Err("Only the clan leader can kick members".to_string());
    }

    if target == sender {
        return Err("Cannot kick yourself".to_string());
    }

    // Find target's membership in this clan
    let target_membership = ctx.db.clan_member().player_id().filter(target)
        .find(|m| m.clan_id == clan.clan_id)
        .ok_or("Target is not in your clan")?;

    ctx.db.clan_member().member_id().delete(target_membership.member_id);

    // Log for the kicked player
    let leader_name = username_for_identity(ctx, sender);
    let target_player = ctx.db.player().identity().find(target);
    let (px, py) = target_player.map_or((0, 0), |p| (p.home_x, p.home_y));
    insert_log(
        ctx, target, LOG_TYPE_CLAN_KICKED,
        0, px, py,
        log_detail("log.clanKicked", &[&clan.name, &leader_name]),
    );

    // Check if kicking affects sun ownership
    check_suns_for_alliance_change(ctx, target, sender);
    touch_active(ctx, sender);
    Ok(())
}

/// Sets a clan member's role (promote to leader or demote to member). Owner only.
#[reducer]
pub fn set_clan_member_role(ctx: &ReducerContext, target_hex: String, role: u8) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    if role != CLAN_ROLE_MEMBER && role != CLAN_ROLE_LEADER {
        return Err("Invalid role".to_string());
    }
    let target = parse_identity(&target_hex)?;

    // Sender must be in a clan and be the owner
    let sender_membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(sender_membership.clan_id)
        .ok_or("Clan not found")?;
    if clan.leader != sender {
        return Err("Only the clan owner can change member roles".to_string());
    }

    if target == sender {
        return Err("The owner role cannot be changed".to_string());
    }

    let target_membership = ctx.db.clan_member().player_id().filter(target)
        .find(|m| m.clan_id == clan.clan_id)
        .ok_or("Target is not in your clan")?;

    if target_membership.role == role {
        return Ok(());
    }

    ctx.db.clan_member().member_id().update(ClanMember {
        role,
        ..target_membership
    });

    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn disband_clan(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(membership.clan_id)
        .ok_or("Clan not found")?;

    if clan.leader != sender {
        return Err("Only the clan leader can disband the clan".to_string());
    }

    let clan_id = clan.clan_id;

    // Collect all member identities for sun recalculation
    let member_ids: Vec<Identity> = ctx.db.clan_member().clan_id().filter(clan_id)
        .map(|m| m.player_id)
        .collect();

    // Delete all members
    let member_ids_to_delete: Vec<u64> = ctx.db.clan_member().clan_id().filter(clan_id)
        .map(|m| m.member_id)
        .collect();
    for id in member_ids_to_delete {
        ctx.db.clan_member().member_id().delete(id);
    }

    // Delete all pending invites for this clan
    let invite_ids: Vec<u64> = ctx.db.clan_invite().clan_id().filter(clan_id)
        .map(|inv| inv.invite_id)
        .collect();
    for id in invite_ids {
        ctx.db.clan_invite().invite_id().delete(id);
    }

    // Delete the clan
    ctx.db.clan().clan_id().delete(clan_id);

    // Check sun ownership for all former members
    if member_ids.len() > 1 {
        for i in 1..member_ids.len() {
            check_suns_for_alliance_change(ctx, member_ids[0], member_ids[i]);
        }
    }

    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn upgrade_player_tech(ctx: &ReducerContext, upgrade_type: u8) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    if upgrade_type > 4 {
        return Err("Invalid upgrade type (0=Velocity, 1=Construction, 2=Defense, 3=Toughness, 4=Conversion)".to_string());
    }

    if ctx.db.player().identity().find(sender).is_none() {
        return Err("Player not found".to_string());
    }

    // Find existing upgrade level
    let current_level = get_player_upgrade_level(ctx, sender, upgrade_type);

    if current_level >= MAX_UPGRADE_LEVEL {
        return Err("Upgrade already at max level".to_string());
    }

    let cost = tech_step_cost(ctx, current_level);
    let pp = effective_private(ctx, sender).ok_or("Player not found")?;
    if pp.energy < cost {
        return Err(format!("Not enough energy (need {}, have {})", cost, pp.energy));
    }

    // Deduct energy
    update_private(ctx, sender, |p| p.energy -= cost);

    // Update or insert upgrade
    if let Some(existing) = ctx.db.player_upgrade().player_id().filter(sender)
        .find(|u| u.upgrade_type == upgrade_type)
    {
        ctx.db.player_upgrade().upgrade_id().update(PlayerUpgrade {
            level: existing.level + 1,
            ..existing
        });
    } else {
        ctx.db.player_upgrade().insert(PlayerUpgrade {
            upgrade_id: 0,
            player_id: sender,
            upgrade_type,
            level: 1,
        });
    }
    put_player_tech(ctx, sender);

    // If construction upgrade, reschedule this player's planets that sit near a
    // friendly sun so their production reflects the new level.
    if upgrade_type == 1 {
        let planet_ids: Vec<u64> = owned_planets(ctx, sender)
            .into_iter()
            .filter(|p| planet_near_friendly_sun(ctx, p).is_some())
            .map(|p| p.planet_id)
            .collect();
        for pid in planet_ids {
            reschedule_planet_automation(ctx, pid);
        }
    }

    touch_active(ctx, sender);
    Ok(())
}

/// Reset (re-spec) all of a player's tech upgrades in one paid action: every
/// upgrade level goes back to 0, the energy spent on them is refunded, and a
/// flat credit cost is charged.
#[reducer]
pub fn reset_player_tech(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    // Re-spec is a credit-priced premium action → verified accounts only.
    require_verified_player(ctx, sender)?;
    let pp = effective_private(ctx, sender).ok_or("Player not found")?;

    if pp.credits < UPGRADE_RESET_COST_CREDITS {
        return Err("Not enough credits".to_string());
    }

    let upgrades: Vec<PlayerUpgrade> = ctx.db.player_upgrade().player_id().filter(sender).collect();
    if upgrades.iter().all(|u| u.level == 0) {
        return Err("No upgrades to reset".to_string());
    }

    // Refund every point of energy spent, at whichever curve is live — the inverse of
    // the step cost `upgrade_player_tech` charged (see `tech_cumulative`). The two must
    // stay in lock-step: refunding a cumulative that does not match what was charged is
    // either a mint or a theft.
    let mut refund: u64 = 0;
    let mut had_construction = false;
    for u in upgrades {
        refund = refund.saturating_add(tech_cumulative(ctx, u.level));
        if u.upgrade_type == 1 && u.level > 0 {
            had_construction = true;
        }
        if u.level != 0 {
            ctx.db.player_upgrade().upgrade_id().update(PlayerUpgrade {
                level: 0,
                ..u
            });
        }
    }
    put_player_tech(ctx, sender);

    update_private(ctx, sender, |p| {
        p.credits -= UPGRADE_RESET_COST_CREDITS;
        p.energy = p.energy.saturating_add(refund);
    });

    // Construction reset changes production near friendly suns — reschedule.
    if had_construction {
        let planet_ids: Vec<u64> = owned_planets(ctx, sender)
            .into_iter()
            .filter(|p| planet_near_friendly_sun(ctx, p).is_some())
            .map(|p| p.planet_id)
            .collect();
        for pid in planet_ids {
            reschedule_planet_automation(ctx, pid);
        }
    }

    touch_active(ctx, sender);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tech_columns_places_each_type_in_its_own_slot() {
        // The order is the wire order of `upgrade_type`: 0 velocity, 1 construction,
        // 2 defense, 3 toughness, 4 conversion. The client reads the columns by name, so
        // a transposition here would silently swap two players' bonuses.
        let got = tech_columns([(0, 1), (1, 2), (2, 3), (3, 4), (4, 5)].into_iter());
        assert_eq!(got, [1, 2, 3, 4, 5]);
    }

    #[test]
    fn tech_columns_defaults_missing_types_to_zero() {
        // A player who has only ever bought Conversion has no rows for the other four.
        let got = tech_columns([(4, 7)].into_iter());
        assert_eq!(got, [0, 0, 0, 0, 7]);
        assert_eq!(tech_columns(std::iter::empty()), [0; 5]);
    }

    #[test]
    fn tech_columns_ignores_unknown_types() {
        // A row left behind by a removed upgrade type must not panic the reducer that
        // rebuilds the mirror, nor disturb the types that are still live.
        let got = tech_columns([(0, 3), (9, 100), (200, 1)].into_iter());
        assert_eq!(got, [3, 0, 0, 0, 0]);
    }

    #[test]
    fn tech_columns_clamps_rather_than_wrapping() {
        // MAX_UPGRADE_LEVEL is 100 so this cannot happen today, but a bare `as u8` would
        // turn level 256 into 0 — a max-level player reading as unupgraded.
        assert_eq!(tech_columns([(0, 256), (1, 300)].into_iter()), [255, 255, 0, 0, 0]);
    }

    #[test]
    fn tech_columns_holds_every_level_up_to_the_cap() {
        // The whole reason the column can be a u8: the clamp must never bind in real play.
        assert!(MAX_UPGRADE_LEVEL <= u8::MAX as u32, "widen PlayerTech's columns");
        let at_cap = tech_columns([(0, MAX_UPGRADE_LEVEL)].into_iter());
        assert_eq!(at_cap[0] as u32, MAX_UPGRADE_LEVEL);
    }

    #[test]
    fn suns_and_planets_never_share_a_cell() {
        // Generation gives suns precedence per cell, so no coordinate gets both.
        let world_seed: u64 = 0;
        let arms = galaxy_arms(world_seed);
        for y in -GALAXY_RADIUS..=GALAXY_RADIUS {
            for x in -GALAXY_RADIUS..=GALAXY_RADIUS {
                let d = galaxy_density(x, y, world_seed, arms);
                if d <= 0.0 { continue; }
                let is_sun = galaxy_spawns_sun(x, y, world_seed, d);
                let is_planet = !is_sun && position_hash(x, y, world_seed) < d;
                assert!(!(is_sun && is_planet), "cell ({x},{y}) is both sun and planet");
            }
        }
    }

    #[test]
    fn galaxy_disks_cannot_overlap() {
        // The whole placement path (sampling disk, rejection radius, fallback walk) keys
        // off GALAXY_MIN_SEPARATION, so this one invariant is what keeps disks apart.
        assert!(GALAXY_MIN_SEPARATION > 2 * GALAXY_RADIUS);
        assert_eq!(GALAXY_MARGIN, GALAXY_MIN_SEPARATION - 2 * GALAXY_RADIUS);
    }

    // ─── feature subscription tests ───────────────────────────────────────

    const DAY_MS: u64 = 24 * 60 * 60 * 1000;

    #[test]
    fn first_purchase_runs_a_full_period_from_now() {
        let now = 1_000 * DAY_MS;
        assert_eq!(extended_expiry_ms(now, 0, 30), now + 30 * DAY_MS);
    }

    #[test]
    fn renewing_early_extends_instead_of_restarting() {
        // 10 days left, renew: 40 days left, not 30. Renewing early must never
        // burn the days already paid for.
        let now = 1_000 * DAY_MS;
        let expiry = now + 10 * DAY_MS;
        assert_eq!(extended_expiry_ms(now, expiry, 30), now + 40 * DAY_MS);
    }

    #[test]
    fn renewing_after_lapse_runs_from_now() {
        // A subscription that ran out 5 days ago grants 30 days from today, not 25.
        let now = 1_000 * DAY_MS;
        let expiry = now - 5 * DAY_MS;
        assert_eq!(extended_expiry_ms(now, expiry, 30), now + 30 * DAY_MS);
    }

    #[test]
    fn expiry_exactly_now_runs_from_now() {
        let now = 1_000 * DAY_MS;
        assert_eq!(extended_expiry_ms(now, now, 30), now + 30 * DAY_MS);
    }

    #[test]
    fn month_plan_prices_the_month() {
        assert_eq!(
            command_center_plan(0),
            Some((COMMAND_CENTER_COST_CREDITS, COMMAND_CENTER_PERIOD_DAYS)),
        );
    }

    #[test]
    fn day_plan_prices_one_day() {
        assert_eq!(
            command_center_plan(1),
            Some((COMMAND_CENTER_DAY_COST_CREDITS, COMMAND_CENTER_DAY_PERIOD_DAYS)),
        );
    }

    #[test]
    fn unknown_plan_has_no_price() {
        assert_eq!(command_center_plan(2), None);
    }

    #[test]
    fn a_day_added_to_a_running_month_extends_it() {
        // 10 days left on a month, renew with the day plan: 11 days left, not 1.
        let now = 1_000 * DAY_MS;
        let expiry = now + 10 * DAY_MS;
        assert_eq!(extended_expiry_ms(now, expiry, 1), now + 11 * DAY_MS);
    }

    // ─── Cross-language parity fixtures ───────────────────────────────────
    //
    // Rust is the source of truth for every rule in `launch_spec` and for
    // `action_outcome`. The TypeScript mirror is hand-written, so nothing but a shared
    // artefact stops the two drifting — which is exactly how the Conversion-discount
    // bug shipped. These tests emit that artefact; client/src/*.parity.test.ts consume
    // it, so a rule that moves here fails the client suite until the mirror follows.
    //
    // Regenerate with `UPDATE_FIXTURES=1 cargo test`. One case per line, in a fixed
    // order, so a regeneration that flips a value is obvious in review rather than a
    // wall of reformatted JSON.

    /// A file in `shared/`, the one directory both languages read. Only `balance.json` and
    /// its schema live at the top level: those are authored. Everything under `fixtures/` is
    /// generated by the tests below.
    pub(crate) fn shared_path(name: &str) -> std::path::PathBuf {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../shared").join(name)
    }

    fn fixture_path(name: &str) -> std::path::PathBuf {
        shared_path("fixtures").join(name)
    }

    /// Write the generated artefact under `UPDATE_FIXTURES`, otherwise fail on a stale one.
    /// Shared with `balance_codegen`, which generates a checked-in Rust file rather than a
    /// fixture but wants the same one-command regeneration.
    pub(crate) fn write_or_assert(path: &std::path::Path, generated: String) {
        if std::env::var("UPDATE_FIXTURES").is_ok() {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, &generated).unwrap();
            return;
        }
        let on_disk = std::fs::read_to_string(path).unwrap_or_default();
        assert_eq!(
            generated.trim(),
            on_disk.trim(),
            "{} is stale — re-run with UPDATE_FIXTURES=1 cargo test, and update the \
             TypeScript mirror to match",
            path.display(),
        );
    }

    fn check_fixture(name: &str, generated: String) {
        write_or_assert(&fixture_path(name), generated);
    }

    /// A `u32` field the spec can decline to have, rendered as JSON `null`.
    fn json_opt(v: Option<u32>) -> String {
        v.map_or("null".to_string(), |n| n.to_string())
    }

    /// The owned% → loss% rows the wiki quotes, so its table cannot drift from the curve.
    ///
    /// The client deliberately does not mirror `cross_galaxy_loss_pct` — it reads each
    /// galaxy's resolved toll off the row — which leaves the prose as the one place a
    /// number about the curve is written out by hand. This fixture is what pins it; the
    /// TypeScript side asserts against it in `borderToll.parity.test.ts`.
    #[test]
    fn border_toll_fixture_is_current() {
        let rows: Vec<String> = BORDER_TOLL_WIKI_ROWS
            .iter()
            .map(|owned| {
                format!(
                    "  {{\"ownedPct\":{},\"lossPct\":{}}}",
                    owned,
                    cross_galaxy_loss_pct(*owned as f64 / 100.0),
                )
            })
            .collect();
        check_fixture("border-toll.json", format!("[\n{}\n]\n", rows.join(",\n")));
    }

    #[test]
    fn launch_spec_fixture_is_current() {
        let mut rows: Vec<String> = Vec::new();
        for kind in LaunchKind::ALL {
            // The toll axis: no border, a slack one, the anchor, the last crossable one,
            // and the unreachable case where the floors stop existing.
            for loss in [0u32, 50, CROSS_GALAXY_LOSS_ANCHOR_PCT, 99, 100] {
                for near in [false, true] {
                    for conversion in [0u32, 1, 50, MAX_UPGRADE_LEVEL] {
                        let range = relay_threshold_range(kind, loss);
                        let cost = unit_cost(kind, near, conversion);
                        rows.push(format!(
                            "  {{\"kind\":\"{}\",\"loss\":{},\"near\":{},\"conversion\":{},\
                             \"unitCost\":{},\"payloadFloor\":{},\"thresholdLo\":{},\"thresholdHi\":{},\
                             \"storedThreshold\":{},\"targetsUpperTier\":{},\"sameTier\":{},\
                             \"arrivingFrom1000\":{},\"deliver3\":{},\"lossFreeFrom1234\":{}}}",
                            kind.name(), loss, near, conversion,
                            cost,
                            json_opt(payload_floor(kind, near, conversion, loss)),
                            json_opt(range.map(|(lo, _)| lo)),
                            json_opt(range.map(|(_, hi)| hi)),
                            json_opt(range.map(|(lo, _)| relay_stored_threshold(kind, 4_242, lo))),
                            relay_targets_upper_tier(kind),
                            same_tier(kind),
                            arriving_units(kind, near, conversion, loss, 1_000),
                            json_opt(payload_to_deliver(3, cost, loss, u32::MAX)),
                            json_opt(loss_free_payload(1_234, cost, loss)),
                        ));
                    }
                }
            }
        }
        check_fixture("launch-spec.json", format!("[\n{}\n]\n", rows.join(",\n")));
    }

    /// One `action_outcome` case, flattened to the JSON the mirror reads back.
    fn outcome_row(name: &str, req: &CommandRequest, b: &BodyFacts) -> String {
        let outcome = match action_outcome(req, b) {
            OUTCOME_CHANGE => "change",
            OUTCOME_UNDER_FLOOR => "under-floor",
            _ => "noop",
        };
        format!(
            "  {{\"name\":\"{}\",\"action\":{},\"actionValue\":{},\"targetId\":{},\
             \"targetIsSun\":{},\"id\":{},\"probes\":{},\"level\":{},\"upgradeCost\":{},\
             \"meteorite\":{},\"hasUpgradeAuto\":{},\"hasAttackAuto\":{},\"autoTargetId\":{},\
             \"autoTargetsUpperTier\":{},\"autoThreshold\":{},\"nearestTarget\":{},\
             \"payloadFloor\":{},\"thresholdFloor\":{},\"expect\":\"{}\"}}",
            name, req.action, req.action_value, req.target_id, req.target_is_sun,
            b.id, b.probes, b.level, b.upgrade_cost, b.meteorite,
            b.has_upgrade_auto, b.has_attack_auto, b.auto_target_id,
            b.auto_targets_upper_tier, b.auto_threshold, b.nearest_target,
            b.payload_floor, b.threshold_floor, outcome,
        )
    }

    #[test]
    fn command_outcome_fixture_is_current() {
        let mut rows: Vec<String> = Vec::new();
        let mut covered: HashSet<u8> = HashSet::new();
        let mut push = |name: &str, req: CommandRequest, b: BodyFacts, rows: &mut Vec<String>,
                        covered: &mut HashSet<u8>| {
            covered.insert(req.action);
            rows.push(outcome_row(name, &req, &b));
        };

        // Upgrade and clear actions: no floors involved, only shape.
        for (name, action, mutate) in [
            ("set-auto-upgrade-fresh", A_SET_UPGRADE_AUTO, 0u8),
            ("set-auto-upgrade-already", A_SET_UPGRADE_AUTO, 1),
            ("set-auto-upgrade-maxed", A_SET_UPGRADE_AUTO, 2),
            ("clear-auto-upgrade-absent", A_CLEAR_UPGRADE_AUTO, 0),
            ("clear-auto-upgrade-present", A_CLEAR_UPGRADE_AUTO, 1),
            ("set-auto-upgrade-meteorite", A_SET_UPGRADE_AUTO, 5),
            ("upgrade-once-affordable", A_UPGRADE_ONCE, 0),
            ("upgrade-once-too-poor", A_UPGRADE_ONCE, 3),
            ("upgrade-once-meteorite", A_UPGRADE_ONCE, 5),
            ("upgrade-max-maxed", A_UPGRADE_MAX, 2),
            ("upgrade-max-meteorite", A_UPGRADE_MAX, 5),
            ("clear-attack-auto-absent", A_CLEAR_ATTACK_AUTO, 0),
            ("clear-attack-auto-present", A_CLEAR_ATTACK_AUTO, 4),
            ("clear-relay-absent", A_CLEAR_RELAY, 0),
            ("clear-relay-present", A_CLEAR_RELAY, 4),
        ] {
            let req = planet_req(action, 0, vec![]);
            let mut b = facts_for(&req, false, 0, 0);
            match mutate {
                1 => b.has_upgrade_auto = true,
                2 => b.level = MAX_LEVEL,
                3 => b.probes = 0,
                4 => b.has_attack_auto = true,
                // A meteorite that could otherwise afford the level, so what the case
                // pins is the meteorite rule and not the probe count.
                5 => { b.meteorite = true; b.probes = b.upgrade_cost; }
                _ => {}
            }
            push(name, req, b, &mut rows, &mut covered);
        }

        // Sends: floors, discounts and the border toll. `toll` is the target galaxy's
        // `cross_loss_pct`; 0 is a same-galaxy send and 100 an unreachable target.
        for (name, action, value, near, conversion, toll, target_is_sun) in [
            ("send-sun-under-floor", A_SEND_NEAREST_SUN, 10u32, false, 0u32, 0u32, true),
            ("send-sun-exactly-one", A_SEND_NEAREST_SUN, 20, false, 0, 0, true),
            ("send-sun-discounted", A_SEND_NEAREST_SUN, 10, true, MAX_UPGRADE_LEVEL, 0, true),
            ("send-picked-sun-cross", A_SEND_PICKED_TARGET, 100, false, 0, CROSS_GALAXY_LOSS_ANCHOR_PCT, true),
            ("send-picked-planet-cross", A_SEND_PICKED_TARGET, 1, false, 0, CROSS_GALAXY_LOSS_ANCHOR_PCT, false),
            // A galaxy nobody has settled: no payload clears the floor, at any size.
            ("send-picked-sun-unreachable", A_SEND_PICKED_TARGET, 100, false, 0, 100, true),
            ("send-black-hole", A_SEND_BLACK_HOLE, 100, false, 0, 0, true),
            ("send-picked-sun-from-sun", A_SEND_PICKED_SUN, 100, false, 0, 0, true),
            // Unclaimed targets. The planet-to-planet one has no conversion at all, so its
            // floor is one probe; the two sun ones convert and can fall under the floor.
            ("send-neutral-planet", A_SEND_NEAREST_NEUTRAL_PLANET, 50, false, 0, 0, false),
            ("send-neutral-sun-under-floor", A_SEND_NEAREST_NEUTRAL_SUN, 10, false, 0, 0, true),
            ("send-neutral-sun-exactly-one", A_SEND_NEAREST_NEUTRAL_SUN, 20, false, 0, 0, true),
            ("send-neutral-sun-from-sun", A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN, 100, false, 0, 0, true),
            // A chosen player's planet: same tier as an unclaimed planet, so the same
            // one-probe floor, and the same border toll applies to a cross-galaxy target.
            ("send-player-planet", A_SEND_NEAREST_PLAYER_PLANET, 50, false, 0, 0, false),
            ("send-player-planet-cross", A_SEND_NEAREST_PLAYER_PLANET, 1, false, 0, CROSS_GALAXY_LOSS_ANCHOR_PCT, false),
        ] {
            let mut req = planet_req(action, value, vec![]);
            req.target_is_sun = target_is_sun;
            req.target_id = if action_target_requirement(action) != 0 { 42 } else { 0 };
            let mut b = facts_for(&req, near, conversion, toll);
            b.nearest_target = 3;
            push(name, req, b, &mut rows, &mut covered);
        }

        // Relays: threshold floors and the already-identical no-op.
        for (name, action, value, toll, identical) in [
            ("relay-nearest-sun", A_RELAY_NEAREST_SUN, 1_000u32, 0u32, false),
            ("relay-nearest-sun-identical", A_RELAY_NEAREST_SUN, 1_000, 0, true),
            ("relay-picked-sun-cross-under", A_RELAY_PICKED_TARGET, 100, CROSS_GALAXY_LOSS_ANCHOR_PCT, false),
            ("relay-picked-sun-cross-ok", A_RELAY_PICKED_TARGET, 1_000, CROSS_GALAXY_LOSS_ANCHOR_PCT, false),
            ("relay-picked-sun-unreachable", A_RELAY_PICKED_TARGET, 1_000, 100, false),
            ("relay-black-hole", A_RELAY_BLACK_HOLE, 500, 0, false),
            ("relay-picked-sun-from-sun", A_RELAY_PICKED_SUN, 0, 0, false),
        ] {
            let mut req = planet_req(action, value, vec![]);
            req.target_is_sun = action != A_RELAY_BLACK_HOLE;
            req.target_id = if action_target_requirement(action) != 0 { 42 } else { 0 };
            let mut b = facts_for(&req, false, 0, toll);
            b.nearest_target = 9;
            if identical {
                b.has_attack_auto = true;
                b.auto_target_id = if req.target_id != 0 { req.target_id } else { 9 };
                b.auto_targets_upper_tier = true;
                b.auto_threshold = value;
            }
            push(name, req, b, &mut rows, &mut covered);
        }

        // Coverage: every action the panel can send must appear, or a new one could ship
        // with no parity case at all.
        for action in [
            A_SET_UPGRADE_AUTO, A_CLEAR_UPGRADE_AUTO, A_UPGRADE_ONCE, A_UPGRADE_MAX,
            A_CLEAR_ATTACK_AUTO, A_RELAY_NEAREST_SUN, A_RELAY_PICKED_TARGET,
            A_SEND_NEAREST_SUN, A_SEND_PICKED_TARGET, A_RELAY_BLACK_HOLE,
            A_RELAY_PICKED_SUN, A_SEND_BLACK_HOLE, A_SEND_PICKED_SUN, A_CLEAR_RELAY,
            A_SEND_NEAREST_NEUTRAL_PLANET, A_SEND_NEAREST_NEUTRAL_SUN,
            A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN, A_SEND_NEAREST_PLAYER_PLANET,
        ] {
            assert!(covered.contains(&action), "action {action} has no parity case");
        }

        check_fixture("command-outcomes.json", format!("[\n{}\n]\n", rows.join(",\n")));
    }

    /// Every action id the panel can send, with its wire op, read off the generated table
    /// so a new action cannot ship without a price on both sides.
    const PRICED_ACTIONS: [(&str, u8, u32); 18] = balance::ACTION_CPU_COSTS;

    #[test]
    fn cpu_cost_fixture_is_current() {
        let rows: Vec<String> = PRICED_ACTIONS
            .iter()
            .map(|(id, action, _)| {
                format!(
                    "    {{\"id\":\"{}\",\"action\":{},\"cpu\":{}}}",
                    id, action, action_cpu_cost(*action)
                )
            })
            .collect();
        check_fixture(
            "cpu-costs.json",
            format!(
                "{{\n  \"cpuMax\": {},\n  \"cpuRegenPerMin\": {},\n  \
                 \"cpuRegenIntervalMs\": {},\n  \"actions\": [\n{}\n  ]\n}}\n",
                CPU_MAX, CPU_REGEN_PER_MIN, CPU_REGEN_INTERVAL_MS, rows.join(",\n"),
            ),
        );
    }

    // ─── Command Center: CPU ──────────────────────────────────────────────

    #[test]
    fn cpu_regen_fills_at_one_point_per_interval() {
        // Ten intervals from empty is ten points, and the tick advances by exactly those.
        let (pool, tick) = apply_cpu_regen(0, 1_000, 1_000 + 10 * CPU_REGEN_INTERVAL_MS);
        assert_eq!(pool, 10);
        assert_eq!(tick, 1_000 + 10 * CPU_REGEN_INTERVAL_MS);
    }

    #[test]
    fn cpu_regen_preserves_the_partial_interval() {
        // Half an interval is not a point yet, and must not be rounded away: a player
        // spending every few seconds would otherwise never regenerate at all.
        let half = CPU_REGEN_INTERVAL_MS / 2;
        let (pool, tick) = apply_cpu_regen(100, 1_000, 1_000 + half);
        assert_eq!(pool, 100);
        assert_eq!(tick, 1_000, "the tick must not move on a partial interval");

        // Two of those halves do make a point, because the remainder carried.
        let (pool, _) = apply_cpu_regen(100, 1_000, 1_000 + 2 * half);
        assert_eq!(pool, 101);
    }

    #[test]
    fn cpu_regen_clamps_at_max_and_zero_tick_reads_as_full() {
        assert_eq!(cpu_available(CPU_MAX - 1, 0, u64::MAX / 2), CPU_MAX);
        assert_eq!(cpu_available(CPU_MAX, 5_000, 5_000), CPU_MAX);
        // A never-stamped row: the column default and `empty_player_private` both rely on
        // this handing out a full pool with no migration.
        assert_eq!(cpu_available(0, 0, 1_700_000_000_000), CPU_MAX);
        // Once full, the tick snaps to now rather than trailing however long they were away.
        let (_, tick) = apply_cpu_regen(0, 0, 1_700_000_000_000);
        assert_eq!(tick, 1_700_000_000_000);
    }

    #[test]
    fn cpu_regen_never_goes_backwards() {
        // A tick in the future (a clock the caller did not choose) must not underflow.
        assert_eq!(cpu_available(50, 10_000, 5_000), 50);
        assert_eq!(cpu_available(0, 0, 0), 0);
    }

    // ── Burst-rate meter ──────────────────────────────────────────────────────
    //
    // These cover the anti-bot gate, which is a SEPARATE mechanism from the CPU pool
    // above. If a change here needed the `cpu_regen_*` tests edited too, the two got
    // folded together and they must not be.

    /// A meter row at a chosen state, so each test states only what it cares about.
    fn meter_at(tokens: u32, tick_ms: u64, violations: u32, locked_until_ms: u64, last_trip_ms: u64)
        -> PlayerActionMeter
    {
        PlayerActionMeter {
            identity: Identity::ZERO,
            tokens,
            tick_ms,
            violations,
            locked_until_ms,
            last_trip_ms,
        }
    }

    #[test]
    fn action_regen_fills_one_token_per_interval() {
        assert_eq!(apply_action_regen(0, 0, ACTION_REGEN_INTERVAL_MS).0, 1);
        assert_eq!(apply_action_regen(0, 0, ACTION_REGEN_INTERVAL_MS * 5).0, 5);
        // Short of a whole interval regains nothing and does not move the tick, so the
        // remainder is not rounded away by a caller that checks every few milliseconds.
        assert_eq!(apply_action_regen(3, 0, ACTION_REGEN_INTERVAL_MS - 1), (3, 0));
    }

    #[test]
    fn action_regen_preserves_the_partial_interval() {
        let (tokens, tick) = apply_action_regen(0, 0, ACTION_REGEN_INTERVAL_MS * 2 + 100);
        assert_eq!(tokens, 2);
        // The tick advances by the two consumed intervals only; the extra 100 ms carries.
        assert_eq!(tick, ACTION_REGEN_INTERVAL_MS * 2);
    }

    #[test]
    fn action_regen_clamps_at_the_budget() {
        assert_eq!(apply_action_regen(0, 0, u64::MAX).0, ACTION_BUDGET_MAX);
        assert_eq!(apply_action_regen(ACTION_BUDGET_MAX, 0, 1), (ACTION_BUDGET_MAX, 1));
    }

    #[test]
    fn action_regen_never_goes_backwards() {
        // A tick in the future (a clock nobody here chose) must not underflow.
        assert_eq!(apply_action_regen(5, 10_000, 5_000), (5, 10_000));
    }

    #[test]
    fn the_gate_allows_exactly_the_budget_then_trips() {
        // Walk a fresh bucket down with no time passing: every call up to the budget is
        // allowed, and the one that finds it empty trips.
        let mut meter = meter_at(ACTION_BUDGET_MAX, 0, 0, 0, 0);
        for i in 0..ACTION_BUDGET_MAX {
            match rate_decision(&meter, 0) {
                RateDecision::Allow { tokens, tick_ms } => {
                    assert_eq!(tokens, ACTION_BUDGET_MAX - i - 1);
                    meter = PlayerActionMeter { tokens, tick_ms, ..meter };
                }
                other => panic!("call {} should have been allowed, got {:?}", i, other),
            }
        }
        // Spending the last token was still an Allow: a player who uses exactly their
        // budget and stops is never penalised.
        assert_eq!(
            rate_decision(&meter, 0),
            RateDecision::Trip { violations: 1, locked_until_ms: ACTION_LOCKOUT_MS[0] },
        );
    }

    #[test]
    fn a_call_inside_a_lockout_is_locked_and_writes_nothing() {
        let meter = meter_at(0, 0, 1, 5_000, 0);
        assert_eq!(rate_decision(&meter, 4_999), RateDecision::Locked);
        // The moment the lockout expires the bucket has refilled, so the next call runs
        // rather than tripping again immediately.
        assert!(matches!(rate_decision(&meter, 5_000), RateDecision::Allow { .. }));
    }

    #[test]
    fn the_lockout_ladder_escalates_and_saturates() {
        assert_eq!(action_lockout_ms(1), 5_000);
        assert_eq!(action_lockout_ms(2), 30_000);
        assert_eq!(action_lockout_ms(3), 120_000);
        assert_eq!(action_lockout_ms(4), 600_000);
        // Saturates rather than growing without bound: a permanent lockout is a ban, and a
        // ban should be a decision someone makes.
        assert_eq!(action_lockout_ms(99), 600_000);
        // `violations` is never 0 at a trip, but the floor must not panic on the index.
        assert_eq!(action_lockout_ms(0), 5_000);
    }

    #[test]
    fn tripping_again_straight_away_escalates() {
        // Empty bucket, one prior trip a second ago, lockout already expired.
        let now = 10_000;
        let meter = meter_at(0, now, 1, 6_000, 5_000);
        assert_eq!(
            rate_decision(&meter, now),
            RateDecision::Trip { violations: 2, locked_until_ms: now + ACTION_LOCKOUT_MS[1] },
        );
    }

    #[test]
    fn violations_decay_after_a_quiet_spell() {
        // Same shape as above but the last trip is older than the decay window, so the
        // ladder restarts at step one instead of following the account around.
        let now = ACTION_VIOLATION_DECAY_MS + 10_000;
        let meter = meter_at(0, now, 3, 0, now - ACTION_VIOLATION_DECAY_MS);
        assert_eq!(
            rate_decision(&meter, now),
            RateDecision::Trip { violations: 1, locked_until_ms: now + ACTION_LOCKOUT_MS[0] },
        );
    }

    #[test]
    fn a_bulk_call_is_capped_at_the_command_center_batch_size() {
        // The cap is the Command Center's per-transaction write budget, not a number of
        // its own: both put a bounded write loop in one transaction.
        assert_eq!(BULK_MAX_BODIES as u32, COMMAND_BATCH_SIZE);
        assert!(bulk_len_valid(BULK_MAX_BODIES).is_ok());
        assert!(bulk_len_valid(BULK_MAX_BODIES + 1).is_err());
        assert!(bulk_len_valid(0).is_err());
    }

    #[test]
    fn every_bulk_pairing_maps_to_a_launch_kind() {
        // The wire discriminant and `LaunchKind` must stay in step, and the client sends
        // these four numbers. A fifth vocabulary for the same four things is the bug this
        // catches.
        for (wire, kind) in [
            (BULK_KIND_PLANET_PLANET, LaunchKind::PlanetPlanet),
            (BULK_KIND_PLANET_SUN, LaunchKind::PlanetSun),
            (BULK_KIND_SUN_SUN, LaunchKind::SunSun),
            (BULK_KIND_SUN_BLACK_HOLE, LaunchKind::SunBlackHole),
        ] {
            assert_eq!(bulk_launch_kind(wire), Ok(kind));
        }
        assert!(bulk_launch_kind(4).is_err());
    }

    #[test]
    fn a_full_pool_is_two_hours_and_two_hundred_unclaimed_planets() {
        // The two balance claims the wiki states, pinned here so a constant change has to
        // come past them.
        assert_eq!(CPU_MAX / CPU_REGEN_PER_MIN, 120);
        assert_eq!(200 * action_cpu_cost(A_SEND_NEAREST_NEUTRAL_PLANET), CPU_MAX);
    }

    #[test]
    fn cpu_costs_rise_with_what_an_action_does() {
        let flag = action_cpu_cost(A_SET_UPGRADE_AUTO);
        let relay = action_cpu_cost(A_RELAY_NEAREST_SUN);
        let send = action_cpu_cost(A_SEND_NEAREST_SUN);
        let expand = action_cpu_cost(A_SEND_NEAREST_NEUTRAL_PLANET);
        assert!(flag < relay && relay < send && send < expand);
        // Taking an unclaimed sun is dearer than taking an unclaimed planet, from either tier.
        assert!(action_cpu_cost(A_SEND_NEAREST_NEUTRAL_SUN) > expand);
        assert_eq!(
            action_cpu_cost(A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN),
            action_cpu_cost(A_SEND_NEAREST_NEUTRAL_SUN),
        );
        // An action with no price is unusable, not free.
        assert_eq!(action_cpu_cost(200), CPU_MAX);
    }

    // ─── Command Center: filters ──────────────────────────────────────────

    /// A body with no floors, for the filter tests. Any test that exercises a send or a
    /// relay outcome must use `facts_for` instead, so its floors are the ones a slice
    /// would actually have produced.
    fn planet_facts() -> BodyFacts {
        facts_for(&planet_req(A_SET_UPGRADE_AUTO, 0, vec![]), false, 0, 0)
    }

    /// A body as `run_command_slice` would build it for `req`: floors through
    /// `body_floors`, the same expression `SliceContext` uses in production.
    fn facts_for(
        req: &CommandRequest,
        near_friendly_sun: bool,
        conversion_level: u32,
        loss_pct: u32,
    ) -> BodyFacts {
        let (payload_floor, threshold_floor) = body_floors(
            request_launch_kind(req),
            request_relay_kind(req),
            near_friendly_sun,
            conversion_level,
            loss_pct,
        );
        BodyFacts {
            id: 7,
            probes: 500,
            level: 3,
            galaxy_id: 1,
            x: 10,
            y: 20,
            upgrade_cost: upgrade_cost(3),
            meteorite: false,
            has_upgrade_auto: false,
            has_attack_auto: false,
            auto_target_id: 0,
            auto_targets_upper_tier: false,
            auto_threshold: 0,
            near_friendly_sun,
            under_attack: false,
            owner_rel: OWNER_REL_MINE,
            nearby_planets: 0,
            sun_control_pct: 0,
            collapse_ready: false,
            nearest_target: 0,
            payload_floor,
            threshold_floor,
        }
    }

    fn flag(op: u8) -> CommandFilter {
        CommandFilter { op, values: vec![] }
    }

    fn cmp(op: u8, v: i64) -> CommandFilter {
        CommandFilter { op, values: vec![v] }
    }

    fn planet_req(action: u8, value: u32, filters: Vec<CommandFilter>) -> CommandRequest {
        CommandRequest {
            subject: SUBJECT_PLANET,
            filters,
            action,
            action_value: value,
            target_id: 0,
            target_is_sun: false,
        }
    }

    #[test]
    fn probe_comparisons_are_strict() {
        let b = planet_facts(); // 500 probes
        assert!(filter_matches(&cmp(F_PROBES_GT, 499), &b));
        assert!(!filter_matches(&cmp(F_PROBES_GT, 500), &b));
        assert!(filter_matches(&cmp(F_PROBES_LT, 501), &b));
        assert!(!filter_matches(&cmp(F_PROBES_LT, 500), &b));
    }

    #[test]
    fn can_upgrade_tracks_the_real_cost_curve() {
        let mut b = planet_facts();
        b.level = 3;
        b.upgrade_cost = upgrade_cost(3); // 900
        b.probes = 899;
        assert!(!filter_matches(&flag(F_CAN_UPGRADE), &b));
        b.probes = 900;
        assert!(filter_matches(&flag(F_CAN_UPGRADE), &b));
    }

    #[test]
    fn a_meteorite_can_never_upgrade() {
        let mut b = planet_facts();
        b.level = 3;
        b.upgrade_cost = upgrade_cost(3);
        b.probes = u32::MAX;
        b.meteorite = true;
        assert!(!filter_matches(&flag(F_CAN_UPGRADE), &b));
        // The level filters still read the level it has: a meteorite is a level-1 planet
        // that cannot buy a second, not a planet without a level.
        assert!(filter_matches(&flag(F_NOT_MAX_LEVEL), &b));
    }

    #[test]
    fn a_maxed_planet_can_never_upgrade() {
        let mut b = planet_facts();
        b.level = MAX_LEVEL;
        b.upgrade_cost = 0;
        b.probes = u32::MAX;
        assert!(!filter_matches(&flag(F_CAN_UPGRADE), &b));
        assert!(filter_matches(&flag(F_MAX_LEVEL), &b));
        assert!(!filter_matches(&flag(F_NOT_MAX_LEVEL), &b));
    }

    #[test]
    fn automation_target_filters_need_automation_to_be_present() {
        let mut b = planet_facts();
        b.has_attack_auto = false;
        b.auto_targets_upper_tier = true;
        b.auto_threshold = 5_000;
        // With no automation row, nothing about its target or threshold holds.
        assert!(!filter_matches(&flag(F_AUTO_TARGETS_UPPER_TIER), &b));
        assert!(!filter_matches(&flag(F_AUTO_TARGETS_SAME_TIER), &b));
        assert!(!filter_matches(&cmp(F_AUTO_THRESHOLD_GT, 100), &b));
        assert!(!filter_matches(&cmp(F_AUTO_THRESHOLD_LT, 9_000), &b));
        b.has_attack_auto = true;
        assert!(filter_matches(&flag(F_AUTO_TARGETS_UPPER_TIER), &b));
        assert!(filter_matches(&cmp(F_AUTO_THRESHOLD_GT, 100), &b));
    }

    #[test]
    fn no_automation_means_neither_kind() {
        let mut b = planet_facts();
        assert!(filter_matches(&flag(F_NO_AUTOMATION), &b));
        b.has_upgrade_auto = true;
        assert!(!filter_matches(&flag(F_NO_AUTOMATION), &b));
        b.has_upgrade_auto = false;
        b.has_attack_auto = true;
        assert!(!filter_matches(&flag(F_NO_AUTOMATION), &b));
    }

    #[test]
    fn within_radius_uses_circular_distance() {
        let mut b = planet_facts();
        b.x = 3;
        b.y = 4;
        let at_origin = |d: i64| CommandFilter { op: F_WITHIN_RADIUS, values: vec![0, 0, d] };
        assert!(filter_matches(&at_origin(5), &b)); // exactly on the circle
        assert!(!filter_matches(&at_origin(4), &b));
        // The bounding box would wrongly include this one at d = 4.
        assert!(4 * 4 < 3 * 3 + 4 * 4);
    }

    #[test]
    fn all_filters_must_match() {
        let mut b = planet_facts();
        b.probes = 500;
        let fs = vec![cmp(F_PROBES_GT, 100), cmp(F_PROBES_LT, 400)];
        assert!(!all_filters_match(&fs, &b));
        b.probes = 300;
        assert!(all_filters_match(&fs, &b));
    }

    // ─── Command Center: request validation ───────────────────────────────

    #[test]
    fn a_plain_request_is_valid() {
        let req = planet_req(A_SET_UPGRADE_AUTO, 0, vec![cmp(F_PROBES_GT, 100)]);
        assert!(request_valid(&req, Identity::ZERO).is_ok());
    }

    #[test]
    fn filters_must_belong_to_the_subject() {
        // Levels are planet-only; a sun has no level.
        let req = CommandRequest {
            subject: SUBJECT_SUN,
            filters: vec![cmp(F_LEVEL_GT, 3)],
            action: A_CLEAR_RELAY,
            action_value: 0,
            target_id: 0,
            target_is_sun: false,
        };
        assert!(request_valid(&req, Identity::ZERO).is_err());
    }

    #[test]
    fn actions_must_belong_to_the_subject() {
        let req = CommandRequest {
            subject: SUBJECT_SUN,
            filters: vec![],
            action: A_SET_UPGRADE_AUTO,
            action_value: 0,
            target_id: 0,
            target_is_sun: false,
        };
        assert!(request_valid(&req, Identity::ZERO).is_err());
    }

    #[test]
    fn black_holes_take_no_action() {
        for action in [A_SET_UPGRADE_AUTO, A_CLEAR_RELAY, A_SEND_BLACK_HOLE, A_UPGRADE_ONCE] {
            assert!(!action_allows_subject(action, SUBJECT_BLACK_HOLE));
        }
    }

    #[test]
    fn every_conflicting_pair_is_rejected() {
        let pairs = [
            (F_HAS_UPGRADE_AUTO, F_NO_UPGRADE_AUTO),
            (F_HAS_ATTACK_AUTO, F_NO_ATTACK_AUTO),
            (F_NEAR_FRIENDLY_SUN, F_NOT_NEAR_FRIENDLY_SUN),
            (F_MAX_LEVEL, F_NOT_MAX_LEVEL),
            (F_MAX_LEVEL, F_CAN_UPGRADE),
            (F_NO_AUTOMATION, F_HAS_UPGRADE_AUTO),
            (F_NO_AUTOMATION, F_HAS_ATTACK_AUTO),
        ];
        for (a, b) in pairs {
            let req = planet_req(A_UPGRADE_ONCE, 0, vec![flag(a), flag(b)]);
            assert!(request_valid(&req, Identity::ZERO).is_err(), "{a} + {b} should conflict");
            // Order must not matter.
            let req = planet_req(A_UPGRADE_ONCE, 0, vec![flag(b), flag(a)]);
            assert!(request_valid(&req, Identity::ZERO).is_err(), "{b} + {a} should conflict");
        }
    }

    #[test]
    fn duplicate_filters_are_rejected() {
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![cmp(F_PROBES_GT, 100), cmp(F_PROBES_GT, 200)]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
    }

    #[test]
    fn a_range_with_nothing_between_it_is_rejected() {
        // > 100 and < 101 leaves no integer.
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![cmp(F_PROBES_GT, 100), cmp(F_PROBES_LT, 101)]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
        // Inverted bounds.
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![cmp(F_PROBES_GT, 900), cmp(F_PROBES_LT, 400)]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
        // One integer between them is enough.
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![cmp(F_PROBES_GT, 100), cmp(F_PROBES_LT, 102)]);
        assert!(request_valid(&req, Identity::ZERO).is_ok());
    }

    #[test]
    fn automation_detail_filters_need_the_automation_filter() {
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![flag(F_AUTO_TARGETS_UPPER_TIER)]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
        let req = planet_req(
            A_UPGRADE_ONCE,
            0,
            vec![flag(F_HAS_ATTACK_AUTO), flag(F_AUTO_TARGETS_UPPER_TIER)],
        );
        assert!(request_valid(&req, Identity::ZERO).is_ok());
    }

    #[test]
    fn operand_arity_is_enforced() {
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![CommandFilter { op: F_PROBES_GT, values: vec![] }]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![CommandFilter { op: F_MAX_LEVEL, values: vec![1] }]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![CommandFilter { op: F_WITHIN_RADIUS, values: vec![0, 0] }]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
    }

    #[test]
    fn unknown_ops_are_rejected() {
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![flag(200)]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
        let req = planet_req(200, 0, vec![]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
    }

    /// `select_on_map` is applied by the browser, but a preset stores whatever action the
    /// player picked, so the op has to survive `request_valid` on every subject — including
    /// black holes, whose only action it is. It used to travel as the client-side sentinel
    /// -1, which arrived here as 255 and took every preset holding it down with it.
    #[test]
    fn select_on_map_is_storable_on_every_subject() {
        for subject in [SUBJECT_PLANET, SUBJECT_SUN, SUBJECT_BLACK_HOLE] {
            let req = CommandRequest {
                subject,
                filters: vec![CommandFilter { op: F_WITHIN_RADIUS, values: vec![0, 0, 100] }],
                action: A_SELECT_ON_MAP,
                action_value: 0,
                target_id: 0,
                target_is_sun: false,
            };
            assert!(
                request_valid(&req, Identity::ZERO).is_ok(),
                "select_on_map should be valid for subject {subject}"
            );
            // Every match is selected, so nothing is ever reported as a no-op.
            assert_eq!(action_outcome(&req, &planet_facts()), OUTCOME_CHANGE);
        }
    }

    #[test]
    fn thresholds_clamp_to_the_automation_range() {
        for v in [0u32, 99, 10_001, u32::MAX] {
            let req = planet_req(A_RELAY_NEAREST_SUN, v, vec![]);
            assert!(request_valid(&req, Identity::ZERO).is_err(), "threshold {v} should be rejected");
        }
        for v in [
            TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN,
            1_000,
            TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX,
        ] {
            assert!(request_valid(&planet_req(A_RELAY_NEAREST_SUN, v, vec![]), Identity::ZERO).is_ok());
        }
    }

    #[test]
    fn percentages_clamp_to_one_through_a_hundred() {
        for v in [0u32, 101, u32::MAX] {
            assert!(request_valid(&planet_req(A_SEND_NEAREST_SUN, v, vec![]), Identity::ZERO).is_err());
        }
        for v in [1u32, 50, 100] {
            assert!(request_valid(&planet_req(A_SEND_NEAREST_SUN, v, vec![]), Identity::ZERO).is_ok());
        }
    }

    #[test]
    fn picked_target_actions_need_a_target() {
        let mut req = planet_req(A_SEND_PICKED_TARGET, 50, vec![]);
        assert!(request_valid(&req, Identity::ZERO).is_err());
        req.target_id = 42;
        assert!(request_valid(&req, Identity::ZERO).is_ok());

        // The sun-only variants reject a planet target.
        let mut req = CommandRequest {
            subject: SUBJECT_SUN,
            filters: vec![],
            action: A_SEND_PICKED_SUN,
            action_value: 50,
            target_id: 42,
            target_is_sun: false,
        };
        assert!(request_valid(&req, Identity::ZERO).is_err());
        req.target_is_sun = true;
        assert!(request_valid(&req, Identity::ZERO).is_ok());
    }

    #[test]
    fn too_many_filters_are_rejected() {
        let filters: Vec<CommandFilter> =
            (0..=COMMAND_MAX_FILTERS).map(|i| cmp(F_IN_GALAXY, i as i64)).collect();
        let req = planet_req(A_UPGRADE_ONCE, 0, filters);
        assert!(request_valid(&req, Identity::ZERO).is_err());
    }

    // ─── Command Center: action outcomes ──────────────────────────────────

    #[test]
    fn setting_auto_upgrade_is_a_noop_when_already_set() {
        let mut b = planet_facts();
        let req = planet_req(A_SET_UPGRADE_AUTO, 0, vec![]);
        assert_eq!(action_outcome(&req, &b), OUTCOME_CHANGE);
        b.has_upgrade_auto = true;
        assert_eq!(action_outcome(&req, &b), OUTCOME_NOOP);
    }

    #[test]
    fn setting_auto_upgrade_on_a_maxed_planet_is_a_noop() {
        // `reschedule_planet_automation` drops it as stale, so it would change nothing.
        let mut b = planet_facts();
        b.level = MAX_LEVEL;
        let req = planet_req(A_SET_UPGRADE_AUTO, 0, vec![]);
        assert_eq!(action_outcome(&req, &b), OUTCOME_NOOP);
    }

    #[test]
    fn upgrading_needs_the_probes_on_hand() {
        let mut b = planet_facts();
        b.level = 3;
        b.upgrade_cost = upgrade_cost(3); // 900
        b.probes = 899;
        let req = planet_req(A_UPGRADE_ONCE, 0, vec![]);
        assert_eq!(action_outcome(&req, &b), OUTCOME_NOOP);
        b.probes = 900;
        assert_eq!(action_outcome(&req, &b), OUTCOME_CHANGE);
    }

    #[test]
    fn a_send_under_the_conversion_floor_is_reported_as_skipped() {
        // 10% of 500 = 50, under SUPERPROBE_COST, so it would arrive as nothing.
        let req = planet_req(A_SEND_NEAREST_SUN, 10, vec![]);
        let mut b = facts_for(&req, false, 0, 0);
        b.nearest_target = 3;
        assert_eq!(action_outcome(&req, &b), OUTCOME_UNDER_FLOOR);
        // 20% of 500 = 100, exactly one super-probe.
        let req = planet_req(A_SEND_NEAREST_SUN, 20, vec![]);
        let mut b = facts_for(&req, false, 0, 0);
        b.nearest_target = 3;
        assert_eq!(action_outcome(&req, &b), OUTCOME_CHANGE);
    }

    #[test]
    fn a_send_with_no_reachable_target_is_a_noop_not_a_skip() {
        let req = planet_req(A_SEND_NEAREST_SUN, 100, vec![]);
        let mut b = facts_for(&req, false, 0, 0);
        b.nearest_target = 0;
        assert_eq!(action_outcome(&req, &b), OUTCOME_NOOP);
    }

    #[test]
    fn a_relay_that_already_points_there_is_a_noop() {
        let mut b = facts_for(&planet_req(A_RELAY_NEAREST_SUN, 1_000, vec![]), false, 0, 0);
        b.nearest_target = 9;
        b.has_attack_auto = true;
        b.auto_target_id = 9;
        b.auto_targets_upper_tier = true;
        b.auto_threshold = 1_000;
        let req = planet_req(A_RELAY_NEAREST_SUN, 1_000, vec![]);
        assert_eq!(action_outcome(&req, &b), OUTCOME_NOOP);
        // A different threshold is a real change.
        let req = planet_req(A_RELAY_NEAREST_SUN, 2_000, vec![]);
        assert_eq!(action_outcome(&req, &b), OUTCOME_CHANGE);
        // So is a different target.
        b.auto_target_id = 11;
        let req = planet_req(A_RELAY_NEAREST_SUN, 1_000, vec![]);
        assert_eq!(action_outcome(&req, &b), OUTCOME_CHANGE);
    }

    #[test]
    fn payload_floors_rather_than_rounds() {
        assert_eq!(payload_for(50, 999), 499);
        assert_eq!(payload_for(1, 99), 0);
        assert_eq!(payload_for(100, 12_345), 12_345);
    }

    /// The toll/cost grid the trim tests sweep. Costs are the ones a launch can actually
    /// carry: a same-tier unit, an undiscounted conversion, and a discounted one.
    const TRIM_TOLLS: [u32; 5] = [0, 25, CROSS_GALAXY_LOSS_ANCHOR_PCT, 97, 99];
    const TRIM_COSTS: [u32; 4] = [1, 7, 75, SUPERPROBE_COST];

    #[test]
    fn a_trim_costs_nothing_that_would_have_arrived() {
        for toll in TRIM_TOLLS {
            for cost in TRIM_COSTS {
                for probes in [1u32, 99, 100, 101, 1_234, 40_000] {
                    let arriving = apply_cross_galaxy_loss(probes, toll) / cost;
                    match loss_free_payload(probes, cost, toll) {
                        Some(trimmed) => {
                            assert!(trimmed <= probes, "trim grew the payload at {probes}");
                            assert_eq!(
                                apply_cross_galaxy_loss(trimmed, toll) / cost,
                                arriving,
                                "trimming {probes} at toll {toll} cost {cost} changed what arrives",
                            );
                            // Nothing smaller delivers it, which is what makes it the trim.
                            assert!(
                                trimmed == 1
                                    || apply_cross_galaxy_loss(trimmed - 1, toll) / cost < arriving,
                                "{trimmed} is not the smallest payload delivering {arriving}",
                            );
                        }
                        // The only reason to refuse is that nothing was going to arrive.
                        None => assert_eq!(arriving, 0),
                    }
                }
            }
        }
    }

    #[test]
    fn trimming_a_trimmed_payload_changes_nothing() {
        for toll in TRIM_TOLLS {
            for cost in TRIM_COSTS {
                for probes in [250u32, 1_000, 1_234, 9_999] {
                    let Some(once) = loss_free_payload(probes, cost, toll) else { continue };
                    assert_eq!(loss_free_payload(once, cost, toll), Some(once));
                }
            }
        }
    }

    #[test]
    fn inside_a_galaxy_a_trim_is_the_whole_conversions() {
        // The case the rule is named for: no toll, so the loss-free payloads are the
        // multiples of the conversion cost and the trim is a floor division.
        for cost in TRIM_COSTS {
            for probes in [1u32, 99, 100, 199, 1_234] {
                assert_eq!(
                    loss_free_payload(probes, cost, 0),
                    (probes >= cost).then(|| probes / cost * cost),
                );
            }
        }
        assert_eq!(loss_free_payload(1_999, SUPERPROBE_COST, 0), Some(1_900));
        assert_eq!(loss_free_payload(543, SUPERPROBE_COST, 0), Some(500));
    }

    #[test]
    fn a_payload_that_arrives_as_nothing_has_no_trim() {
        // Under the floor, and at a border nothing crosses at all.
        assert_eq!(loss_free_payload(99, SUPERPROBE_COST, 0), None);
        assert_eq!(loss_free_payload(999, SUPERPROBE_COST, CROSS_GALAXY_LOSS_ANCHOR_PCT), None);
        assert_eq!(loss_free_payload(u32::MAX, SUPERPROBE_COST, 100), None);
        assert_eq!(payload_to_deliver(0, SUPERPROBE_COST, 0, u32::MAX), None);
        assert_eq!(payload_to_deliver(1, SUPERPROBE_COST, 100, u32::MAX), None);
        // `max` is the source's stockpile: a requirement it cannot pay is not a payload.
        assert_eq!(payload_to_deliver(2, SUPERPROBE_COST, 0, 150), None);
    }

    #[test]
    fn a_delivery_payload_is_the_smallest_one_that_delivers() {
        for toll in TRIM_TOLLS {
            for cost in TRIM_COSTS {
                for required in [1u32, 2, 3, 19, 137] {
                    let Some(probes) = payload_to_deliver(required, cost, toll, u32::MAX) else {
                        panic!("no payload delivers {required} at toll {toll} cost {cost}");
                    };
                    assert!(apply_cross_galaxy_loss(probes, toll) / cost >= required);
                    assert!(apply_cross_galaxy_loss(probes - 1, toll) / cost < required);
                    // And it is loss-free, which is what lets the capture mark stay on the
                    // dial unchanged next to the trim mark.
                    assert_eq!(loss_free_payload(probes, cost, toll), Some(probes));
                }
            }
        }
        // The floor is the smallest loss-free payload there is.
        for toll in TRIM_TOLLS {
            assert_eq!(
                payload_to_deliver(1, SUPERPROBE_COST, toll, u32::MAX),
                min_payload_for(SUPERPROBE_COST, toll),
            );
        }
    }

    #[test]
    fn payload_does_not_overflow_on_a_huge_garrison() {
        // u32::MAX probes at 100% must not wrap through the u32 multiply.
        assert_eq!(payload_for(100, u32::MAX), u32::MAX);
    }

    #[test]
    fn conversion_floors_match_the_tier_costs() {
        let floor = |kind| payload_floor(kind, false, 0, 0);
        assert_eq!(floor(LaunchKind::PlanetSun), Some(SUPERPROBE_COST));
        assert_eq!(floor(LaunchKind::SunBlackHole), Some(MEGAPROBE_COST));
        // Same-tier launches have no conversion, so one probe is enough.
        assert_eq!(floor(LaunchKind::PlanetPlanet), Some(1));
        assert_eq!(floor(LaunchKind::SunSun), Some(1));
    }

    #[test]
    fn a_picked_target_across_a_border_raises_every_floor_by_the_toll() {
        // The toll is taken before the conversion, so the two compound — the same number
        // `launch_swarm_at_sun` and `launch_swarm` gate on. At the anchor toll of 90% that
        // is tenfold.
        let anchor = CROSS_GALAXY_LOSS_ANCHOR_PCT;
        assert_eq!(payload_floor(LaunchKind::PlanetSun, false, 0, anchor), Some(1_000));
        assert_eq!(payload_floor(LaunchKind::PlanetPlanet, false, 0, anchor), Some(10));
        assert_eq!(payload_floor(LaunchKind::SunSun, false, 0, anchor), Some(10));
        // A steeper toll costs proportionally more, and an unreachable one has no floor.
        assert_eq!(payload_floor(LaunchKind::PlanetSun, false, 0, 99), Some(10_000));
        assert_eq!(payload_floor(LaunchKind::PlanetSun, false, 0, 100), None);
        assert_eq!(payload_floor(LaunchKind::PlanetPlanet, false, 0, 100), None);
    }

    #[test]
    fn a_sun_send_floor_is_priced_at_the_source_s_own_conversion_cost() {
        // THE regression this whole unification exists for. `launch_swarm_at_sun_as`
        // prices its floor at the source's discounted cost, so the preview has to as
        // well, or it reports a launch the launcher would have accepted as skipped and
        // never attempts it. Both sides are spelled as the reducer's own expression
        // rather than as a number, so retuning a constant moves them together.
        for level in [0u32, 2, 50, MAX_UPGRADE_LEVEL] {
            for toll in [0u32, 50, CROSS_GALAXY_LOSS_ANCHOR_PCT, 99, 100] {
                let launcher_floor =
                    min_payload_for(superprobe_cost_at_conversion(level), toll);
                assert_eq!(
                    payload_floor(LaunchKind::PlanetSun, true, level, toll),
                    launcher_floor,
                    "level {level}, toll {toll}",
                );
            }
        }
        // Not vacuous: the discount really does move the floor.
        assert!(
            payload_floor(LaunchKind::PlanetSun, true, MAX_UPGRADE_LEVEL, 0)
                < payload_floor(LaunchKind::PlanetSun, false, MAX_UPGRADE_LEVEL, 0)
        );
    }

    #[test]
    fn only_the_planet_to_sun_conversion_takes_the_discount() {
        // A sun launches super-probes it already holds and a black hole converts at the
        // flat MEGAPROBE_COST, so no Conversion level touches either.
        for kind in [LaunchKind::PlanetPlanet, LaunchKind::SunSun, LaunchKind::SunBlackHole] {
            assert_eq!(
                payload_floor(kind, true, MAX_UPGRADE_LEVEL, 0),
                payload_floor(kind, false, 0, 0),
                "{}",
                kind.name(),
            );
        }
    }

    #[test]
    fn a_discounted_send_is_not_reported_as_skipped() {
        // 10% of 500 is 50 probes. At Conversion 100 inside a friendly sun's radius that
        // is exactly one super-probe and `launch_swarm_at_sun_as` accepts it; the panel
        // used to call it "skipped below the conversion floor" and never try.
        let req = planet_req(A_SEND_NEAREST_SUN, 10, vec![]);
        let mut b = facts_for(&req, true, MAX_UPGRADE_LEVEL, 0);
        b.nearest_target = 3;
        assert_eq!(action_outcome(&req, &b), OUTCOME_CHANGE);
        // The same planet with no discount arrives as nothing, and is skipped.
        let mut plain = facts_for(&req, false, 0, 0);
        plain.nearest_target = 3;
        assert_eq!(action_outcome(&req, &plain), OUTCOME_UNDER_FLOOR);
    }

    #[test]
    fn a_relay_floor_never_takes_the_conversion_discount() {
        // Deliberate asymmetry with `payload_floor`: a relay fires for as long as it is
        // set, so a floor priced at today's discount would keep firing after the sun that
        // granted it changed hands, burning the source's output on a timer.
        for toll in [0u32, 50, CROSS_GALAXY_LOSS_ANCHOR_PCT, 99] {
            assert_eq!(
                relay_threshold_range(LaunchKind::PlanetSun, toll),
                tiered_threshold_floor(SUPERPROBE_COST, toll)
                    .map(|lo| (lo, TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX)),
            );
        }
    }

    #[test]
    fn relay_previews_gate_on_the_automation_setters_own_ranges() {
        // A planet target converts nothing, so `set_attack_automation_as`'s non-tiered
        // range; a sun target converts, so the tiered one. The preview reaches both
        // through the same call the setter does.
        assert_eq!(
            relay_threshold_range(LaunchKind::PlanetPlanet, 0),
            Some((ATTACK_AUTOMATION_THRESHOLD_MIN, ATTACK_AUTOMATION_THRESHOLD_MAX)),
        );
        let anchor = CROSS_GALAXY_LOSS_ANCHOR_PCT;
        assert_eq!(
            relay_threshold_range(LaunchKind::SunBlackHole, anchor),
            tiered_threshold_floor(MEGAPROBE_COST, anchor)
                .map(|lo| (lo, TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX)),
        );
        // A sun→sun relay ignores the requested threshold and stores its own floor, which
        // is the garrison it fires at.
        for toll in [0, anchor] {
            let floor = relay_threshold_range(LaunchKind::SunSun, toll).unwrap().0;
            assert_eq!(relay_stored_threshold(LaunchKind::SunSun, 7_777, floor), floor);
        }
        assert_eq!(relay_stored_threshold(LaunchKind::PlanetSun, 7_777, 1_000), 7_777);
    }

    #[test]
    fn no_pairing_has_a_relay_range_into_an_unreachable_galaxy() {
        // A relay is a standing order, so the range has to be able to say "no threshold
        // works here" rather than name one the firing path would burn the source against.
        for kind in LaunchKind::ALL {
            assert_eq!(relay_threshold_range(kind, 100), None, "{}", kind.name());
        }
    }

    #[test]
    fn a_sun_relay_stores_the_garrison_it_fires_at() {
        // The column used to hold a flat TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN while the
        // relay fired at one super-probe, so the number the Command Center's threshold
        // filters read described nothing. Both ends now come from
        // `relay_threshold_range(SunSun, ..)`.
        let floor = |toll| relay_threshold_range(LaunchKind::SunSun, toll).unwrap().0;
        assert_eq!(floor(0), SUN_ATTACK_AUTO_THRESHOLD);
        // Across a border the toll is taken before anything arrives, so one super-probe
        // would deliver nothing and the relay waits for what survives.
        let anchor = CROSS_GALAXY_LOSS_ANCHOR_PCT;
        assert_eq!(floor(anchor), min_payload_for(1, anchor).unwrap());
        assert!(floor(anchor) > floor(0));
        // A steeper border makes it wait longer still.
        assert!(floor(99) > floor(anchor));
    }

    #[test]
    fn a_sun_relay_row_written_before_the_column_meant_anything_still_fires_at_its_floor() {
        // Legacy rows hold TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN. The firing path reads
        // the floor rather than the column for this pairing, so such a row keeps firing at
        // one super-probe instead of suddenly holding out for a hundred. This is the
        // expression `reschedule_sun_automation` evaluates.
        let legacy = TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN;
        for toll in [0, CROSS_GALAXY_LOSS_ANCHOR_PCT] {
            let floor = relay_threshold_range(LaunchKind::SunSun, toll).unwrap().0;
            assert_eq!(
                relay_stored_threshold(LaunchKind::SunSun, legacy.max(floor), floor),
                floor,
            );
        }
        // A black-hole relay is the player's number, so there the column is honoured — and
        // still raised to the conversion floor if it was written below one.
        let floor = relay_threshold_range(LaunchKind::SunBlackHole, CROSS_GALAXY_LOSS_ANCHOR_PCT)
            .unwrap()
            .0;
        assert_eq!(
            relay_stored_threshold(LaunchKind::SunBlackHole, 5_000u32.max(floor), floor),
            5_000,
        );
        assert_eq!(
            relay_stored_threshold(LaunchKind::SunBlackHole, 100u32.max(floor), floor),
            floor,
        );
    }

    #[test]
    fn a_cross_border_send_the_launcher_would_refuse_is_reported_as_skipped() {
        let mut req = planet_req(A_SEND_PICKED_TARGET, 100, vec![]);
        req.target_id = 42;
        req.target_is_sun = true;
        // In-galaxy: 500 probes is five super-probes.
        assert_eq!(action_outcome(&req, &facts_for(&req, false, 0, 0)), OUTCOME_CHANGE);
        // Across a border the same 500 arrive as 50 and convert to nothing.
        assert_eq!(action_outcome(&req, &facts_for(&req, false, 0, CROSS_GALAXY_LOSS_ANCHOR_PCT)), OUTCOME_UNDER_FLOOR);
        // An unreachable galaxy takes no payload at all, however large.
        let huge = BodyFacts { probes: u32::MAX, ..facts_for(&req, false, 0, 100) };
        assert_eq!(action_outcome(&req, &huge), OUTCOME_UNDER_FLOOR);
    }

    #[test]
    fn a_cross_border_relay_under_the_threshold_floor_is_reported_as_skipped() {
        let mut req = planet_req(A_RELAY_PICKED_TARGET, TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN, vec![]);
        req.target_id = 42;
        req.target_is_sun = true;
        assert_eq!(action_outcome(&req, &facts_for(&req, false, 0, 0)), OUTCOME_CHANGE);
        // `set_planet_sun_attack_automation` refuses 100 across a border; the floor is 1,000.
        assert_eq!(action_outcome(&req, &facts_for(&req, false, 0, CROSS_GALAXY_LOSS_ANCHOR_PCT)), OUTCOME_UNDER_FLOOR);
        req.action_value =
            tiered_threshold_floor(SUPERPROBE_COST, CROSS_GALAXY_LOSS_ANCHOR_PCT).unwrap();
        assert_eq!(action_outcome(&req, &facts_for(&req, false, 0, CROSS_GALAXY_LOSS_ANCHOR_PCT)), OUTCOME_CHANGE);
        // Into an unreachable galaxy there is no threshold at all, so every relay skips.
        assert_eq!(action_outcome(&req, &facts_for(&req, false, 0, 100)), OUTCOME_UNDER_FLOOR);
    }

    #[test]
    fn a_body_never_sends_at_itself() {
        let mut req = planet_req(A_SEND_PICKED_TARGET, 100, vec![]);
        req.target_id = 7; // == the fixture's own id
        assert_eq!(action_outcome(&req, &facts_for(&req, false, 0, 0)), OUTCOME_NOOP);
        // The same id as a sun is a different body entirely — different tier, different table.
        req.target_is_sun = true;
        assert_eq!(action_outcome(&req, &facts_for(&req, false, 0, 0)), OUTCOME_CHANGE);
    }

    #[test]
    fn expensive_facts_are_only_requested_when_a_filter_asks() {
        let plain = planet_req(A_SET_UPGRADE_AUTO, 0, vec![cmp(F_PROBES_GT, 1)]);
        assert!(!request_needs_under_attack(&plain));
        assert!(!request_needs_nearest_target(&plain));

        let attacked = planet_req(A_SET_UPGRADE_AUTO, 0, vec![flag(F_UNDER_ATTACK)]);
        assert!(request_needs_under_attack(&attacked));

        let relay = planet_req(A_RELAY_NEAREST_SUN, 1_000, vec![]);
        assert!(request_needs_nearest_target(&relay));
    }

    // ─── Command Center: batching helpers ─────────────────────────────────

    #[test]
    fn nearest_sun_picks_the_closest() {
        let suns = [(1u64, 100, 0), (2, 10, 0), (3, 50, 0)];
        assert_eq!(nearest_sun_id(&suns, 0, 0), 2);
        assert_eq!(nearest_sun_id(&suns, 60, 0), 3);
        assert_eq!(nearest_sun_id(&suns, 200, 0), 1);
    }

    #[test]
    fn nearest_sun_of_nothing_is_zero() {
        // 0 is what makes a per-body targeting action a no-op rather than an error
        // for a planet with no friendly sun in its galaxy.
        assert_eq!(nearest_sun_id(&[], 5, 5), 0);
    }

    #[test]
    fn nearest_sun_id_breaks_a_tie_on_the_lowest_id() {
        // Equidistant suns must resolve the same way however the list was ordered. This
        // test used to assert the opposite — whichever came first — under this same name:
        // `suns` arrives in btree-index order here and in local-cache order in the client
        // mirror, so first-wins let the Command Center's preview name one target while
        // Apply used the other, and let a continuation slice aim the second half of an
        // empire somewhere else. Mirrored by `nearestSun` in commandCenter.test.ts.
        let suns = [(9u64, 3, 0), (4, -3, 0)];
        assert_eq!(nearest_sun_id(&suns, 0, 0), 4);
        let reordered = [(4u64, -3, 0), (9, 3, 0)];
        assert_eq!(nearest_sun_id(&reordered, 0, 0), 4);
    }

    #[test]
    fn body_grid_breaks_a_tie_on_the_lowest_id() {
        // Same rule as `nearest_sun_id`, and the ring walk does not weaken it: every ring
        // that can hold a body at the winning distance is within the stopping bound, so
        // both candidates are seen before the search gives up. The two sit in different
        // cells (cell size 16) so the walk really does have to expand.
        let items = vec![(9u64, 20, 0), (4u64, -20, 0)];
        let grid = BodyGrid::build(items.iter().copied());
        assert_eq!(grid.nearest(0, 0), 4);
        let reversed = vec![(4u64, -20, 0), (9u64, 20, 0)];
        assert_eq!(BodyGrid::build(reversed.iter().copied()).nearest(0, 0), 4);
    }

    #[test]
    fn nearest_sun_uses_true_distance_not_axis_distance() {
        // (30, 40) is 50 away; (45, 0) is 45 away and must win despite the larger x.
        let suns = [(1u64, 30, 40), (2, 45, 0)];
        assert_eq!(nearest_sun_id(&suns, 0, 0), 2);
    }

    /// Brute-force nearest, for checking `BodyGrid` against something obviously right.
    /// Ties go to the lowest id, like the thing it is checking.
    fn nearest_by_scan(items: &[(u64, i32, i32)], x: i32, y: i32) -> u64 {
        let mut best: Option<(u64, i64)> = None;
        for &(id, bx, by) in items {
            let (dx, dy) = ((bx - x) as i64, (by - y) as i64);
            let d2 = dx * dx + dy * dy;
            if best.map_or(true, |(bid, bd)| d2 < bd || (d2 == bd && id < bid)) {
                best = Some((id, d2));
            }
        }
        best.map_or(0, |(id, _)| id)
    }

    #[test]
    fn body_grid_agrees_with_a_brute_force_scan() {
        // Spread over several cells so the ring walk actually has to expand. Values
        // are fixed rather than random: a flaky spatial test is worse than none.
        let items: Vec<(u64, i32, i32)> = vec![
            (1, 0, 0), (2, 5, 7), (3, -20, 13), (4, 40, 40), (5, -33, -2),
            (6, 17, -29), (7, 64, 3), (8, -5, 51), (9, 100, -100), (10, 12, 12),
        ];
        let grid = BodyGrid::build(items.iter().copied());
        for &(qx, qy) in &[
            (0, 0), (10, 10), (-30, 0), (50, 50), (99, -99), (7, -28), (-100, -100), (33, 3),
        ] {
            assert_eq!(
                grid.nearest(qx, qy),
                nearest_by_scan(&items, qx, qy),
                "grid and scan disagree at ({}, {})",
                qx, qy
            );
        }
    }

    #[test]
    fn body_grid_of_nothing_is_zero() {
        // 0 is what makes "send at nearest unclaimed" a no-op rather than an error
        // for a body whose galaxy has nothing unclaimed left.
        let grid = BodyGrid::build(std::iter::empty());
        assert_eq!(grid.nearest(5, 5), 0);
    }

    #[test]
    fn body_grid_keeps_expanding_past_the_first_hit() {
        // The whole point of the ring bound. Querying at (15, 0): the candidate at
        // (16, 0) sits in the next cell over (cell size 16), while (0, 0) is in the
        // query's own cell but 15 away. Stopping at the first ring that produced a
        // hit would wrongly answer 1.
        let items = vec![(1u64, 0, 0), (2u64, 16, 0)];
        let grid = BodyGrid::build(items.iter().copied());
        assert_eq!(grid.nearest(15, 0), 2);
        assert_eq!(grid.nearest(15, 0), nearest_by_scan(&items, 15, 0));
    }

    #[test]
    fn body_grid_finds_a_far_body_from_an_empty_neighbourhood() {
        // A body deep in claimed space still has to reach the frontier: the query
        // point's own cell and everything near it are empty.
        let items = vec![(7u64, 200, 150)];
        let grid = BodyGrid::build(items.iter().copied());
        assert_eq!(grid.nearest(0, 0), 7);
    }

    #[test]
    fn unclaimed_sends_are_no_ops_without_a_target() {
        // A galaxy with nothing unclaimed left resolves nearest_target to 0.
        for action in [
            A_SEND_NEAREST_NEUTRAL_PLANET,
            A_SEND_NEAREST_NEUTRAL_SUN,
            A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN,
        ] {
            let req = planet_req(action, 50, vec![]);
            let facts = BodyFacts {
                probes: 100_000, nearest_target: 0, ..facts_for(&req, false, 0, 0)
            };
            assert_eq!(action_outcome(&req, &facts), OUTCOME_NOOP, "action {}", action);
        }
    }

    #[test]
    fn unclaimed_sun_sends_need_a_full_super_probe() {
        // Planet→sun converts 100:1, so 99 probes would arrive as nothing.
        let req = planet_req(A_SEND_NEAREST_NEUTRAL_SUN, 1, vec![]);
        let base = facts_for(&req, false, 0, 0);
        let under = BodyFacts { probes: 9_900, nearest_target: 42, ..base.clone() };
        assert_eq!(action_outcome(&req, &under), OUTCOME_UNDER_FLOOR);
        let over = BodyFacts { probes: 10_000, nearest_target: 42, ..base };
        assert_eq!(action_outcome(&req, &over), OUTCOME_CHANGE);
    }

    #[test]
    fn same_tier_unclaimed_sends_only_need_one_probe() {
        // Planet→planet and sun→sun stay in tier, so there is no conversion floor.
        for action in [A_SEND_NEAREST_NEUTRAL_PLANET, A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN] {
            let req = planet_req(action, 1, vec![]);
            let one = BodyFacts {
                probes: 100, nearest_target: 42, ..facts_for(&req, false, 0, 0)
            };
            assert_eq!(action_outcome(&req, &one), OUTCOME_CHANGE, "action {}", action);
            let none = BodyFacts {
                probes: 99, nearest_target: 42, ..facts_for(&req, false, 0, 0)
            };
            assert_eq!(action_outcome(&req, &none), OUTCOME_UNDER_FLOOR, "action {}", action);
        }
    }

    #[test]
    fn unclaimed_sends_are_accepted_and_cost_the_most() {
        // They were turned off until CPU gave them a price. The two planet-subject ones
        // validate as ordinary sends now; the sun one belongs to the sun subject and is
        // checked by `unclaimed_sends_belong_to_one_subject_each`.
        for action in [A_SEND_NEAREST_NEUTRAL_PLANET, A_SEND_NEAREST_NEUTRAL_SUN] {
            assert!(request_valid(&planet_req(action, 50, vec![]), Identity::ZERO).is_ok(), "action {}", action);
        }
        // Expansion is the dearest thing the panel does, by a wide margin.
        let send = action_cpu_cost(A_SEND_NEAREST_SUN);
        for action in [
            A_SEND_NEAREST_NEUTRAL_PLANET,
            A_SEND_NEAREST_NEUTRAL_SUN,
            A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN,
        ] {
            assert!(action_cpu_cost(action) > send * 4, "action {}", action);
        }
    }

    // ─── Command Center: attacking a chosen player ────────────────────────

    /// A stand-in identity for the target player. Any non-zero value works; the
    /// pure checks only care whether it is `Identity::ZERO`.
    fn some_player() -> Identity {
        Identity::from_byte_array([7u8; 32])
    }

    #[test]
    fn attacking_a_player_needs_a_player_named() {
        let req = planet_req(A_SEND_NEAREST_PLAYER_PLANET, 50, vec![]);
        // Without one there is nothing to aim at, so the request never runs.
        assert!(request_valid(&req, Identity::ZERO).is_err());
        assert!(request_valid(&req, some_player()).is_ok());
    }

    #[test]
    fn every_other_action_refuses_a_player() {
        // A stray identity on a request that never reads it would be silently ignored,
        // which is how a client bug becomes a command aimed somewhere nobody asked for.
        for action in [
            A_SET_UPGRADE_AUTO,
            A_SEND_NEAREST_NEUTRAL_PLANET,
            A_SEND_NEAREST_SUN,
        ] {
            let req = planet_req(action, 50, vec![]);
            assert!(request_valid(&req, some_player()).is_err(), "action {}", action);
            assert!(request_valid(&req, Identity::ZERO).is_ok(), "action {}", action);
        }
    }

    #[test]
    fn attacking_a_player_is_a_planet_to_planet_launch() {
        let req = planet_req(A_SEND_NEAREST_PLAYER_PLANET, 50, vec![]);
        // Same tier, so the payload floor is one probe, not one super-probe.
        assert!(matches!(request_launch_kind(&req), Some(LaunchKind::PlanetPlanet)));
        assert!(action_allows_subject(A_SEND_NEAREST_PLAYER_PLANET, SUBJECT_PLANET));
        assert!(!action_allows_subject(A_SEND_NEAREST_PLAYER_PLANET, SUBJECT_SUN));
        assert_eq!(nearest_target_kind(A_SEND_NEAREST_PLAYER_PLANET), TARGET_KIND_PLAYER_PLANET);
        // Resolved per body, so nothing is picked on the map.
        assert_eq!(action_target_requirement(A_SEND_NEAREST_PLAYER_PLANET), 0);
    }

    #[test]
    fn attacking_a_player_costs_double_an_unclaimed_planet() {
        assert_eq!(
            action_cpu_cost(A_SEND_NEAREST_PLAYER_PLANET),
            2 * action_cpu_cost(A_SEND_NEAREST_NEUTRAL_PLANET)
        );
    }

    #[test]
    fn attacking_a_player_with_nothing_in_the_galaxy_is_a_no_op() {
        // The target holds nothing here, so the body has nowhere to aim. A no-op, not
        // an error, exactly like an unclaimed send in a fully claimed galaxy.
        let req = planet_req(A_SEND_NEAREST_PLAYER_PLANET, 50, vec![]);
        let b = BodyFacts { probes: 10_000, nearest_target: 0, ..facts_for(&req, false, 0, 0) };
        assert_eq!(action_outcome(&req, &b), OUTCOME_NOOP);
        let with_target = BodyFacts { nearest_target: 42, ..b };
        assert_eq!(action_outcome(&req, &with_target), OUTCOME_CHANGE);
    }

    #[test]
    fn a_body_never_resolves_to_itself() {
        // Choosing yourself makes your own planets the candidate set, and the closest
        // one to a planet is itself at distance 0. `launch_swarm` refuses that, so the
        // batch would count every body as changed and then quietly launch nothing.
        let items = vec![(1u64, 0, 0), (2u64, 40, 0)];
        let grid = BodyGrid::build(items.into_iter());
        assert_eq!(grid.nearest(0, 0), 1);
        assert_eq!(grid.nearest_excluding(0, 0, 1), 2);
    }

    #[test]
    fn excluding_a_body_still_finds_the_true_nearest() {
        // The excluded body must not drag the search to a stop early: 2 is closer than
        // 3, and skipping 1 has to keep expanding rather than settling for whatever the
        // first non-excluded ring held.
        let items = vec![(1u64, 0, 0), (2u64, 20, 0), (3u64, 100, 0)];
        let grid = BodyGrid::build(items.into_iter());
        assert_eq!(grid.nearest_excluding(0, 0, 1), 2);
        assert_eq!(grid.nearest_excluding(0, 0, 2), 1);
        // Excluding every candidate leaves nothing, which is the no-op case.
        let single = BodyGrid::build(vec![(9u64, 5, 5)].into_iter());
        assert_eq!(single.nearest_excluding(0, 0, 9), 0);
    }

    #[test]
    fn unclaimed_sends_belong_to_one_subject_each() {
        assert!(action_allows_subject(A_SEND_NEAREST_NEUTRAL_PLANET, SUBJECT_PLANET));
        assert!(action_allows_subject(A_SEND_NEAREST_NEUTRAL_SUN, SUBJECT_PLANET));
        assert!(!action_allows_subject(A_SEND_NEAREST_NEUTRAL_SUN, SUBJECT_SUN));
        assert!(action_allows_subject(A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN, SUBJECT_SUN));
        assert!(!action_allows_subject(A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN, SUBJECT_PLANET));
    }

    #[test]
    fn unclaimed_sends_take_a_percentage() {
        for action in [
            A_SEND_NEAREST_NEUTRAL_PLANET,
            A_SEND_NEAREST_NEUTRAL_SUN,
            A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN,
        ] {
            assert_eq!(
                action_value_range(action),
                Some((COMMAND_PERCENT_MIN, COMMAND_PERCENT_MAX)),
                "action {}",
                action
            );
            // No map pick: the target is resolved per body.
            assert_eq!(action_target_requirement(action), 0, "action {}", action);
        }
    }

    #[test]
    fn unclaimed_sends_name_the_candidate_set_they_need() {
        assert_eq!(nearest_target_kind(A_SEND_NEAREST_NEUTRAL_PLANET), TARGET_KIND_NEUTRAL_PLANET);
        assert_eq!(nearest_target_kind(A_SEND_NEAREST_NEUTRAL_SUN), TARGET_KIND_NEUTRAL_SUN);
        assert_eq!(nearest_target_kind(A_SEND_NEAREST_NEUTRAL_SUN_FROM_SUN), TARGET_KIND_NEUTRAL_SUN);
        // The pre-existing actions keep the sets they always used.
        assert_eq!(nearest_target_kind(A_SEND_NEAREST_SUN), TARGET_KIND_FRIENDLY_SUN);
        assert_eq!(nearest_target_kind(A_RELAY_BLACK_HOLE), TARGET_KIND_BLACK_HOLE);
        assert_eq!(nearest_target_kind(A_SET_UPGRADE_AUTO), TARGET_KIND_NONE);
    }

    #[test]
    fn tallies_accumulate_across_slices() {
        let mut total = CommandTally { matched: 5, changed: 3, skipped: 1 };
        total.add(CommandTally { matched: 2, changed: 2, skipped: 0 });
        assert_eq!(total, CommandTally { matched: 7, changed: 5, skipped: 1 });
    }

    // These used to assert the English sentence this function composed. It composes a
    // payload now, so they assert the payload, and the English they used to pin is
    // asserted in client/src/logDetail.test.ts by feeding these exact payloads through the
    // renderer. That is a wider check than before, not a narrower one: it covers what the
    // player actually reads, across the whole Rust-to-TypeScript boundary.
    //
    // \u{1} marks a structured payload, \u{1F} separates the fields.

    #[test]
    fn the_summary_mentions_skips_only_when_there_were_some() {
        let req = planet_req(A_SET_UPGRADE_AUTO, 0, vec![]);
        let clean = command_summary(&req, CommandTally { matched: 10, changed: 4, skipped: 0 });
        assert_eq!(clean, "\u{1}log.command\u{1F}planet\u{1F}4\u{1F}10");

        let with_skips = command_summary(&req, CommandTally { matched: 10, changed: 4, skipped: 6 });
        assert_eq!(
            with_skips,
            "\u{1}log.commandSkipped\u{1F}planet\u{1F}4\u{1F}10\u{1F}6"
        );
    }

    #[test]
    fn the_summary_names_the_subject() {
        // The subject travels as a name, not as a noun: choosing "planet" over "planets"
        // is the catalogue's job, in whichever language the reader has.
        let mut req = planet_req(A_SET_UPGRADE_AUTO, 0, vec![]);
        assert!(command_summary(&req, CommandTally::default()).contains("\u{1F}planet\u{1F}"));
        req.subject = SUBJECT_SUN;
        assert!(command_summary(&req, CommandTally::default()).contains("\u{1F}sun\u{1F}"));
        req.subject = SUBJECT_BLACK_HOLE;
        assert!(command_summary(&req, CommandTally::default()).contains("\u{1F}blackhole\u{1F}"));
    }

    #[test]
    fn the_summary_carries_the_counts_unrounded() {
        let req = planet_req(A_SET_UPGRADE_AUTO, 0, vec![]);
        let one = CommandTally { matched: 1, changed: 1, skipped: 0 };
        assert_eq!(command_summary(&req, one), "\u{1}log.command\u{1F}planet\u{1F}1\u{1F}1");
        let sun_req = CommandRequest { subject: SUBJECT_SUN, ..planet_req(A_CLEAR_RELAY, 0, vec![]) };
        assert_eq!(command_summary(&sun_req, one), "\u{1}log.command\u{1F}sun\u{1F}1\u{1F}1");
    }

    #[test]
    fn log_detail_survives_a_control_character_in_a_name() {
        // Usernames are validated for length and nothing else, so a name can contain the
        // separator. Stripped rather than escaped: a name is display text, and losing an
        // invisible character from it beats shifting every argument after it.
        let payload = log_detail("log.clanInvite", &["Cl\u{1F}an", "Ada"]);
        assert_eq!(payload, "\u{1}log.clanInvite\u{1F}Clan\u{1F}Ada");
        assert_eq!(payload.matches('\u{1F}').count(), 2);
    }

    // ─── claimed-fraction tests ───────────────────────────────────────────

    /// Roughly what generation produces, and the shape the weights were chosen against.
    const A_GALAXY: (u64, u64, u64) = (7_250, 150, 1);

    /// `owned_fraction_of` over a full galaxy, given what is owned of each body.
    fn claimed(owned_planets: u64, owned_suns: u64, owned_holes: u64) -> f64 {
        let (planets, suns, holes) = A_GALAXY;
        owned_fraction_of(owned_planets, planets, owned_suns, suns, owned_holes, holes)
    }

    #[test]
    fn a_galaxy_with_nothing_in_it_is_unclaimed() {
        assert_eq!(owned_fraction_of(0, 0, 0, 0, 0, 0), 0.0);
        // And an unclaimed galaxy is unreachable, as it was before the weights.
        assert_eq!(cross_galaxy_loss_pct(claimed(0, 0, 0)), 100);
    }

    #[test]
    fn owning_everything_claims_the_whole_galaxy() {
        let (planets, suns, holes) = A_GALAXY;
        assert_eq!(claimed(planets, suns, holes), 1.0);
        assert_eq!(cross_galaxy_loss_pct(claimed(planets, suns, holes)), 0);
    }

    #[test]
    fn a_sun_counts_as_a_hundred_planets() {
        assert_eq!(claimed(0, 1, 0), claimed(100, 0, 0));
        assert_eq!(claimed(0, 3, 0), claimed(300, 0, 0));
    }

    #[test]
    fn a_black_hole_counts_as_a_hundred_thousand_planets() {
        // Same galaxy either way (200'000 planets and one hole), so the two fractions can
        // only match if the hole is worth exactly the 100'000 planets it is traded against.
        let hole = owned_fraction_of(0, 200_000, 0, 0, 1, 1);
        let planets = owned_fraction_of(100_000, 200_000, 0, 0, 0, 1);
        assert_eq!(hole, planets);
        // In a real galaxy that is more than everything else put together.
        let (planets, suns, _) = A_GALAXY;
        assert!(claimed(0, 0, 1) > claimed(planets, suns, 0));
    }

    #[test]
    fn planets_alone_barely_claim_a_galaxy() {
        // ~7'250 of ~122'250 weighted points. Sweeping every planet and taking no sun and
        // not the core leaves the border all but shut.
        let (planets, _, _) = A_GALAXY;
        let frac = claimed(planets, 0, 0);
        assert!((0.05..0.07).contains(&frac), "planets alone claim {frac}");
        assert_eq!(cross_galaxy_loss_pct(frac), 99);
    }

    #[test]
    fn holding_only_the_black_hole_claims_most_of_a_galaxy() {
        // The single body that carries a galaxy past GALAXY_OCCUPANCY_FULL on its own.
        let frac = claimed(0, 0, 1);
        assert!((0.81..0.83).contains(&frac), "the black hole alone claims {frac}");
        assert!(frac > GALAXY_OCCUPANCY_FULL);
        assert_eq!(cross_galaxy_loss_pct(frac), 48);
    }

    #[test]
    fn a_galaxy_of_planets_alone_is_still_a_plain_ratio() {
        // No suns and no black hole (a galaxy mid-generation): the weights collapse back to
        // counting planets, so nothing divides by a total that is not there.
        assert_eq!(owned_fraction_of(1, 4, 0, 0, 0, 0), 0.25);
        assert_eq!(owned_fraction_of(4, 4, 0, 0, 0, 0), 1.0);
        assert_eq!(owned_fraction_of(0, 4, 0, 0, 0, 0), 0.0);
    }

    // ─── border toll tests ────────────────────────────────────────────────

    #[test]
    fn the_toll_curve_hits_its_three_anchors_exactly() {
        assert_eq!(cross_galaxy_loss_pct(0.0), 100);
        assert_eq!(cross_galaxy_loss_pct(CROSS_GALAXY_LOSS_ANCHOR_POP), CROSS_GALAXY_LOSS_ANCHOR_PCT);
        assert_eq!(cross_galaxy_loss_pct(1.0), 0);
    }

    #[test]
    fn the_toll_falls_as_a_galaxy_fills_up() {
        let mut previous = 101;
        for step in 0..=100 {
            let pct = cross_galaxy_loss_pct(step as f64 / 100.0);
            assert!(pct <= previous, "toll rose at {}% claimed", step);
            assert!(pct <= 100, "toll above 100 at {}% claimed", step);
            previous = pct;
        }
    }

    #[test]
    fn only_a_galaxy_nobody_owns_anything_in_is_unreachable() {
        // The curve is above 99.5 for everything under ~20% claimed, so this rests on the
        // truncation in `cross_galaxy_loss_pct`: rounding to nearest would report 100 —
        // and lock out — very nearly every galaxy in the world.
        assert_eq!(cross_galaxy_loss_pct(0.0), 100);
        // One claimed planet out of a galaxy's ~7'400 is already enough.
        assert_eq!(cross_galaxy_loss_pct(1.0 / 7_400.0), 99);
        for claimed in [0.001, 0.01, 0.1, 0.2, 0.35, 0.5, 0.9] {
            assert!(cross_galaxy_loss_pct(claimed) < 100, "{claimed} claimed");
        }
    }

    #[test]
    fn a_nonsense_owned_fraction_cannot_produce_a_nonsense_toll() {
        // Clamped rather than trusted: a fraction outside [0, 1] would put `powf` into
        // NaN/infinity territory and the `as u32` cast would saturate silently.
        assert_eq!(cross_galaxy_loss_pct(-1.0), 100);
        assert_eq!(cross_galaxy_loss_pct(2.0), 0);
        assert_eq!(cross_galaxy_loss_pct(f64::NAN), 100);
    }

    #[test]
    fn a_galaxy_in_its_grace_period_is_unreachable_regardless_of_claim() {
        for frac in [0.0, 0.5, 1.0] {
            assert_eq!(galaxy_border_toll(0, frac), 100);
            assert_eq!(galaxy_border_toll(GALAXY_GRACE_PERIOD_MS - 1, frac), 100);
        }
    }

    #[test]
    fn the_grace_period_falls_through_to_the_normal_curve() {
        assert_eq!(galaxy_border_toll(GALAXY_GRACE_PERIOD_MS, 1.0), cross_galaxy_loss_pct(1.0));
        assert_eq!(
            galaxy_border_toll(GALAXY_GRACE_PERIOD_MS, 0.5),
            cross_galaxy_loss_pct(0.5),
        );
        assert_eq!(
            galaxy_border_toll(GALAXY_GRACE_PERIOD_MS + 1_000, 0.0),
            cross_galaxy_loss_pct(0.0),
        );
    }

    #[test]
    fn intra_galaxy_launch_is_untouched() {
        for n in [1u32, 2, 99, 1_000, u32::MAX] {
            assert_eq!(apply_cross_galaxy_loss(n, 0), n);
        }
    }

    #[test]
    fn a_launch_keeps_what_the_toll_leaves() {
        assert_eq!(apply_cross_galaxy_loss(1_000, 90), 100);
        assert_eq!(apply_cross_galaxy_loss(100, 90), 10);
        assert_eq!(apply_cross_galaxy_loss(20, 90), 2);
        assert_eq!(apply_cross_galaxy_loss(1_000, 50), 500);
        assert_eq!(apply_cross_galaxy_loss(1_000, 99), 10);
    }

    #[test]
    fn cross_galaxy_loss_floors() {
        assert_eq!(apply_cross_galaxy_loss(999, 90), 99);
        assert_eq!(apply_cross_galaxy_loss(19, 90), 1);
        assert_eq!(apply_cross_galaxy_loss(10, 90), 1);
    }

    #[test]
    fn nothing_survives_an_unreachable_border() {
        // No payload gets through, and there is no floor to name for one.
        for n in [1u32, 1_000, u32::MAX] {
            assert_eq!(apply_cross_galaxy_loss(n, 100), 0);
        }
        assert_eq!(min_payload_for(1, 100), None);
        assert_eq!(min_payload_for(MEGAPROBE_COST, 100), None);
    }

    #[test]
    fn a_swarm_under_the_same_tier_floor_is_destroyed_outright() {
        // The toll used to be floored at 1, which made it optional: one unit sent at a
        // time arrived intact, so a sun→sun relay firing at SUN_ATTACK_AUTO_THRESHOLD
        // ferried a whole empire across a border for free. The launch paths gate on
        // `min_payload_for` so nobody can actually pay for one of these.
        for n in [1u32, 3, 9] {
            assert_eq!(apply_cross_galaxy_loss(n, 90), 0);
        }
        assert_eq!(min_payload_for(1, 90), Some(10));
    }

    #[test]
    fn the_floor_delivers_a_unit_at_every_crossable_toll() {
        // The whole point of `min_payload_for`: paying it must never arrive as zero. Every
        // toll the curve can produce short of unreachable, against every unit cost that
        // matters.
        for toll in 0..=99u32 {
            for cost in [1u32, SUPERPROBE_COST, MEGAPROBE_COST] {
                let floor = min_payload_for(cost, toll).expect("crossable");
                assert!(
                    apply_cross_galaxy_loss(floor, toll) / cost >= 1,
                    "toll {toll}, cost {cost}, floor {floor}",
                );
            }
        }
    }

    #[test]
    fn cross_galaxy_loss_does_not_overflow() {
        // probe_count * 100 exceeds u32 past ~43M, so the math runs in u64.
        assert_eq!(apply_cross_galaxy_loss(u32::MAX, 90), u32::MAX / 10);
        assert_eq!(apply_cross_galaxy_loss(2_000_000_000, 90), 200_000_000);
        assert_eq!(apply_cross_galaxy_loss(u32::MAX, 1), (u32::MAX as u64 * 99 / 100) as u32);
    }

    // ─── conversion-floor tests ───────────────────────────────────────────
    // The border toll is taken at launch and the tier-up conversion floors on arrival,
    // so the two compound. `min_payload_for` is what keeps a launch that pays the toll
    // from arriving as zero units.

    #[test]
    fn conversion_discounts_the_super_probe_cost_by_half_a_percent_a_level() {
        assert_eq!(superprobe_cost_at_conversion(0), SUPERPROBE_COST);
        // 99.5 rounds away from zero, so the first level buys nothing; the second does.
        assert_eq!(superprobe_cost_at_conversion(1), 100);
        assert_eq!(superprobe_cost_at_conversion(2), 99);
        assert_eq!(superprobe_cost_at_conversion(50), 75);
        assert_eq!(superprobe_cost_at_conversion(100), 50);
        // Never free, and never wrapped by an out-of-range level.
        assert_eq!(superprobe_cost_at_conversion(u32::MAX), 50);
        assert!(superprobe_cost_at_conversion(MAX_UPGRADE_LEVEL) >= 1);
    }

    #[test]
    fn the_discounted_cost_still_lands_a_super_probe_across_a_border() {
        // The launch floor is priced at the discounted cost, so the compounded
        // cross-galaxy floor has to keep delivering exactly one unit.
        for level in [0u32, 50, 100] {
            let cost = superprobe_cost_at_conversion(level);
            let floor = min_payload_for(cost, CROSS_GALAXY_LOSS_ANCHOR_PCT).unwrap();
            assert!(
                apply_cross_galaxy_loss(floor, CROSS_GALAXY_LOSS_ANCHOR_PCT) / cost >= 1,
                "level {level}",
            );
        }
    }

    #[test]
    fn within_a_galaxy_the_floor_is_one_conversion() {
        assert_eq!(min_payload_for(SUPERPROBE_COST, 0), Some(SUPERPROBE_COST));
        assert_eq!(min_payload_for(MEGAPROBE_COST, 0), Some(MEGAPROBE_COST));
    }

    #[test]
    fn crossing_a_border_raises_the_floor_by_the_toll() {
        // At the anchor toll 90% is lost at launch, so a tenth has to still make one full
        // unit; a slacker or steeper border moves the floor with it.
        assert_eq!(min_payload_for(100, CROSS_GALAXY_LOSS_ANCHOR_PCT), Some(1_000));
        assert_eq!(min_payload_for(1, CROSS_GALAXY_LOSS_ANCHOR_PCT), Some(10));
        assert_eq!(min_payload_for(100, 50), Some(200));
        assert_eq!(min_payload_for(100, 99), Some(10_000));
    }

    #[test]
    fn the_cross_galaxy_floor_actually_delivers_a_unit() {
        // The property the floor exists for: one below it arrives as nothing, the floor
        // itself arrives as exactly one unit. `unit_cost == 1` is the same-tier case (a
        // relay, or planet→planet), and it holds too now that the loss is no longer
        // floored at 1.
        let toll = CROSS_GALAXY_LOSS_ANCHOR_PCT;
        for unit_cost in [1u32, 7, 100, 250, 1_000] {
            let floor = min_payload_for(unit_cost, toll).unwrap();
            assert_eq!(
                apply_cross_galaxy_loss(floor, toll) / unit_cost,
                1,
                "floor {floor} for unit_cost {unit_cost} should deliver exactly one unit",
            );
            assert_eq!(
                apply_cross_galaxy_loss(floor - 1, toll) / unit_cost,
                0,
                "one below the floor for unit_cost {unit_cost} should deliver nothing",
            );
        }
    }

    #[test]
    fn the_floor_rounds_up_rather_than_landing_short() {
        // 33 * 100 / 10 = 330 exactly, but a toll that does not divide the cost evenly
        // must round up, never down — a floor one probe short of a full conversion is the
        // bug `div_ceil` is there to prevent.
        assert_eq!(min_payload_for(33, CROSS_GALAXY_LOSS_ANCHOR_PCT), Some(330));
        assert_eq!(min_payload_for(33, 93), Some(472)); // 3300 / 7 = 471.43
        for toll in 0..=99u32 {
            let floor = min_payload_for(33, toll).expect("crossable");
            assert!(
                apply_cross_galaxy_loss(floor, toll) >= 33,
                "floor {floor} lands short at toll {toll}",
            );
        }
    }

    #[test]
    fn the_tiered_threshold_floor_never_drops_below_the_configured_minimum() {
        // Same-galaxy relays keep the historical 100 floor.
        assert_eq!(
            tiered_threshold_floor(SUPERPROBE_COST, 0),
            Some(TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN),
        );
        // A crossing relay drains its source on every firing, so it must clear the
        // compounded floor or it burns the whole output for nothing, forever.
        let anchor = CROSS_GALAXY_LOSS_ANCHOR_PCT;
        assert_eq!(tiered_threshold_floor(SUPERPROBE_COST, anchor), Some(1_000));
        assert_eq!(tiered_threshold_floor(MEGAPROBE_COST, anchor), Some(1_000));
        assert_eq!(tiered_threshold_floor(SUPERPROBE_COST, 100), None);
    }

    #[test]
    fn every_legal_tiered_threshold_delivers_at_least_one_unit() {
        // Every toll a relay can be set against, not just the anchor: the floor has to
        // stay both settable (at or under the dial's ceiling) and sufficient.
        for toll in 0..=99u32 {
            let floor = tiered_threshold_floor(SUPERPROBE_COST, toll).expect("crossable");
            assert!(
                floor <= TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX,
                "floor {floor} at toll {toll} is above the dial's ceiling",
            );
            for threshold in [floor, floor + 1, TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX] {
                assert!(
                    apply_cross_galaxy_loss(threshold, toll) / SUPERPROBE_COST >= 1,
                    "threshold {threshold} (toll {toll}) must arrive as a super-probe",
                );
            }
        }
    }

    // ─── tech pricing tests ───────────────────────────────────────────────

    #[test]
    fn tech_step_cost_is_quadratic() {
        assert_eq!(tech_step_cost_quadratic(0), 100);
        assert_eq!(tech_step_cost_quadratic(1), 400);
        assert_eq!(tech_step_cost_quadratic(2), 900);
        assert_eq!(tech_step_cost_quadratic(9), 10_000);
        assert_eq!(tech_step_cost_quadratic(99), 1_000_000);
    }

    #[test]
    fn tech_step_cost_level_zero_is_unchanged_by_repricing() {
        // The first purchase costs 100 under BOTH curves. That is what keeps the
        // client e2e assertion on a button labelled "100" valid across the change.
        assert_eq!(tech_step_cost_quadratic(0), legacy_tech_step_cost(0));
    }

    #[test]
    fn tech_cumulative_equals_sum_of_steps() {
        // The single most valuable test here: the closed form and the thing it is a
        // closed form OF must never diverge, or a re-spec mints or steals energy.
        let mut running = 0u64;
        for level in 0..=MAX_UPGRADE_LEVEL {
            assert_eq!(
                tech_cumulative_quadratic(level), running,
                "quadratic cumulative disagrees with summed steps at level {level}"
            );
            running += tech_step_cost_quadratic(level);
        }
    }

    #[test]
    fn legacy_cumulative_equals_sum_of_legacy_steps() {
        let mut running = 0u64;
        for level in 0..=MAX_UPGRADE_LEVEL {
            assert_eq!(
                legacy_tech_cumulative(level), running,
                "legacy cumulative disagrees with summed steps at level {level}"
            );
            running += legacy_tech_step_cost(level);
        }
    }

    #[test]
    fn tech_cumulative_known_values() {
        assert_eq!(tech_cumulative_quadratic(0), 0);
        assert_eq!(tech_cumulative_quadratic(1), 100);
        assert_eq!(tech_cumulative_quadratic(2), 500);
        assert_eq!(tech_cumulative_quadratic(3), 1_400);
        assert_eq!(tech_cumulative_quadratic(10), 38_500);
        assert_eq!(tech_cumulative_quadratic(MAX_UPGRADE_LEVEL), 33_835_000);
        // The whole tree, which is what the prestige economy is priced against.
        assert_eq!(5 * tech_cumulative_quadratic(MAX_UPGRADE_LEVEL), 169_175_000);
    }

    #[test]
    fn legacy_cumulative_known_values() {
        // What the re-pricing migration refunds. Frozen — if this test needs updating,
        // something has wrongly edited a historical formula.
        assert_eq!(legacy_tech_cumulative(1), 100);
        assert_eq!(legacy_tech_cumulative(2), 300);
        assert_eq!(legacy_tech_cumulative(20), 21_000);
        assert_eq!(legacy_tech_cumulative(MAX_UPGRADE_LEVEL), 505_000);
        assert_eq!(5 * legacy_tech_cumulative(MAX_UPGRADE_LEVEL), 2_525_000);
    }

    #[test]
    fn tech_cumulative_division_by_six_is_exact() {
        // L(L+1)(2L+1) is divisible by 6 for every L, so the integer division never
        // truncates. Verified directly rather than trusted.
        for l in 0..=(MAX_UPGRADE_LEVEL as u64) {
            assert_eq!((l * (l + 1) * (2 * l + 1)) % 6, 0, "not divisible at L={l}");
        }
    }

    #[test]
    fn quadratic_is_never_cheaper_than_legacy() {
        // Guards against the two curves being swapped at a call site.
        for level in 0..=MAX_UPGRADE_LEVEL {
            assert!(tech_cumulative_quadratic(level) >= legacy_tech_cumulative(level));
            if level >= 2 {
                assert!(tech_cumulative_quadratic(level) > legacy_tech_cumulative(level));
            }
        }
    }

    #[test]
    fn tech_costs_clamp_above_max_level() {
        // Release builds have no overflow-checks and the cumulative is cubic, so an
        // out-of-range level must saturate rather than wrap into a free energy grant.
        let at_max = tech_cumulative_quadratic(MAX_UPGRADE_LEVEL);
        assert_eq!(tech_cumulative_quadratic(MAX_UPGRADE_LEVEL + 1), at_max);
        assert_eq!(tech_cumulative_quadratic(u32::MAX), at_max);
        let step_at_max = tech_step_cost_quadratic(MAX_UPGRADE_LEVEL);
        assert_eq!(tech_step_cost_quadratic(u32::MAX), step_at_max);
        assert_eq!(legacy_tech_cumulative(u32::MAX), legacy_tech_cumulative(MAX_UPGRADE_LEVEL));
    }

    // ─── sun_energy_per_tick (prestige) tests ─────────────────────────────

    #[test]
    fn sun_energy_base_is_one() {
        // No regression for the overwhelming majority of players, who have never
        // collapsed anything: an owned sun still pays exactly 1 energy per tick.
        assert_eq!(sun_energy_per_tick(0), 1);
    }

    #[test]
    fn sun_energy_scales_with_prestige() {
        assert_eq!(sun_energy_per_tick(1), 2);
        assert_eq!(sun_energy_per_tick(5), 6);
        assert_eq!(sun_energy_per_tick(100), 101);
    }

    #[test]
    fn prestige_income_accumulates_over_ticks() {
        // 3 suns x 10 ticks at prestige 2 = 3 * 10 * 3 = 90 energy.
        let ticks: u64 = 10;
        let total = ticks * sun_energy_for_owner(3, 2);
        assert_eq!(total, 90);
    }

    #[test]
    fn batched_payout_matches_paying_each_sun() {
        // The whole safety property of the batched tick: one payment for N suns must equal
        // N payments of one sun's worth, at every prestige level. If these ever disagree,
        // `process_sun_production` has silently changed the economy.
        for collapse_count in [0, 1, 2, 7, 100] {
            for suns in [0, 1, 2, 5, 137] {
                let per_sun: u64 = (0..suns).map(|_| sun_energy_per_tick(collapse_count)).sum();
                assert_eq!(
                    sun_energy_for_owner(suns, collapse_count),
                    per_sun,
                    "{suns} suns at prestige {collapse_count}"
                );
            }
        }
    }

    #[test]
    fn an_owner_with_no_suns_earns_nothing() {
        // `process_sun_production` only visits owners it found a sun for, so this is the
        // formula's own guard rather than a reachable state — but a non-zero answer here
        // would mean prestige alone paid out.
        assert_eq!(sun_energy_for_owner(0, 0), 0);
        assert_eq!(sun_energy_for_owner(0, 50), 0);
    }

    // ─── collapse_eligibility tests ───────────────────────────────────────

    #[test]
    fn collapse_threshold_is_1k() {
        // Tripwire: client/src/constants.ts mirrors this by hand. If one moves and the
        // other does not, the collapse button lies about what the server will accept.
        assert_eq!(BLACK_HOLE_COLLAPSE_THRESHOLD, 1000);
        assert_eq!(COLLAPSE_SUN_CONTROL_PCT, 100);
    }

    #[test]
    fn collapse_pays_100_credits() {
        // Same tripwire as above: the wiki and the collapse confirmation both quote this
        // figure from client/src/constants.ts, which mirrors it by hand.
        assert_eq!(COLLAPSE_REWARD_CREDITS, 100);
    }

    #[test]
    fn required_friendly_suns_rounds_up() {
        // Exercises the tunable independently of whatever the constant is set to now.
        assert_eq!(required_friendly_suns_at_pct(11, 90), 10); // 9.9 -> 10
        assert_eq!(required_friendly_suns_at_pct(10, 90), 9);
        assert_eq!(required_friendly_suns_at_pct(1, 90), 1);   // 0.9 -> 1
        assert_eq!(required_friendly_suns_at_pct(0, 90), 0);
        assert_eq!(required_friendly_suns_at_pct(145, 100), 145);
    }

    #[test]
    fn collapse_requires_black_hole_ownership() {
        assert!(collapse_eligibility(false, u32::MAX, 145, 145).is_err());
    }

    #[test]
    fn collapse_requires_megaprobe_threshold() {
        assert!(collapse_eligibility(true, BLACK_HOLE_COLLAPSE_THRESHOLD - 1, 145, 145).is_err());
        assert!(collapse_eligibility(true, BLACK_HOLE_COLLAPSE_THRESHOLD, 145, 145).is_ok());
    }

    #[test]
    fn collapse_requires_full_sun_control() {
        // One sun short of the whole galaxy is not enough at 100%.
        assert!(collapse_eligibility(true, 200_000, 144, 145).is_err());
        assert!(collapse_eligibility(true, 200_000, 145, 145).is_ok());
    }

    #[test]
    fn collapse_counts_neutral_suns_against_you() {
        // 143 friendly + 2 unowned = no control. Neutral suns are in `total` but never
        // in `friendly`, so an unconquered neutral blocks exactly like an enemy.
        assert!(collapse_eligibility(true, 200_000, 143, 145).is_err());
    }

    #[test]
    fn collapse_with_no_suns_is_allowed() {
        // Cannot arise from generation, but it falls out of the arithmetic rather than
        // panicking. Pinned so nobody "fixes" it into a special case.
        assert!(collapse_eligibility(true, BLACK_HOLE_COLLAPSE_THRESHOLD, 0, 0).is_ok());
    }

    #[test]
    fn collapse_rejections_are_distinct() {
        // Guards against a copy-paste in the three error messages — the client surfaces
        // none of them, so a wrong string is invisible until someone reads the logs.
        let no_own = collapse_eligibility(false, 200_000, 145, 145).unwrap_err();
        let no_probes = collapse_eligibility(true, 1, 145, 145).unwrap_err();
        let no_suns = collapse_eligibility(true, 200_000, 1, 145).unwrap_err();
        assert_ne!(no_own, no_probes);
        assert_ne!(no_probes, no_suns);
        assert_ne!(no_own, no_suns);
    }

    #[test]
    fn collapse_checks_ownership_before_everything_else() {
        // A non-owner should be told they don't own it, not how many megaprobes are
        // missing — the latter would leak the garrison of a black hole they don't hold.
        let err = collapse_eligibility(false, 0, 0, 145).unwrap_err();
        assert!(err.contains("own"), "unexpected message: {err}");
    }

    // ─── spawn clearance tests ────────────────────────────────────────────
    //
    // These pin `clear_ring_candidates` against the two ways a faster implementation is
    // likely to break it: testing candidates before the rejection grids are complete (which
    // depends on the order bodies arrive in), and returning early on the first hit (which
    // would collapse every spawn onto one body).

    /// A neutral, non-meteorite body of the galaxy being searched.
    fn ring_body(x: i32, y: i32) -> SpawnBody {
        SpawnBody { x, y, owned: false, in_galaxy: true, meteorite: false }
    }

    /// Positions of the returned candidates, sorted so two runs can be compared as sets.
    fn candidate_set(candidates: &[Vec2]) -> Vec<(i32, i32)> {
        let mut out: Vec<(i32, i32)> = candidates.iter().map(|v| (v.x, v.y)).collect();
        out.sort_unstable();
        out
    }

    /// Distance from the galaxy centre at which the spawn ring starts, as the function
    /// computes it. Derived rather than hard-coded so retuning the frac can't silently
    /// invalidate the boundary tests below.
    fn ring_min_radius() -> i32 {
        (GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS as f64) as i32
    }

    #[test]
    fn owned_planet_rejects_a_candidate_regardless_of_scan_order() {
        // The exact failure a fused build-and-test pass would produce: the owned planet
        // that should reject this candidate sits AFTER it in the slice. Both orderings must
        // reject, or players spawn inside established territory.
        let candidate = ring_body(200, 0);
        let mut owned = ring_body(200, 10); // 10 GU away, well inside SPAWN_ENEMY_CLEAR_RADIUS
        owned.owned = true;

        let owned_last = clear_ring_candidates(&[candidate, owned], &[], 0, 0);
        let owned_first = clear_ring_candidates(&[owned, candidate], &[], 0, 0);

        assert!(owned_last.is_empty(), "candidate survived an owned planet later in the slice");
        assert!(owned_first.is_empty(), "candidate survived an owned planet earlier in the slice");
    }

    #[test]
    fn candidate_set_is_independent_of_body_order() {
        let mut owned = ring_body(-200, 5);
        owned.owned = true;
        let mut meteorite = ring_body(0, 200);
        meteorite.meteorite = true;
        let bodies = [
            ring_body(200, 0),      // clear
            owned,                  // rejects (-200, 0)
            ring_body(-200, 0),     // rejected by `owned`
            meteorite,              // never a home
            ring_body(0, -200),     // clear
            ring_body(50, 0),       // inside the ring
        ];

        let forward = candidate_set(&clear_ring_candidates(&bodies, &[], 0, 0));
        let mut reversed_bodies = bodies;
        reversed_bodies.reverse();
        let reversed = candidate_set(&clear_ring_candidates(&reversed_bodies, &[], 0, 0));
        let mut rotated_bodies = bodies;
        rotated_bodies.rotate_left(3);
        let rotated = candidate_set(&clear_ring_candidates(&rotated_bodies, &[], 0, 0));

        assert_eq!(forward, vec![(0, -200), (200, 0)]);
        assert_eq!(forward, reversed);
        assert_eq!(forward, rotated);
    }

    #[test]
    fn owned_planet_at_exactly_the_clear_radius_rejects() {
        // The check is `<= r2`, so a planet sitting exactly on the radius counts as inside.
        let candidate = ring_body(200, 0);
        let mut owned = ring_body(200 + SPAWN_ENEMY_CLEAR_RADIUS, 0);
        owned.owned = true;
        assert!(clear_ring_candidates(&[candidate, owned], &[], 0, 0).is_empty());
    }

    #[test]
    fn owned_planet_one_beyond_the_clear_radius_does_not_reject() {
        let candidate = ring_body(200, 0);
        let mut owned = ring_body(200 + SPAWN_ENEMY_CLEAR_RADIUS + 1, 0);
        owned.owned = true;
        assert_eq!(
            candidate_set(&clear_ring_candidates(&[candidate, owned], &[], 0, 0)),
            vec![(200, 0)]
        );
    }

    #[test]
    fn home_at_exactly_the_spawn_spacing_is_accepted() {
        // The home check is `< min_dist`, so exactly PLAYER_SPAWN_SPACING away is far enough.
        let candidate = ring_body(200, 0);
        let homes = [(200 + PLAYER_SPAWN_SPACING, 0)];
        assert_eq!(
            candidate_set(&clear_ring_candidates(&[candidate], &homes, 0, 0)),
            vec![(200, 0)]
        );
    }

    #[test]
    fn home_one_inside_the_spawn_spacing_rejects() {
        let candidate = ring_body(200, 0);
        let homes = [(200 + PLAYER_SPAWN_SPACING - 1, 0)];
        assert!(clear_ring_candidates(&[candidate], &homes, 0, 0).is_empty());
    }

    #[test]
    fn an_eliminated_players_home_stops_blocking_spawns() {
        // A decayed guest's `player` row is never deleted and keeps its old `home_x`/`home_y`,
        // so counting it retired that patch of ring permanently — enough of them and the
        // galaxy could never take another spawn even with every planet back to neutral.
        let home = (200 + PLAYER_SPAWN_SPACING - 1, 0);
        assert_eq!(blocking_homes([(true, home.0, home.1)].into_iter()), Vec::new());

        let candidate = ring_body(200, 0);
        let live = blocking_homes([(false, home.0, home.1)].into_iter());
        let dead = blocking_homes([(true, home.0, home.1)].into_iter());
        assert!(clear_ring_candidates(&[candidate], &live, 0, 0).is_empty());
        assert_eq!(
            candidate_set(&clear_ring_candidates(&[candidate], &dead, 0, 0)),
            vec![(200, 0)]
        );
    }

    #[test]
    fn a_live_players_home_still_blocks_alongside_an_eliminated_one() {
        // The filter drops rows, it does not drop the rule: one live home in the list is
        // still enough to reject a candidate inside its spacing.
        let homes = blocking_homes(
            [(true, 0, 0), (false, 200 + PLAYER_SPAWN_SPACING - 1, 0)].into_iter(),
        );
        assert_eq!(homes, vec![(200 + PLAYER_SPAWN_SPACING - 1, 0)]);
        assert!(clear_ring_candidates(&[ring_body(200, 0)], &homes, 0, 0).is_empty());
    }

    #[test]
    fn bodies_inside_the_ring_are_never_candidates() {
        let inside = ring_body(ring_min_radius() - 1, 0);
        let outside = ring_body(ring_min_radius() + 1, 0);
        assert_eq!(
            candidate_set(&clear_ring_candidates(&[inside, outside], &[], 0, 0)),
            vec![(ring_min_radius() + 1, 0)]
        );
    }

    #[test]
    fn owned_and_meteorite_bodies_are_never_candidates_themselves() {
        let mut owned = ring_body(200, 0);
        owned.owned = true;
        let mut meteorite = ring_body(-200, 0);
        meteorite.meteorite = true;
        assert!(clear_ring_candidates(&[owned, meteorite], &[], 0, 0).is_empty());
    }

    #[test]
    fn every_clear_candidate_is_returned_not_just_the_first() {
        // `find_spawn_planet` draws uniformly from this list. An early-exit implementation
        // would return one entry and pin every spawn in the galaxy to the same planet.
        let bodies = [ring_body(200, 0), ring_body(0, 200), ring_body(-200, 0)];
        assert_eq!(clear_ring_candidates(&bodies, &[], 0, 0).len(), 3);
    }

    #[test]
    fn a_planet_in_another_galaxy_never_rejects_a_candidate() {
        // Licenses narrowing the scan to one galaxy: at the closest two galaxies can ever
        // be, their planets are MIN_GAP apart, far outside every rejection radius.
        let min_gap = GALAXY_MIN_SEPARATION - 2 * GALAXY_RADIUS;
        let candidate = ring_body(200, 0);
        let mut foreign = ring_body(200 + min_gap, 0);
        foreign.owned = true;
        foreign.in_galaxy = false;

        assert_eq!(
            candidate_set(&clear_ring_candidates(&[candidate, foreign], &[(200 + min_gap, 0)], 0, 0)),
            vec![(200, 0)]
        );
    }

    #[test]
    fn galaxy_separation_exceeds_every_spawn_rejection_radius() {
        // The invariant the test above rests on. If galaxy spacing is ever retuned below
        // these radii, per-galaxy spawn scanning stops being equivalent to a global one.
        let min_gap = GALAXY_MIN_SEPARATION - 2 * GALAXY_RADIUS;
        assert!(
            min_gap > SPAWN_ENEMY_CLEAR_RADIUS,
            "galaxies are {min_gap} GU apart but enemy territory reaches {SPAWN_ENEMY_CLEAR_RADIUS}"
        );
        assert!(
            min_gap > PLAYER_SPAWN_SPACING,
            "galaxies are {min_gap} GU apart but home spacing reaches {PLAYER_SPAWN_SPACING}"
        );
    }

    #[test]
    fn a_home_outside_the_search_window_never_rejects_a_candidate() {
        // Licenses reading `player` through the `home_x` index over the galaxy's bounding
        // box instead of scanning a table that never loses a row. A candidate lies within
        // GALAXY_RADIUS of the centre and a home rejects one only inside
        // PLAYER_SPAWN_SPACING, so a home the window drops is out of reach of every
        // candidate in the galaxy.
        //
        // Checked against the real rejection grid, not against the arithmetic: the window
        // has to agree with whatever `SpawnRejection` actually does.
        let reach = SPAWN_HOME_SEARCH_REACH;
        // The furthest out a candidate can sit, which is the worst case for the window.
        let candidate = ring_body(GALAXY_RADIUS, 0);
        let inside = candidate_set(&clear_ring_candidates(&[candidate], &[], 0, 0));
        assert_eq!(inside, vec![(candidate.x, 0)], "the candidate is clear with no homes");

        // Every direction, at the first coordinate the window excludes.
        for step in 0..64 {
            let a = step as f64 * std::f64::consts::TAU / 64.0;
            let hx = ((reach + 1) as f64 * a.cos()).round() as i32;
            let hy = ((reach + 1) as f64 * a.sin()).round() as i32;
            assert_eq!(
                candidate_set(&clear_ring_candidates(&[candidate], &[(hx, hy)], 0, 0)),
                inside,
                "a home at ({hx}, {hy}) is outside the window but changed the answer"
            );
        }
    }

    #[test]
    fn center_within_measures_the_separation_it_is_asked_for() {
        // The rejection rule new galaxy placement rests on, now that the centres are read
        // once instead of per candidate point.
        let centers = [(0, 0), (10_000, 0)];
        assert!(center_within(&centers, 5, 5, 100), "a centre 7 GU away is within 100");
        assert!(!center_within(&centers, 5_000, 0, 100), "the midpoint is clear of both");
        // Exactly `dist` away is clear: the test is strict, so touching disks are allowed
        // and `GALAXY_MIN_SEPARATION` is the closest two centres may legitimately sit.
        assert!(!center_within(&[(0, 0)], GALAXY_MIN_SEPARATION, 0, GALAXY_MIN_SEPARATION));
        assert!(center_within(&[(0, 0)], GALAXY_MIN_SEPARATION - 1, 0, GALAXY_MIN_SEPARATION));
        assert!(!center_within(&[], 0, 0, GALAXY_MIN_SEPARATION), "nothing rejects in an empty world");
    }

    #[test]
    fn has_spawn_room_agrees_with_the_candidate_list() {
        // Pins the boolean shortcut to the list the real spawn path draws from, so a future
        // early-exit implementation of `has_spawn_room` cannot answer differently.
        let mut owned = ring_body(200, 5);
        owned.owned = true;
        let mut meteorite = ring_body(0, 200);
        meteorite.meteorite = true;

        let fixtures: Vec<(&str, Vec<SpawnBody>, Vec<(i32, i32)>)> = vec![
            ("empty world", vec![], vec![]),
            ("one clear body", vec![ring_body(200, 0)], vec![]),
            ("only inside the ring", vec![ring_body(50, 0)], vec![]),
            ("blocked by owner", vec![ring_body(200, 0), owned], vec![]),
            ("blocked by home", vec![ring_body(200, 0)], vec![(200, 0)]),
            ("only a meteorite", vec![meteorite], vec![]),
            ("mixed", vec![ring_body(200, 0), meteorite, ring_body(50, 0)], vec![]),
        ];

        for (label, bodies, homes) in fixtures {
            assert_eq!(
                has_spawn_room(&bodies, &homes, 0, 0),
                !clear_ring_candidates(&bodies, &homes, 0, 0).is_empty(),
                "{label}: has_spawn_room disagreed with clear_ring_candidates"
            );
        }
    }

    // ─── planet count tests ───────────────────────────────────────────────

    #[test]
    fn meteorites_do_not_count_toward_planet_count() {
        // Meteorites expire on their own timer, so holding one is not a holding. No e2e test
        // can cover this: a test player never captures a meteorite, so the exclusion would
        // look correct even if it were dropped entirely.
        let meteorites: HashSet<u64> = [7u64, 9].into_iter().collect();
        assert_eq!(countable_planets([1u64, 2, 7, 9].into_iter(), &meteorites), 2);
    }

    #[test]
    fn planet_count_is_every_owned_body_when_no_meteorites_are_held() {
        let none: HashSet<u64> = HashSet::new();
        assert_eq!(countable_planets([1u64, 2, 3].into_iter(), &none), 3);
        assert_eq!(countable_planets(std::iter::empty(), &none), 0);
    }

    #[test]
    fn a_player_holding_only_meteorites_counts_zero_planets() {
        let meteorites: HashSet<u64> = [4u64, 5].into_iter().collect();
        assert_eq!(countable_planets([4u64, 5].into_iter(), &meteorites), 0);
    }

    // ─── quest condition tests ────────────────────────────────────────────

    /// A fresh spawn holds one planet at level 1 and no sun: nothing is claimable yet.
    #[test]
    fn a_fresh_spawn_satisfies_no_quest() {
        for kind in QUEST_KINDS {
            assert!(
                !quest_satisfied(kind, 1, 0, || 1),
                "quest {kind} was satisfied at spawn"
            );
        }
    }

    #[test]
    fn taking_a_second_planet_satisfies_the_conquer_quest() {
        assert!(!quest_satisfied(QUEST_CONQUER_PLANET, 1, 0, || 1));
        assert!(quest_satisfied(QUEST_CONQUER_PLANET, 2, 0, || 1));
    }

    #[test]
    fn the_upgrade_quest_needs_a_planet_above_level_one() {
        assert!(!quest_satisfied(QUEST_UPGRADE_PLANET, 9, 0, || 1));
        assert!(quest_satisfied(QUEST_UPGRADE_PLANET, 1, 0, || 2));
    }

    #[test]
    fn the_sun_quest_needs_one_sun() {
        assert!(!quest_satisfied(QUEST_CONQUER_SUN, 20, 0, || 10));
        assert!(quest_satisfied(QUEST_CONQUER_SUN, 1, 1, || 1));
    }

    /// The planet scan behind `max_planet_level` is the expensive part of `evaluate_quests`,
    /// and it runs on every capture. Only the upgrade quest may pay for it.
    #[test]
    fn the_counter_backed_quests_never_read_the_planet_level() {
        for kind in [QUEST_CONQUER_PLANET, QUEST_CONQUER_SUN] {
            quest_satisfied(kind, 5, 1, || panic!("quest {kind} scanned planet levels"));
        }
    }

    #[test]
    fn an_unknown_quest_kind_is_never_satisfied() {
        // Guards the client/server mirror: a kind only the client knows about must not be
        // silently treated as done (and paid for) by a stale server.
        assert!(!quest_satisfied(99, u32::MAX, u32::MAX, || u32::MAX));
    }

    // ─── galaxy provisioning decision tests ───────────────────────────────

    #[test]
    fn a_world_with_no_ready_galaxy_needs_one() {
        assert!(needs_new_galaxy(None, || false));
        assert!(needs_new_galaxy(None, || true));
    }

    #[test]
    fn provisioning_starts_at_exactly_the_prep_threshold() {
        // The check is `>=`, so the threshold itself already triggers a fresh galaxy.
        assert!(needs_new_galaxy(Some(GALAXY_PREP_THRESHOLD), || true));
    }

    #[test]
    fn a_filling_world_with_room_to_spawn_needs_nothing() {
        assert!(!needs_new_galaxy(Some(GALAXY_PREP_THRESHOLD - 0.01), || true));
    }

    #[test]
    fn a_saturated_ring_needs_a_galaxy_even_well_below_the_threshold() {
        // Ring saturation is not the same as occupancy: a handful of spawns can exhaust the
        // ring while the galaxy is still almost entirely neutral.
        assert!(needs_new_galaxy(Some(0.01), || false));
    }

    #[test]
    fn the_ring_search_is_skipped_once_the_threshold_decides() {
        // The ring search walks a galaxy's planets and is the most expensive thing the
        // maintenance tick does. Past the prep threshold the answer cannot change the outcome,
        // so it must not be asked at all — that laziness is the entire point of taking a
        // closure here rather than a bool.
        let asked = std::cell::Cell::new(0u32);
        let probe = || {
            asked.set(asked.get() + 1);
            true
        };

        assert!(needs_new_galaxy(Some(GALAXY_PREP_THRESHOLD), probe));
        assert_eq!(asked.get(), 0, "ring search ran even though the threshold already decided");

        let probe2 = || {
            asked.set(asked.get() + 1);
            true
        };
        assert!(!needs_new_galaxy(Some(GALAXY_PREP_THRESHOLD - 0.01), probe2));
        assert_eq!(asked.get(), 1, "ring search was skipped when it was the deciding factor");
    }

    #[test]
    fn spawnable_excludes_galaxies_at_capacity() {
        // `<` is strict, so a galaxy sitting exactly at the cap is full.
        let fracs = [(1, GALAXY_OCCUPANCY_FULL), (2, GALAXY_OCCUPANCY_FULL - 0.01)];
        assert_eq!(spawnable_ordered(&fracs), vec![2]);
    }

    #[test]
    fn spawnable_is_ordered_emptiest_first() {
        let fracs = [(1, 0.4), (2, 0.1), (3, 0.25)];
        assert_eq!(spawnable_ordered(&fracs), vec![2, 3, 1]);
    }

    #[test]
    fn spawnable_keeps_input_order_for_equal_occupancy() {
        // `resolve_spawn` takes the first entry with ring room. The sort must be stable, or
        // equally empty galaxies swap places between ticks and joining players follow.
        //
        // The tie run is deliberately longer than 20 entries: `sort_unstable` degrades to an
        // insertion sort below that, which is stable by accident, so a short fixture would
        // pass against either sort and prove nothing.
        let mut fracs: Vec<(u64, f64)> = (0..40u64).map(|i| (100 - i, 0.2)).collect();
        fracs.push((1, 0.1));

        let expected: Vec<u64> = std::iter::once(1).chain((0..40u64).map(|i| 100 - i)).collect();
        assert_eq!(spawnable_ordered(&fracs), expected);
    }

    #[test]
    fn readiest_fraction_is_the_minimum_or_none() {
        assert_eq!(readiest_fraction(&[]), None);
        assert_eq!(readiest_fraction(&[0.4, 0.1, 0.25]), Some(0.1));
        assert_eq!(readiest_fraction(&[0.3]), Some(0.3));
    }

    // ─── meteorite placement tests ────────────────────────────────────────

    #[test]
    fn meteorite_placement_stays_inside_the_disk() {
        // Sweep the roll space; every offset must satisfy dx² + dy² <= R². The rim rolls
        // are the ones that matter — `round` can push a point one unit past the edge, and
        // a meteorite outside the disk would sit in the void between galaxies.
        for i in 0..=100u32 {
            for j in 0..=100u32 {
                let (dx, dy) = disk_offset_from_rolls(i as f64 / 100.0, j as f64 / 100.0, GALAXY_RADIUS);
                assert!(
                    dx * dx + dy * dy <= GALAXY_RADIUS * GALAXY_RADIUS,
                    "({dx}, {dy}) escaped the disk for rolls ({i}, {j})"
                );
            }
        }
    }

    #[test]
    fn meteorite_placement_is_area_uniform_not_core_biased() {
        // `sqrt(u1)` is what makes this uniform over area rather than over radius. Half
        // the disk's area lies outside r = R/√2 (the spawn ring), so half the placements
        // must land there. Without the sqrt only ~29% would, and most meteorites would
        // appear in the core behind a 200-1000 probe garrison.
        let ring2 = (GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS as f64).powi(2);
        let samples = 1000;
        let in_ring = (0..samples)
            .filter(|i| {
                let u1 = (*i as f64 + 0.5) / samples as f64;
                let (dx, dy) = disk_offset_from_rolls(u1, 0.123, GALAXY_RADIUS);
                (dx * dx + dy * dy) as f64 >= ring2
            })
            .count();
        let frac = in_ring as f64 / samples as f64;
        assert!((frac - 0.5).abs() < 0.02, "expected ~50% in the spawn ring, got {frac}");
    }

    #[test]
    fn meteorite_garrison_scales_toward_the_core() {
        // The reward is fixed at 1 credit, so distance from the core is the entire price
        // curve: a rim meteorite is a free grab, a core one is a siege. This pins the
        // bounds `initial_neutral_probe_count` rolls between at each end.
        assert_eq!(core_proximity(0, 0, 0, 0), 1.0);
        assert_eq!(core_proximity(GALAXY_RADIUS, 0, 0, 0), 0.0);
        // Anywhere in the outer spawn ring the band is flat at the rim values.
        let ring_edge = (GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS as f64).ceil() as i32;
        assert_eq!(core_proximity(ring_edge, 0, 0, 0), 0.0);
        assert!(NEUTRAL_PROBE_RIM_MAX < NEUTRAL_PROBE_CORE_MIN);
    }

    #[test]
    fn meteorite_steady_state_fits_under_the_cap() {
        // Four alive per galaxy at equilibrium (60 min life / 15 min interval). The cap is
        // only a drift guard, so it must stay clear of the steady state — set them equal
        // and the spawner starts dropping meteorites on the boundary tick.
        let steady = (METEORITE_LIFETIME_MS / METEORITE_SPAWN_INTERVAL_MS) as usize;
        assert!(
            METEORITE_MAX_PER_GALAXY > steady,
            "cap {METEORITE_MAX_PER_GALAXY} does not clear the steady state {steady}"
        );
    }

    // ─── referral tests ───────────────────────────────────────────────────

    #[test]
    fn referral_pays_only_at_or_past_the_bar() {
        assert!(!referral_payable(false, 0));
        assert!(!referral_payable(false, REFERRAL_QUALIFY_TOTAL_ENERGY - 1));
        assert!(referral_payable(false, REFERRAL_QUALIFY_TOTAL_ENERGY));
        assert!(referral_payable(false, REFERRAL_QUALIFY_TOTAL_ENERGY * 10));
    }

    #[test]
    fn referral_never_pays_twice() {
        // `paid` is the only thing standing between the once-a-minute sweep and an
        // unbounded credit faucet: the row stays visible to `process_referral_rewards`
        // until it flips, and the invitee's energy only keeps climbing.
        assert!(!referral_payable(true, REFERRAL_QUALIFY_TOTAL_ENERGY));
        assert!(!referral_payable(true, u64::MAX));
    }

    #[test]
    fn referral_code_alphabet_has_no_ambiguous_glyphs() {
        // A code gets read aloud and retyped, so the glyph pairs that get confused must
        // not be in it at all.
        for bad in b"IO01" {
            assert!(
                !REFERRAL_CODE_ALPHABET.contains(bad),
                "{} is ambiguous and must not be in the alphabet",
                *bad as char
            );
        }
        assert_eq!(REFERRAL_CODE_ALPHABET.len(), 32);
        assert!(REFERRAL_CODE_ALPHABET.iter().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()));
    }

    #[test]
    fn sanitize_referral_code_normalizes_case_and_whitespace() {
        // Links get pasted with stray spaces and typed in lowercase; both must resolve.
        let canonical = referral_code_from_indices(&[0, 1, 2, 3, 4, 5]);
        assert_eq!(sanitize_referral_code(&canonical), Some(canonical.clone()));
        assert_eq!(sanitize_referral_code(&canonical.to_lowercase()), Some(canonical.clone()));
        assert_eq!(sanitize_referral_code(&format!("  {canonical} ")), Some(canonical));
    }

    #[test]
    fn sanitize_referral_code_rejects_malformed_input() {
        assert_eq!(sanitize_referral_code(""), None);
        assert_eq!(sanitize_referral_code("ABCDE"), None); // too short
        assert_eq!(sanitize_referral_code("ABCDEFG"), None); // too long
        assert_eq!(sanitize_referral_code("ABC-EF"), None); // not in the alphabet
        assert_eq!(sanitize_referral_code("ABCDEÜ"), None); // multi-byte, and not ASCII
        // The ambiguous glyphs are rejected rather than mapped onto their lookalikes: a
        // code containing one was never issued, so accepting it would only mask a typo.
        assert_eq!(sanitize_referral_code("ABCDE0"), None);
        assert_eq!(sanitize_referral_code("ABCDEO"), None);
    }

    #[test]
    fn generated_codes_round_trip_through_the_sanitizer() {
        // The generator and the parser are the two halves of one contract. If either
        // drifts — a longer code, a glyph added to the alphabet — every link this build
        // hands out stops resolving, and nothing else in the suite would notice.
        for start in 0..REFERRAL_CODE_ALPHABET.len() {
            let indices: Vec<usize> = (0..REFERRAL_CODE_LEN).map(|i| start + i * 7).collect();
            let code = referral_code_from_indices(&indices);
            assert_eq!(code.len(), REFERRAL_CODE_LEN);
            assert_eq!(sanitize_referral_code(&code), Some(code.clone()), "{code} failed to round trip");
        }
    }

    // ─── command preset tests ─────────────────────────────────────────────

    #[test]
    fn sanitize_preset_name_trims_and_keeps_the_rest() {
        assert_eq!(sanitize_preset_name("Low planets"), Some("Low planets".to_string()));
        assert_eq!(sanitize_preset_name("  Low planets  "), Some("Low planets".to_string()));
        assert_eq!(sanitize_preset_name("Sonnenfeger"), Some("Sonnenfeger".to_string()));
    }

    #[test]
    fn sanitize_preset_name_rejects_what_it_cannot_render() {
        assert_eq!(sanitize_preset_name(""), None);
        assert_eq!(sanitize_preset_name("   "), None);
        assert_eq!(sanitize_preset_name("\n\t"), None);
    }

    #[test]
    fn sanitize_preset_name_strips_control_characters() {
        // A newline inside the name would break the row it renders in, so it goes rather
        // than the whole name being refused.
        assert_eq!(sanitize_preset_name("Low\nplanets"), Some("Lowplanets".to_string()));
        assert_eq!(sanitize_preset_name("Low\u{7}"), Some("Low".to_string()));
    }

    #[test]
    fn preset_name_length_is_counted_in_characters() {
        // The reducer's own check, mirrored here because a byte-length check would refuse
        // a name that fits the panel in any language with multi-byte letters.
        let name = "ü".repeat(MAX_PRESET_NAME_LENGTH);
        assert_eq!(name.chars().count(), MAX_PRESET_NAME_LENGTH);
        assert!(name.len() > MAX_PRESET_NAME_LENGTH);
    }

    // ─── browser attestation tests ────────────────────────────────────────

    #[test]
    fn attestation_expiry_is_strictly_in_the_future() {
        let t = |ms: i64| Timestamp::from_micros_since_unix_epoch(ms * 1000);
        // Matches how `require_feature` reads a subscription: the instant it equals `now`
        // it has run out, so a zero-length pass never grants anything.
        assert!(attestation_fresh(t(1000), t(999)));
        assert!(!attestation_fresh(t(1000), t(1000)));
        assert!(!attestation_fresh(t(1000), t(1001)));
    }

    #[test]
    fn attestation_ttl_is_clamped_to_what_the_module_will_honour() {
        // Express proposes the TTL, so a misconfigured environment variable must not be
        // able to mint a pass that outlives the abuse it is meant to price.
        assert_eq!(clamp_attestation_ttl(0), ATTESTATION_TTL_MIN_MS);
        assert_eq!(clamp_attestation_ttl(u64::MAX), ATTESTATION_TTL_MAX_MS);
        assert_eq!(clamp_attestation_ttl(30 * 60 * 1000), 30 * 60 * 1000);
        assert!(ATTESTATION_TTL_MIN_MS < ATTESTATION_TTL_MAX_MS);
    }

    // ─── guest entry tests ────────────────────────────────────────────────

    #[test]
    fn sanitize_fingerprint_rejects_what_it_cannot_key_on() {
        assert_eq!(sanitize_fingerprint("abc123"), Some("abc123".to_string()));
        assert_eq!(sanitize_fingerprint("  abc123 "), Some("abc123".to_string()));
        assert_eq!(sanitize_fingerprint(""), None);
        assert_eq!(sanitize_fingerprint("   "), None);
        assert_eq!(sanitize_fingerprint("abc-123"), None);
        assert_eq!(sanitize_fingerprint("abcü"), None);
        assert_eq!(sanitize_fingerprint(&"a".repeat(MAX_FINGERPRINT_LEN)).is_some(), true);
        assert_eq!(sanitize_fingerprint(&"a".repeat(MAX_FINGERPRINT_LEN + 1)), None);
    }

    #[test]
    fn an_existing_player_enters_whatever_the_fingerprint_says() {
        // The first branch, and the reason a fingerprint that stops computing (a browser
        // update, a changed screen) never locks out somebody who is already playing.
        for (fp_present, fp_owned_by_other) in [(true, false), (true, true), (false, false)] {
            assert_eq!(
                guest_entry(true, false, false, fp_present, fp_owned_by_other),
                GuestEntry::Resume,
            );
            assert_eq!(
                guest_entry(true, true, false, fp_present, fp_owned_by_other),
                GuestEntry::Respawn,
            );
        }
    }

    #[test]
    fn a_fresh_device_with_its_own_fingerprint_gets_a_guest() {
        assert_eq!(guest_entry(false, false, false, true, false), GuestEntry::Create);
    }

    #[test]
    fn no_fingerprint_means_no_guest() {
        // The cap cannot be applied, and waving it through made a privacy browser one guest
        // per storage clear.
        assert_eq!(guest_entry(false, false, false, false, false), GuestEntry::RequireAccount);
    }

    #[test]
    fn a_fingerprint_owned_by_somebody_else_is_refused_not_resumed() {
        // This used to alias the device onto the account the fingerprint pointed at. A
        // visitorId is a fuzzy hash, so that handed a colliding stranger the empire — and
        // through verify_email's SIGN UP branch, the account's email as well.
        assert_eq!(guest_entry(false, false, false, true, true), GuestEntry::DeviceTaken);
    }

    #[test]
    fn both_refusals_carry_their_marker() {
        // The client tells the two apart by these substrings and shows a translated line for
        // each. Rewording a message without its marker degrades silently to the raw English.
        assert!(GUEST_NEEDS_ACCOUNT_ERR.contains(GUEST_NEEDS_ACCOUNT_MARKER));
        assert!(GUEST_DEVICE_TAKEN_ERR.contains(GUEST_DEVICE_TAKEN_MARKER));
        assert!(!GUEST_NEEDS_ACCOUNT_ERR.contains(GUEST_DEVICE_TAKEN_MARKER));
        assert!(!GUEST_DEVICE_TAKEN_ERR.contains(GUEST_NEEDS_ACCOUNT_MARKER));
    }

    #[test]
    fn a_verified_address_outranks_the_device_cap() {
        // What makes both refusals recoverable: the player registers, comes back through
        // here and gets their own account. It must hold for the collision case too, or a
        // device that collides with somebody would have no way in at all.
        assert_eq!(guest_entry(false, false, true, false, false), GuestEntry::Create);
        assert_eq!(guest_entry(false, false, true, true, true), GuestEntry::Create);
    }

    // ─── compute_production tests ─────────────────────────────────────────

    #[test]
    fn production_no_elapsed_time() {
        let (count, consumed) = compute_production(5, 1, true, 0);
        assert_eq!(count, 5);
        assert_eq!(consumed, 0);
    }

    #[test]
    fn production_partial_interval_no_tick() {
        // 30s elapsed, interval is 60s → no tick
        let (count, consumed) = compute_production(5, 1, true, 30_000);
        assert_eq!(count, 5);
        assert_eq!(consumed, 0);
    }

    #[test]
    fn production_one_tick() {
        // 60s elapsed, level 1 (1 probe/min), start at 5 → 6
        let (count, consumed) = compute_production(5, 1, true, 60_000);
        assert_eq!(count, 6);
        assert_eq!(consumed, 60_000);
    }

    #[test]
    fn production_grows_unbounded() {
        // No capacity: 20 ticks at level 1 (1/min), start at 5 → 25.
        let (count, consumed) = compute_production(5, 1, true, 20 * 60_000);
        assert_eq!(count, 25);
        assert_eq!(consumed, 20 * 60_000);
    }

    #[test]
    fn production_scales_by_level() {
        // Level 3 makes 3/min: 0 + 10 ticks · 3 = 30.
        let (count, consumed) = compute_production(0, 3, true, 10 * 60_000);
        assert_eq!(count, 30);
        assert_eq!(consumed, 10 * 60_000);
        // Level 10 makes 10/min: 0 + 5 ticks · 10 = 50.
        let (count10, _) = compute_production(0, 10, true, 5 * 60_000);
        assert_eq!(count10, 50);
    }

    #[test]
    fn production_grows_from_any_start() {
        // No cap, no decay: a high starting count keeps growing.
        let (count, consumed) = compute_production(15, 1, true, 3 * 60_000);
        assert_eq!(count, 18);
        assert_eq!(consumed, 3 * 60_000);
    }

    #[test]
    fn production_no_owner_no_growth() {
        // Unowned planet: no growth
        let (count, consumed) = compute_production(5, 1, false, 10 * 60_000);
        assert_eq!(count, 5);
        assert_eq!(consumed, 10 * 60_000);
    }

    #[test]
    fn production_zero_rate_no_growth() {
        // A meteorite is owned but `effective_interval_and_rate` gives it rate 0, so the
        // garrison stays put while the tick still advances by the consumed intervals.
        let (count, consumed) =
            compute_production_with_interval(5, 0, true, 10 * 60_000, PROBE_PRODUCTION_INTERVAL_MS);
        assert_eq!(count, 5);
        assert_eq!(consumed, 10 * 60_000);
    }

    #[test]
    fn production_partial_plus_full() {
        // 90s elapsed = 1 full tick + 30s partial. Only 1 tick consumed.
        let (count, consumed) = compute_production(5, 1, true, 90_000);
        assert_eq!(count, 6);
        assert_eq!(consumed, 60_000);
    }

    // ─── compute_automation_threshold tests ─────────────────────────────

    #[test]
    fn threshold_attack_only() {
        // Attack fires at the flat ATTACK_AUTOMATION_THRESHOLD, independent of level.
        assert_eq!(compute_automation_threshold(1, true, false), Some(ATTACK_AUTOMATION_THRESHOLD));
    }

    #[test]
    fn threshold_attack_independent_of_level() {
        assert_eq!(compute_automation_threshold(3, true, false), Some(ATTACK_AUTOMATION_THRESHOLD));
    }

    #[test]
    fn threshold_upgrade_only() {
        // Upgrade fires once the planet can afford the upgrade: upgrade_cost(1) = 100.
        assert_eq!(compute_automation_threshold(1, false, true), Some(100));
    }

    #[test]
    fn threshold_no_automation() {
        assert_eq!(compute_automation_threshold(1, false, false), None);
    }

    #[test]
    fn threshold_max_level_upgrade() {
        // At max level, upgrade not possible → None (only upgrade set)
        assert_eq!(compute_automation_threshold(MAX_LEVEL, false, true), None);
    }

    #[test]
    fn threshold_both_takes_the_lower() {
        // Level 1: upgrade_cost(1)=100 fires before the attack threshold (1000).
        assert_eq!(compute_automation_threshold(1, true, true), Some(100));
    }

    // ─── compute_schedule_delay_ms tests ──────────────────────────────────

    #[test]
    fn schedule_attack_from_zero_probes() {
        // Level 1 (1/min), 0 probes. Attack threshold 1000 → 1000 ticks.
        let delay = compute_schedule_delay_ms(0, 1, true, 0, true, false);
        assert_eq!(delay, Some(ATTACK_AUTOMATION_THRESHOLD as u64 * 60_000));
    }

    #[test]
    fn schedule_attack_already_at_threshold() {
        // Already at the attack threshold → fire immediately (delay = consumed_ms = 0).
        let delay = compute_schedule_delay_ms(ATTACK_AUTOMATION_THRESHOLD, 1, true, 0, true, false);
        assert_eq!(delay, Some(0));
    }

    #[test]
    fn schedule_attack_with_partial_progress_preserved() {
        // Level 1, 7 probes, attack threshold 1000 → need 993 → 993·60000.
        let delay = compute_schedule_delay_ms(7, 1, true, 0, true, false);
        assert_eq!(delay, Some(993 * 60_000));
    }

    #[test]
    fn schedule_upgrade_fires_at_cost() {
        // Level 1, upgrade_cost=100, 0 probes, 1/min → 100 ticks.
        let delay = compute_schedule_delay_ms(0, 1, true, 0, false, true);
        assert_eq!(delay, Some(100 * 60_000));
    }

    #[test]
    fn schedule_upgrade_higher_level_uses_rate() {
        // Level 2: upgrade_cost=400, rate=2/min → ceil(400/2)=200 ticks.
        let delay = compute_schedule_delay_ms(0, 2, true, 0, false, true);
        assert_eq!(delay, Some(200 * 60_000));
    }

    #[test]
    fn schedule_attack_higher_level_uses_rate() {
        // Level 3: attack threshold 1000, rate=3/min → ceil(1000/3)=334 ticks.
        let delay = compute_schedule_delay_ms(0, 3, true, 0, true, false);
        assert_eq!(delay, Some(334 * 60_000));
    }

    #[test]
    fn schedule_no_automation() {
        // Neither attack nor upgrade → None
        let delay = compute_schedule_delay_ms(5, 1, true, 0, false, false);
        assert_eq!(delay, None);
    }

    #[test]
    fn schedule_max_level_upgrade_only() {
        // At max level, upgrade not possible → None
        let delay = compute_schedule_delay_ms(5, MAX_LEVEL, true, 0, false, true);
        assert_eq!(delay, None);
    }

    // ─── Scenario: full attack cycle timing ──────────────────────────────

    #[test]
    fn full_cycle_attack_drain_and_refill() {
        // Level 1 planet, attack threshold = 1000.
        // 1) Attack fires when at 1000. Planet drained to 0, last_update_tick=T.
        // 2) Schedule next attack: from 0 probes, 0 elapsed → 1000 ticks.
        let delay = compute_schedule_delay_ms(0, 1, true, 0, true, false);
        assert_eq!(delay, Some(ATTACK_AUTOMATION_THRESHOLD as u64 * 60_000));

        // 3) Scheduler fires after 1000 minutes; production reaches the threshold.
        let (probes, consumed) = compute_production(0, 1, true, ATTACK_AUTOMATION_THRESHOLD as u64 * 60_000);
        assert_eq!(probes, ATTACK_AUTOMATION_THRESHOLD);
        assert_eq!(consumed, ATTACK_AUTOMATION_THRESHOLD as u64 * 60_000);
    }

    #[test]
    fn full_cycle_with_intermediate_arrival() {
        // Level 1 planet, attack threshold 1000, probe_count=0 at T0.
        // At T0+150000 (2.5 ticks) a friendly swarm arrives with 3 probes.
        let (probes_at_arrival, consumed_at_arrival) = compute_production(0, 1, true, 150_000);
        assert_eq!(probes_at_arrival, 2); // 2 full ticks at 1/min
        assert_eq!(consumed_at_arrival, 120_000);

        // After arrival: probe_count = 2 + 3 = 5, last_update_tick = T0 + 120000.
        let new_probe_count = probes_at_arrival + 3;
        assert_eq!(new_probe_count, 5);

        // reschedule: from 5 probes, need 995 more to reach the 1000 threshold.
        let delay = compute_schedule_delay_ms(5, 1, true, 30_000, true, false);
        assert_eq!(delay, Some(995 * 60_000));
    }

    #[test]
    fn scheduler_fires_1ms_early_harmless_reschedule() {
        // Upgrade automation, level 1, upgrade_cost=100. probe_count=0 at T0,
        // schedule at T0+100*60000. Scheduler fires 1ms early.
        let (probes, consumed) = compute_production(0, 1, true, 100 * 60_000 - 1);
        assert_eq!(probes, 99); // only 99 ticks completed
        assert_eq!(consumed, 99 * 60_000);

        // Condition not met (99 < 100). Reschedule: need 1 more, elapsed-in-tick 59999.
        let delay = compute_schedule_delay_ms(99, 1, true, 59_999, false, true);
        assert_eq!(delay, Some(60_000));
        // Reschedule lands at (T0+99*60000) + 60000 = T0+100*60000. Same as original. ✓
    }

    #[test]
    fn scheduler_fires_late_still_works() {
        // Upgrade automation, level 1, threshold 100. Scheduler fires 15s late.
        let (probes, consumed) = compute_production(0, 1, true, 100 * 60_000 + 15_000);
        assert_eq!(probes, 100); // 100 ticks completed (threshold reached)
        assert_eq!(consumed, 100 * 60_000);
        // Upgrade fires immediately — 15s late but still fires. ✓
    }

    // ─── swarm_speed_multiplier / compute_travel_time_ms tests ────────────

    #[test]
    fn swarm_speed_multiplier_table() {
        // Linear from 0.25× at the core to 4× at the rim (GALAXY_RADIUS). Galaxy at origin.
        let approx = |a: f64, b: f64| (a - b).abs() < 0.01;
        assert!(approx(swarm_speed_multiplier(0, 0, 0, 0), 0.25));
        assert!(approx(swarm_speed_multiplier(GALAXY_RADIUS, 0, 0, 0), 4.0));
        assert!(approx(swarm_speed_multiplier(0, GALAXY_RADIUS, 0, 0), 4.0));
        // Core-proximity ramps over the spawn ring, whose inner edge is at
        // GALAXY_SPAWN_MIN_RADIUS_FRAC·R = R/√2 ≈ 181.02 (the ring is 50% of the disk area),
        // flat beyond it. At half-radius (128): proximity = 1 - 128/181.02 = 0.292893, so
        // speed = 4 - 3.75·0.292893 = 2.901650.
        assert!(approx(swarm_speed_multiplier(GALAXY_RADIUS / 2, 0, 0, 0), 2.901650));
        // Ramp midpoint (90 ≈ half the ring inner radius): proximity = 1 - 90/181.02 =
        // 0.502816, so speed = 4 - 3.75·0.502816 = 2.114439.
        let band_mid = (GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS as f64 / 2.0) as i32;
        assert!(approx(swarm_speed_multiplier(band_mid, 0, 0, 0), 2.114439));
        // Beyond the rim clamps to 4× (does not exceed).
        assert!(approx(swarm_speed_multiplier(GALAXY_RADIUS * 2, 0, 0, 0), 4.0));
    }

    #[test]
    fn travel_time_scales_with_distance_from_center() {
        // At the rim (4×) a swarm covers the same distance ~4× faster than baseline.
        assert_eq!(
            compute_travel_time_ms(10.0, GALAXY_RADIUS, 0, 0, 0),
            (10.0 * PROBE_PRODUCTION_INTERVAL_MS as f64 / 4.0) as u64
        );
        // At the core (0.25×) it takes ~4× longer than baseline.
        assert_eq!(
            compute_travel_time_ms(10.0, 0, 0, 0, 0),
            (10.0 * PROBE_PRODUCTION_INTERVAL_MS as f64 / 0.25) as u64
        );
    }

    // ─── resolve_combat tests ─────────────────────────────────────────────

    #[test]
    fn combat_friendly_reinforcement() {
        let owner = Identity::from_byte_array([1; 32]);
        let (count, result_owner) = resolve_combat(5, Some(owner), 3, owner, false);
        assert_eq!(count, 8);
        assert_eq!(result_owner, Some(owner));
    }

    #[test]
    fn combat_reinforcement_saturates_instead_of_wrapping() {
        // Stockpiling toward BLACK_HOLE_COLLAPSE_THRESHOLD pushes ~1e7 probes through
        // this branch, and probe counts have no cap at all. Wrapping would hand an
        // attacker an empty garrison.
        let owner = Identity::from_byte_array([1; 32]);
        let (count, result_owner) = resolve_combat(u32::MAX - 1, Some(owner), 100, owner, false);
        assert_eq!(count, u32::MAX);
        assert_eq!(result_owner, Some(owner));
    }

    #[test]
    fn combat_attacker_wins() {
        let defender = Identity::from_byte_array([1; 32]);
        let attacker = Identity::from_byte_array([2; 32]);
        let (count, result_owner) = resolve_combat(5, Some(defender), 8, attacker, false);
        assert_eq!(count, 3); // 8 - 5
        assert_eq!(result_owner, Some(attacker));
    }

    #[test]
    fn combat_defender_holds() {
        let defender = Identity::from_byte_array([1; 32]);
        let attacker = Identity::from_byte_array([2; 32]);
        let (count, result_owner) = resolve_combat(10, Some(defender), 4, attacker, false);
        assert_eq!(count, 6); // 10 - 4
        assert_eq!(result_owner, Some(defender));
    }

    #[test]
    fn combat_equal_forces_defender_holds() {
        let defender = Identity::from_byte_array([1; 32]);
        let attacker = Identity::from_byte_array([2; 32]);
        let (count, result_owner) = resolve_combat(5, Some(defender), 5, attacker, false);
        assert_eq!(count, 0);
        assert_eq!(result_owner, Some(defender));
    }

    #[test]
    fn combat_attack_unowned_planet() {
        let attacker = Identity::from_byte_array([2; 32]);
        let (count, result_owner) = resolve_combat(3, None, 7, attacker, false);
        assert_eq!(count, 4); // 7 - 3
        assert_eq!(result_owner, Some(attacker));
    }

    #[test]
    fn combat_attack_unowned_loses() {
        let attacker = Identity::from_byte_array([2; 32]);
        let (count, result_owner) = resolve_combat(10, None, 4, attacker, false);
        assert_eq!(count, 6);
        assert_eq!(result_owner, None);
    }

    // ─── resolve_planet_combat (Defense / Toughness) tests ────────────────

    #[test]
    fn planet_combat_no_upgrades_matches_plain() {
        let attacker = Identity::from_byte_array([2; 32]);
        let defender = Identity::from_byte_array([1; 32]);
        // No defense/toughness → identical to resolve_combat.
        let (count, owner) = resolve_planet_combat(10, Some(defender), 4, attacker, false, 0, 0);
        assert_eq!(count, 6);
        assert_eq!(owner, Some(defender));
    }

    #[test]
    fn planet_combat_defense_lets_defender_hold() {
        let attacker = Identity::from_byte_array([2; 32]);
        let defender = Identity::from_byte_array([1; 32]);
        // 100 defenders at Defense 100 → effective 200; a 150-probe attack that would
        // otherwise break through is repelled.
        let (count, owner) = resolve_planet_combat(100, Some(defender), 150, attacker, false, 100, 0);
        assert_eq!(owner, Some(defender));
        // 200 effective - 150 = 50 effective → 50 / 2 = 25 real probes.
        assert_eq!(count, 25);
    }

    #[test]
    fn planet_combat_defense_absorbs_before_capture() {
        let attacker = Identity::from_byte_array([2; 32]);
        let defender = Identity::from_byte_array([1; 32]);
        // 100 defenders at Defense 100 → effective 200; 250 attackers still win but
        // leave only 250 - 200 = 50 behind.
        let (count, owner) = resolve_planet_combat(100, Some(defender), 250, attacker, false, 100, 0);
        assert_eq!(owner, Some(attacker));
        assert_eq!(count, 50);
    }

    #[test]
    fn planet_combat_toughness_recovers_losses() {
        let attacker = Identity::from_byte_array([2; 32]);
        let defender = Identity::from_byte_array([1; 32]);
        // No defense, Toughness 100: 100 defenders vs 40 attackers holds at 60, and
        // 50% of the 40 lost (20) are recovered → 80.
        let (count, owner) = resolve_planet_combat(100, Some(defender), 40, attacker, false, 0, 100);
        assert_eq!(owner, Some(defender));
        assert_eq!(count, 80);
    }

    #[test]
    fn planet_combat_no_bonus_on_reinforcement() {
        let owner = Identity::from_byte_array([1; 32]);
        // Friendly reinforcement ignores defensive upgrades entirely.
        let (count, result_owner) = resolve_planet_combat(5, Some(owner), 3, owner, false, 100, 100);
        assert_eq!(count, 8);
        assert_eq!(result_owner, Some(owner));
    }

    // ─── Multi-level upgrade automation tests ─────────────────────────────

    /// Simulate the upgrade loop logic from reschedule_planet_automation
    fn simulate_multi_upgrade(start_level: u32, start_probes: u32) -> (u32, u32) {
        let mut probes_left = start_probes;
        let mut new_level = start_level;
        while new_level < MAX_LEVEL {
            let cost = upgrade_cost(new_level);
            if probes_left >= cost {
                probes_left -= cost;
                new_level += 1;
            } else {
                break;
            }
        }
        (new_level, probes_left)
    }

    // upgrade_cost(L) == 100·L²:
    // L1=100, L2=400, L3=900, L4=1600, L5=2500, L6=3600, L7=4900, L8=6400, L9=8100.

    #[test]
    fn upgrade_multi_level_single_step() {
        // Level 1, cost = 100. With 100 probes, upgrade to level 2, 0 left.
        let (level, probes) = simulate_multi_upgrade(1, 100);
        assert_eq!(level, 2);
        assert_eq!(probes, 0);
    }

    #[test]
    fn upgrade_multi_level_two_steps() {
        // Level 1: cost=100, level 2: cost=400. Total=500.
        // With 500 probes → level 3, 0 left.
        let (level, probes) = simulate_multi_upgrade(1, 500);
        assert_eq!(level, 3);
        assert_eq!(probes, 0);
    }

    #[test]
    fn upgrade_multi_level_partial_remainder() {
        // Level 1: cost=100, level 2: cost=400. With 250 probes → level 2 (cost 100
        // paid), 150 left < 400 needed for the next step.
        let (level, probes) = simulate_multi_upgrade(1, 250);
        assert_eq!(level, 2);
        assert_eq!(probes, 150);
    }

    #[test]
    fn upgrade_multi_level_many_steps() {
        // Levels 1 through 5: costs are 100+400+900+1600+2500 = 5500 total.
        // With 5500 probes → level 6, 0 left.
        let (level, probes) = simulate_multi_upgrade(1, 5_500);
        assert_eq!(level, 6);
        assert_eq!(probes, 0);
    }

    #[test]
    fn upgrade_multi_level_not_enough_for_first() {
        // Level 1, cost=100. Only 50 probes → stays at level 1.
        let (level, probes) = simulate_multi_upgrade(1, 50);
        assert_eq!(level, 1);
        assert_eq!(probes, 50);
    }

    #[test]
    fn upgrade_multi_level_caps_at_max() {
        // Level 9, cost=8100. With 20000 probes → level 10 (MAX), 11900 left.
        let (level, probes) = simulate_multi_upgrade(9, 20_000);
        assert_eq!(level, MAX_LEVEL);
        assert_eq!(probes, 11_900);
    }

    #[test]
    fn upgrade_multi_level_all_from_level_1_to_max() {
        // Costs: 100+400+900+1600+2500+3600+4900+6400+8100 = 28500 (levels 1→10).
        let (level, probes) = simulate_multi_upgrade(1, 28_500);
        assert_eq!(level, MAX_LEVEL);
        assert_eq!(probes, 0);
    }

    // ─── End-to-end automation scenario tests ─────────────────────────────

    #[test]
    fn scenario_at_threshold_automation_added_attack_sent() {
        // Planet at level 1, already at the attack threshold (1000), automation added.
        // Should fire immediately (delay = consumed_ms = 0 from last_update_tick).
        let level = 1u32;
        let probe_count = ATTACK_AUTOMATION_THRESHOLD; // at the attack threshold

        let delay = compute_schedule_delay_ms(probe_count, level, true, 0, true, false);
        assert_eq!(delay, Some(0));

        let threshold = compute_automation_threshold(level, true, false).unwrap();
        assert!(probe_count >= threshold);
    }

    #[test]
    fn scenario_below_threshold_automation_added_builds_then_attacks() {
        // Planet at level 1, 400 probes. Attack threshold 1000 → need 600 more.
        let level = 1u32;
        let probe_count = 400u32;

        let threshold = compute_automation_threshold(level, true, false).unwrap();
        assert_eq!(threshold, ATTACK_AUTOMATION_THRESHOLD);
        assert!(probe_count < threshold);

        // Schedule delay: need 600 more probes at 1/min → 600 * 60000.
        let delay = compute_schedule_delay_ms(probe_count, level, true, 0, true, false);
        assert_eq!(delay, Some(600 * PROBE_PRODUCTION_INTERVAL_MS));

        // When the scheduler fires, production reaches the threshold.
        let (probes_at_fire, consumed) = compute_production(probe_count, level, true, 600 * 60_000);
        assert_eq!(probes_at_fire, 1000);
        assert_eq!(consumed, 600 * 60_000);
        assert!(probes_at_fire >= threshold); // Attack fires!
    }

    #[test]
    fn scenario_partial_progress_builds_to_threshold() {
        // Planet at level 1, 999 probes, 15s into building the next probe.
        let level = 1u32;
        let probe_count = 999u32;
        let elapsed_since_tick_ms = 15_000u64;

        // Materialize: 15s < 60s tick → no new probe produced.
        let (current, consumed) = compute_production(probe_count, level, true, elapsed_since_tick_ms);
        assert_eq!(current, 999);
        assert_eq!(consumed, 0);

        let threshold = compute_automation_threshold(level, true, false).unwrap();
        assert!(current < threshold);

        // Need 1 more probe → 60000ms from last_update_tick.
        let delay = compute_schedule_delay_ms(probe_count, level, true, elapsed_since_tick_ms, true, false);
        assert_eq!(delay, Some(PROBE_PRODUCTION_INTERVAL_MS));

        let (probes_at_fire, _) = compute_production(probe_count, level, true, 60_000);
        assert_eq!(probes_at_fire, 1000);
        assert!(probes_at_fire >= threshold); // Attack fires!
    }

    #[test]
    fn scenario_reinforcement_pushes_over_threshold_then_attacks() {
        // Planet at level 1, 998 probes; a friendly swarm of 5 arrives.
        let level = 1u32;
        let initial_probes = 998u32;

        let (probes_at_arrival, consumed_at_arrival) = compute_production(initial_probes, level, true, 30_000);
        assert_eq!(probes_at_arrival, 998); // 30s < 60s tick, no new probe
        assert_eq!(consumed_at_arrival, 0);

        // Friendly reinforcement: 998 + 5 = 1003 (over the attack threshold).
        let arriving = 5u32;
        let owner = Identity::from_byte_array([1; 32]);
        let (after_combat, result_owner) = resolve_combat(probes_at_arrival, Some(owner), arriving, owner, false);
        assert_eq!(after_combat, 1003);
        assert_eq!(result_owner, Some(owner));

        let threshold = compute_automation_threshold(level, true, false).unwrap();
        assert!(after_combat >= threshold); // Attack fires immediately.
    }

    #[test]
    fn scenario_automation_builds_attacks_builds_attacks_again() {
        // Planet at level 1, drained to 0 after each attack. Two identical cycles.
        let level = 1u32;
        let threshold = compute_automation_threshold(level, true, false).unwrap();

        let delay1 = compute_schedule_delay_ms(0, level, true, 0, true, false);
        assert_eq!(delay1, Some(ATTACK_AUTOMATION_THRESHOLD as u64 * PROBE_PRODUCTION_INTERVAL_MS));

        let (probes_cycle1, _) = compute_production(0, level, true, ATTACK_AUTOMATION_THRESHOLD as u64 * 60_000);
        assert_eq!(probes_cycle1, ATTACK_AUTOMATION_THRESHOLD);
        assert!(probes_cycle1 >= threshold);

        let delay2 = compute_schedule_delay_ms(0, level, true, 0, true, false);
        let (probes_cycle2, _) = compute_production(0, level, true, ATTACK_AUTOMATION_THRESHOLD as u64 * 60_000);
        assert_eq!(probes_cycle2, ATTACK_AUTOMATION_THRESHOLD);
        assert!(probes_cycle2 >= threshold);

        // Identical cycle timing.
        assert_eq!(delay1, delay2);
    }

    #[test]
    fn print_example_map() {
        // Visualize the spiral-galaxy planet field over the whole disk. The map is
        // downsampled so it fits in a terminal: each character is one sample cell.
        // '@' = dense (a planet is very likely here)   '#' = planet likely
        // '+' = some chance    '.' = faint    ' ' = empty / outside the disk
        // 'O' = a sun cell     'S' = the new-player spawn rim
        use std::fmt::Write;
        let world_seed: u64 = 0;
        let arms = galaxy_arms(world_seed);
        let cols = 100i32; // character columns across the map
        let step = (GALAXY_RADIUS * 2) / cols; // grid units per sample cell
        let step = step.max(1);
        let spawn_min_radius = GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS as f64;

        let mut out = String::new();
        writeln!(out).unwrap();
        writeln!(out, "=== Galaxy preview (seed {}, {} arms, radius {}) ===", world_seed, arms, GALAXY_RADIUS).unwrap();
        writeln!(out, "RADIAL_SCALE_FRAC = {}, PITCH_TAN = {}, WINDING_N = {}, ARM_FLOOR = {}",
            GALAXY_RADIAL_SCALE_FRAC, GALAXY_ARM_PITCH_TAN, GALAXY_ARM_WINDING_N, GALAXY_ARM_FLOOR).unwrap();
        writeln!(out, "each cell ~= {} grid units; spawn rim at r >= {:.0}", step, spawn_min_radius).unwrap();
        writeln!(out).unwrap();

        // Tally totals the same way generation places them: a sun rolls first (subject to
        // minimum separation, greedy in y-then-x order), planets fill the rest.
        let mut expected_planets = 0.0f64;
        let mut suns: std::collections::HashSet<(i32, i32)> = std::collections::HashSet::new();
        let sep2 = (SUN_MIN_SEPARATION as f64) * (SUN_MIN_SEPARATION as f64);
        let mut y = -GALAXY_RADIUS;
        while y <= GALAXY_RADIUS {
            let mut x = -GALAXY_RADIUS;
            while x <= GALAXY_RADIUS {
                let d = galaxy_density(x, y, world_seed, arms);
                if d > 0.0 {
                    let sun_here = galaxy_spawns_sun(x, y, world_seed, d)
                        && !suns.iter().any(|&(sx, sy)| {
                            let (dx, dy) = ((sx - x) as f64, (sy - y) as f64);
                            dx * dx + dy * dy < sep2
                        });
                    if sun_here {
                        suns.insert((x, y));
                    } else {
                        expected_planets += d;
                    }
                }
                x += 1;
            }
            y += 1;
        }
        let sun_count = suns.len();

        let mut y = -GALAXY_RADIUS;
        while y <= GALAXY_RADIUS {
            let mut x = -GALAXY_RADIUS;
            while x <= GALAXY_RADIUS {
                let r = ((x as f64) * (x as f64) + (y as f64) * (y as f64)).sqrt();
                let density = galaxy_density(x, y, world_seed, arms);
                // Show a sun if any sun cell falls in this sample cell.
                let has_sun = (y..y + step).any(|sy| (x..x + step).any(|sx| suns.contains(&(sx, sy))));

                let ch = if r > GALAXY_RADIUS as f64 {
                    ' '
                } else if has_sun {
                    'O'
                } else if density >= 0.30 {
                    '@'
                } else if density >= 0.15 {
                    '#'
                } else if density >= 0.05 {
                    '+'
                } else if density > 0.0 {
                    // Mark the spawn rim faintly so it is visible in the preview.
                    if (r - spawn_min_radius).abs() < step as f64 { 'S' } else { '.' }
                } else {
                    ' '
                };
                write!(out, "{}", ch).unwrap();
                x += step;
            }
            writeln!(out).unwrap();
            y += step;
        }

        writeln!(out).unwrap();
        writeln!(out, "Legend: @=dense #=planet +=some .=faint O=sun S=spawn rim ' '=empty/outside").unwrap();
        writeln!(out, "Expected total planets ~= {:.0}; total suns = {}", expected_planets, sun_count).unwrap();

        // Emitted via the log crate (shown with `cargo test -- --nocapture` when a logger
        // is active; no-op otherwise).
        log::info!("{}", out);
    }

    /// Write the fully generated world to an image (24-bit BMP, hand-encoded so the
    /// module needs no extra dependencies). Each pixel is one grid cell: a planet, a sun,
    /// or empty space. This reproduces the exact deterministic placement done by
    /// `process_galaxy_gen` — per cell, a sun rolls first (`galaxy_spawns_sun`) and a
    /// planet otherwise (`galaxy_density` + `position_hash`) — so the image matches what
    /// the live galaxy would contain for the same seed.
    ///
    /// Marked `#[ignore]` so it doesn't write a file on every `cargo test`. Run it with:
    ///   cargo test write_world_to_image -- --ignored --nocapture
    /// The output is `<crate>/world_map.bmp` (opens in Preview, browsers, etc.).
    #[test]
    #[ignore]
    fn write_world_to_image() {
        // Change this to preview a different world; each seed re-rolls the arm count (3–7).
        let world_seed: u64 = 0;
        let arms = galaxy_arms(world_seed);

        // One pixel per grid cell. (r, g, b) per cell, row-major with y ascending.
        // Suns use the same greedy minimum-separation as generation (same y-then-x order),
        // so the preview matches the live galaxy exactly.
        let side = (2 * GALAXY_RADIUS + 1) as usize;
        let (width, height) = (side, side);
        let mut pixels: Vec<(u8, u8, u8)> = vec![(0, 0, 0); width * height];
        let mut planet_count = 0u64;
        let mut placed_suns: Vec<(i32, i32)> = Vec::new();
        let sep2 = (SUN_MIN_SEPARATION as f64) * (SUN_MIN_SEPARATION as f64);
        let sun_too_close = |suns: &[(i32, i32)], x: i32, y: i32| {
            suns.iter().any(|&(sx, sy)| {
                let (dx, dy) = ((sx - x) as f64, (sy - y) as f64);
                dx * dx + dy * dy < sep2
            })
        };
        for (row, y) in (-GALAXY_RADIUS..=GALAXY_RADIUS).enumerate() {
            for (col, x) in (-GALAXY_RADIUS..=GALAXY_RADIUS).enumerate() {
                let d = galaxy_density(x, y, world_seed, arms);
                let color = if d <= 0.0 {
                    (0, 0, 0) // empty space
                } else if galaxy_spawns_sun(x, y, world_seed, d) && !sun_too_close(&placed_suns, x, y) {
                    placed_suns.push((x, y));
                    (255u8, 210u8, 60u8) // sun: warm yellow (takes precedence)
                } else if position_hash(x, y, world_seed) < d {
                    planet_count += 1;
                    (180u8, 200u8, 255u8) // planet: pale blue
                } else {
                    (0, 0, 0) // empty space
                };
                pixels[row * width + col] = color;
            }
        }
        let sun_count = placed_suns.len();

        // Encode an uncompressed 24-bit BMP (BITMAPINFOHEADER). Rows are bottom-up and
        // each row is padded to a 4-byte boundary; pixels are stored BGR.
        let row_stride = ((width * 3 + 3) / 4) * 4;
        let pixel_data_size = row_stride * height;
        let file_size = 54 + pixel_data_size;
        let mut buf: Vec<u8> = Vec::with_capacity(file_size);
        buf.extend_from_slice(b"BM");
        buf.extend_from_slice(&(file_size as u32).to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes()); // reserved
        buf.extend_from_slice(&54u32.to_le_bytes()); // pixel data offset
        buf.extend_from_slice(&40u32.to_le_bytes()); // info header size
        buf.extend_from_slice(&(width as i32).to_le_bytes());
        buf.extend_from_slice(&(height as i32).to_le_bytes()); // positive => bottom-up
        buf.extend_from_slice(&1u16.to_le_bytes()); // planes
        buf.extend_from_slice(&24u16.to_le_bytes()); // bits per pixel
        buf.extend_from_slice(&0u32.to_le_bytes()); // BI_RGB (no compression)
        buf.extend_from_slice(&(pixel_data_size as u32).to_le_bytes());
        buf.extend_from_slice(&2835u32.to_le_bytes()); // x pixels/meter (~72 dpi)
        buf.extend_from_slice(&2835u32.to_le_bytes()); // y pixels/meter
        buf.extend_from_slice(&0u32.to_le_bytes()); // colors used
        buf.extend_from_slice(&0u32.to_le_bytes()); // important colors
        let pad = row_stride - width * 3;
        for row in (0..height).rev() {
            for col in 0..width {
                let (r, g, b) = pixels[row * width + col];
                buf.push(b);
                buf.push(g);
                buf.push(r);
            }
            for _ in 0..pad {
                buf.push(0);
            }
        }

        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/world_map.bmp");
        std::fs::write(path, &buf).unwrap();
        log::info!("Wrote generated world image ({}x{}) to {}", width, height, path);
        log::info!("seed {}, {} arms — {} planets, {} suns", world_seed, arms, planet_count, sun_count);
    }
}
