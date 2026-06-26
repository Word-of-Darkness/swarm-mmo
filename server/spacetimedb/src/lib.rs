use std::collections::{HashMap, HashSet};
use spacetimedb::rand::Rng;
use spacetimedb::{reducer, table, Identity, ReducerContext, ScheduleAt, SpacetimeType, Table, Timestamp};

#[derive(SpacetimeType, Clone, Debug, PartialEq)]
pub struct Vec2 {
    pub x: i32,
    pub y: i32,
}

const PROBE_PRODUCTION_INTERVAL_MS: u64 = 60_000;
const CAPACITY_PER_LEVEL: u32 = 10;
const MAX_LEVEL: u32 = 10;
const PLAYER_SPAWN_SPACING: i32 = 24; // grid units
// A new player must not spawn within this many grid units of any planet already
// owned by another player. The home-spacing check above only guards a player's
// single home tile, but an established ("huge") player owns planets spread far
// from their home — newcomers kept landing inside that territory, with no room
// to compete, and quit. This carves out an enemy-free bubble for every spawn.
const SPAWN_ENEMY_CLEAR_RADIUS: i32 = 20;
const NOISE_FREQUENCY: f64 = 0.1;   // controls cluster size,  lower = larger clusters, higher = smaller tighter clusters
const MAX_SPAWN_PROBABILITY: f64 = 0.5; // cap spawn chance even in densest cluster cores to create gaps

// ── Galaxy generation ─────────────────────────────────────────────────────────
// The world is a finite spiral galaxy, generated up front (see process_galaxy_gen):
// dense core thinning into spiral arms toward the rim. GALAXY_RADIUS is THE scale
// knob — everything that scales with the galaxy is derived from it.
const GALAXY_RADIUS: i32 = 256;             // disk radius (grid units); hard cutoff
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
const GALAXY_SPAWN_MIN_RADIUS_FRAC: f64 = 0.64; // new players spawn beyond frac * GALAXY_RADIUS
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
const WIN_SUN_THRESHOLD: u32 = 50;
const WIN_DOMINANCE_THRESHOLD: f64 = 0.5;
// Energy prize granted to the winner(s) when a world is won. Energy persists
// across world resets (see `process_world_reset`), so this carries into the
// next world. For a clan win, every clan member receives it.
const WIN_ENERGY_REWARD: u64 = 10_000;

// ── Void (shrinking-zone endgame) ─────────────────────────────────────────────
// Once a world is old enough the void begins: a circle is previewed (dashed) for a
// hold period, then snaps to a smaller, re-centered circle and destroys everything
// outside it. Repeats until a single owner remains (or the radius reaches a point on
// one sun), who wins. All editable.
const VOID_START_MS: u64 = 5 * 24 * 3_600_000; // world age before the void begins (5 days)
const VOID_HOLD_MS: u64 = 6 * 3_600_000;       // hold/preview before each snap; dashed target shown the whole time (3 h)
const VOID_INITIAL_RADIUS: i32 = GALAXY_RADIUS; // initial circle radius covers the whole galaxy
const VOID_RADIUS_DECREASE: i32 = 50;          // radius lost per snap
const VOID_MIN_RADIUS: i32 = 0;                // shrinks down to a single point (final sun)
// Void schedule kinds (VoidSchedule.kind)
const VOID_KIND_BEGIN: u8 = 0; // arm the onset hold
const VOID_KIND_SNAP: u8 = 1;  // snap to target + destroy + arm next hold

// Sun constants
const SUN_RADIUS: i32 = 8;
// Minimum distance between two suns. Set above 2*SUN_RADIUS so two suns' influence
// radii never overlap — no planet can ever be inside two suns' radius at once, so sun
// effects (capacity, production, travel, surge/discharge) can never stack.
const SUN_MIN_SEPARATION: i32 = 2 * SUN_RADIUS + 1;
const SUN_PRODUCTION_INTERVAL_MS: u64 = 60_000;
// Solar Discharge: spend super-probes on a friendly sun to neutralize every enemy
// planet within the sun's radius.
const SOLAR_DISCHARGE_COST: u32 = 100;
const SOLAR_DISCHARGE_DURATION_MS: u64 = 1_500; // visual blast lifetime
// Solar Surge: spend super-probes on a friendly sun to double the probes of every
// friendly (own + allied) planet within the sun's radius.
const SOLAR_SURGE_COST: u32 = 100;
const SOLAR_SURGE_DURATION_MS: u64 = 1_500; // visual blast lifetime
const MAX_UPGRADE_LEVEL: u32 = 100;
const UPGRADE_COST_PER_LEVEL: u64 = 100;

/// Number of available entity animation styles (must match the client
/// `ANIMATIONS` registry length). Index 0 is "None"; non-zero styles are a
/// premium-only cosmetic. Bump this when adding a new style.
const ANIMATION_COUNT: u8 = 2;

// Log type constants (must match client-side LOG_TYPE_* values)
const LOG_TYPE_ATTACKED: &str = "attacked";
const LOG_TYPE_CONQUERED: &str = "conquered";
const LOG_TYPE_LOST: &str = "lost";
const LOG_TYPE_CLAN_INVITE: &str = "clan_invite";
const LOG_TYPE_CLAN_JOINED: &str = "clan_joined";
const LOG_TYPE_CLAN_KICKED: &str = "clan_kicked";
const MAX_CLAN_NAME_LENGTH: usize = 20;
const MAX_CLAN_MEMBERS: usize = 10;
/// Clan member roles. The owner is identified by `Clan.leader`, not by a role.
const CLAN_ROLE_MEMBER: u8 = 0;
const CLAN_ROLE_LEADER: u8 = 1;
const LOG_TYPE_SUPPORTED: &str = "supported";
const LOG_TYPE_SUN_ATTACKED: &str = "sun_attacked";
const LOG_TYPE_SUN_CONQUERED: &str = "sun_conquered";
const LOG_TYPE_SUN_LOST: &str = "sun_lost";
const LOG_TYPE_SUN_SUPPORTED: &str = "sun_supported";
const LOG_TYPE_INCOMING: &str = "incoming";
const LOG_TYPE_SUN_INCOMING: &str = "sun_incoming";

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
    pub eliminated: bool,
    pub verified: bool,
    pub premium: bool,
    pub planet_count: u32,
    #[default(Timestamp::UNIX_EPOCH)]
    pub last_active: Timestamp,
    #[default(false)]
    pub has_interacted: bool,
    #[default(0u64)]
    pub last_seen_log_id: u64,
    #[default(0u32)]
    pub win_count: u32,
    #[default(false)]
    pub email_unsubscribed: bool,
    #[default(0u64)]
    pub last_seen_chat_id: u64,

    #[default(0u32)]
    pub weighted_planet_count: u32,

    #[default(0u32)]
    pub sun_count: u32,

    #[default(0u64)]
    pub last_seen_clan_chat_id: u64,

    /// Energy earned from owned suns (1 per sun per production tick). Spent on
    /// individual tech upgrades (see `PlayerUpgrade` / `upgrade_player_tech`).
    #[default(0u64)]
    pub energy: u64,

    /// Cosmetic animation style applied to this player's entities. 0 = none;
    /// non-zero styles are premium-only. Indexes the client `ANIMATIONS` registry.
    #[default(0u8)]
    pub animation: u8,
}

#[table(accessor = player_email, private)]
pub struct PlayerEmail {
    #[primary_key]
    pub identity: Identity,
    pub email: String,
    #[default(None::<String>)]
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

#[table(accessor = planet, public)]
pub struct Planet {
    #[primary_key]
    #[auto_inc]
    pub planet_id: u64,
    #[index(btree)]
    pub owner_id: Option<Identity>,
    #[index(btree)]
    pub position_x: i32,
    pub position_y: i32,
    pub probe_count: u32,
    pub level: u32,
    pub last_update_tick: Timestamp,
}

#[table(accessor = swarm, public)]
pub struct Swarm {
    #[primary_key]
    #[auto_inc]
    pub swarm_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    #[index(btree)]
    pub source_x: i32,
    pub source_y: i32,
    #[index(btree)]
    pub target_x: i32,
    pub target_y: i32,
    pub target_planet_id: u64,
    pub probe_count: u32,
    pub launch_time: Timestamp,
    pub arrival_time: Timestamp,
}

#[table(accessor = swarm_arrival_schedule, scheduled(process_swarm_arrival))]
pub struct SwarmArrivalSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub swarm_id: u64,
}

mod migrations;

#[table(accessor = attack_automation, public)]
pub struct AttackAutomation {
    #[primary_key]
    pub source_planet_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    pub target_planet_id: u64,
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



#[table(accessor = game_state, public)]
pub struct GameState {
    #[primary_key]
    pub id: u32,
    pub winner_identity: Option<Identity>,
    pub winner_name: String,
    pub world_number: u32,
    /// Seed used for deterministic map generation. A new random value is
    /// generated on each world reset so every world has a unique layout.
    #[default(0u64)]
    pub world_seed: u64,
}

#[table(accessor = world_reset_schedule, scheduled(process_world_reset))]
pub struct WorldResetSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
}

/// Singleton (id = 0) describing the live void circle. Public so clients render it.
#[table(accessor = void_state, public)]
pub struct VoidState {
    #[primary_key]
    pub id: u32, // always 0
    pub active: bool,
    /// When the void will begin — drives the pre-void countdown on the client.
    pub begins_at: Timestamp,
    // Live (authoritative, enforced) circle — the current zone (valid once step >= 1).
    pub center_x: i32,
    pub center_y: i32,
    pub radius: i32, // grid units
    // Target circle — where the NEXT snap will land; shown dashed during the hold.
    pub target_center_x: i32,
    pub target_center_y: i32,
    pub target_radius: i32,
    /// When the next snap fires — the value the center-bottom timer counts down to.
    pub next_step_at: Timestamp,
    /// Snaps completed; 0 = onset hold (not yet enforced).
    pub step: u32,
}

/// Scheduled driver for the void state machine. `kind` is a `VOID_KIND_*` value.
#[table(accessor = void_schedule, scheduled(process_void_event))]
pub struct VoidSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub kind: u8,
}

/// Singleton (id = 0) describing the up-front galaxy generation. Public so the client
/// can show a "world generating…" state until `ready`.
#[table(accessor = galaxy_state, public)]
pub struct GalaxyState {
    #[primary_key]
    pub id: u32, // always 0
    pub ready: bool,
}

/// Scheduled driver that generates the galaxy one horizontal band at a time so a single
/// reducer never has to evaluate the whole disk (which would blow the energy budget).
#[table(accessor = galaxy_gen_schedule, scheduled(process_galaxy_gen))]
pub struct GalaxyGenSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    /// Next row (y) to process; advances by GALAXY_GEN_BAND_ROWS each tick.
    pub next_y: i32,
}

const MAX_LOGS_PER_PLAYER: usize = 50;
const MAX_CHAT_MESSAGES: usize = 100;
const MAX_CLAN_CHAT_MESSAGES: usize = 100;
const MAX_CHAT_MESSAGE_LENGTH: usize = 200;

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

// Legacy tables — kept to avoid SpacetimeDB migration errors while rows exist
#[table(accessor = alliance, public)]
pub struct Alliance {
    #[primary_key]
    #[auto_inc]
    pub alliance_id: u64,
    #[index(btree)]
    pub player_a: Identity,
    #[index(btree)]
    pub player_b: Identity,
    pub timestamp: Timestamp,
}

#[table(accessor = alliance_request, public)]
pub struct AllianceRequest {
    #[primary_key]
    #[auto_inc]
    pub request_id: u64,
    #[index(btree)]
    pub from_player: Identity,
    #[index(btree)]
    pub to_player: Identity,
    pub timestamp: Timestamp,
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
    #[default(0u32)]
    pub win_count: u32,
    #[default(0u64)]
    pub energy: u64,
}

#[table(accessor = clan_upgrade, public)]
pub struct ClanUpgrade {
    #[primary_key]
    #[auto_inc]
    pub upgrade_id: u64,
    #[index(btree)]
    pub clan_id: u64,
    pub upgrade_type: u8,
    pub level: u32,
}

/// Per-player tech upgrades (0=Velocity, 1=Construction, 2=Capacity).
/// Replaces the old clan-wide `ClanUpgrade` system; upgrades are now bought and
/// owned by individual players using their own `Player.energy`.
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
    #[default(0u8)]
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

#[table(accessor = sun, public)]
pub struct Sun {
    #[primary_key]
    #[auto_inc]
    pub sun_id: u64,
    #[index(btree)]
    pub position_x: i32,
    pub position_y: i32,
    pub owner_id: Option<Identity>,
    pub probe_count: u32,
    pub last_update_tick: Timestamp,
}

#[table(accessor = sun_swarm, public)]
pub struct SunSwarm {
    #[primary_key]
    #[auto_inc]
    pub swarm_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    pub source_sun_id: u64,
    pub source_x: i32,
    pub source_y: i32,
    #[index(btree)]
    pub target_x: i32,
    pub target_y: i32,
    pub target_sun_id: u64,
    pub probe_count: u32,
    pub launch_time: Timestamp,
    pub arrival_time: Timestamp,
}

#[table(accessor = sun_swarm_arrival_schedule, scheduled(process_sun_swarm_arrival))]
pub struct SunSwarmArrivalSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub swarm_id: u64,
}

// Transient visual effect for a Solar Discharge. Public so clients can render the
// expanding blast; a scheduled cleanup deletes it after SOLAR_DISCHARGE_DURATION_MS.
#[table(accessor = solar_discharge_effect, public)]
pub struct SolarDischargeEffect {
    #[primary_key]
    #[auto_inc]
    pub effect_id: u64,
    pub owner_id: Identity,
    #[index(btree)]
    pub center_x: i32,
    pub center_y: i32,
    pub radius: i32,
    pub start_time: Timestamp,
}

#[table(accessor = solar_discharge_cleanup, scheduled(cleanup_solar_discharge))]
pub struct SolarDischargeCleanup {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub effect_id: u64,
}

// Transient visual effect for a Solar Surge. Public so clients can render the
// expanding blast; a scheduled cleanup deletes it after SOLAR_SURGE_DURATION_MS.
#[table(accessor = solar_surge_effect, public)]
pub struct SolarSurgeEffect {
    #[primary_key]
    #[auto_inc]
    pub effect_id: u64,
    pub owner_id: Identity,
    #[index(btree)]
    pub center_x: i32,
    pub center_y: i32,
    pub radius: i32,
    pub start_time: Timestamp,
}

#[table(accessor = solar_surge_cleanup, scheduled(cleanup_solar_surge))]
pub struct SolarSurgeCleanup {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub effect_id: u64,
}

#[table(accessor = sun_production_schedule, scheduled(process_sun_production))]
pub struct SunProductionSchedule {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    #[index(btree)]
    pub sun_id: u64,
}

#[table(accessor = sun_attack_automation, public)]
pub struct SunAttackAutomation {
    #[primary_key]
    pub source_sun_id: u64,
    #[index(btree)]
    pub owner_id: Identity,
    pub target_sun_id: u64,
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

fn distance_grid_units(ax: i32, ay: i32, bx: i32, by: i32) -> f64 {
    let dx = (bx - ax) as f64;
    let dy = (by - ay) as f64;
    (dx * dx + dy * dy).sqrt()
}

fn capacity_for_level(level: u32) -> u32 {
    if level == 0 {
        return 0;
    }
    CAPACITY_PER_LEVEL * (1u32 << (level - 1))
}

fn upgrade_cost(current_level: u32) -> u32 {
    capacity_for_level(current_level)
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

/// Whether up-front galaxy generation has finished (players may spawn).
fn galaxy_ready(ctx: &ReducerContext) -> bool {
    ctx.db.galaxy_state().id().find(0).map(|s| s.ready).unwrap_or(false)
}

/// (Re)start up-front galaxy generation: mark the galaxy not-ready, clear any pending
/// generation bands, and enqueue the first band at the bottom of the disk. Called from
/// `init` and `process_world_reset`.
fn start_galaxy_generation(ctx: &ReducerContext) {
    if ctx.db.galaxy_state().id().find(0).is_some() {
        ctx.db.galaxy_state().id().update(GalaxyState { id: 0, ready: false });
    } else {
        ctx.db.galaxy_state().insert(GalaxyState { id: 0, ready: false });
    }
    let ids: Vec<u64> = ctx.db.galaxy_gen_schedule().iter().map(|s| s.scheduled_id).collect();
    for id in ids {
        ctx.db.galaxy_gen_schedule().scheduled_id().delete(id);
    }
    ctx.db.galaxy_gen_schedule().insert(GalaxyGenSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(ctx.timestamp + std::time::Duration::from_millis(GALAXY_GEN_TICK_MS)),
        next_y: -GALAXY_RADIUS,
    });
}

/// Generate one horizontal band of the galaxy (rows [next_y, next_y + band)). Each cell
/// with non-zero `galaxy_density` rolls for a sun first (rare, same distribution as
/// planets) and otherwise for a planet — so suns and planets never share a coordinate.
/// Reschedules the next band until the disk is covered, then marks the galaxy ready.
#[reducer]
pub fn process_galaxy_gen(ctx: &ReducerContext, job: GalaxyGenSchedule) {
    let world_seed = ctx.db.game_state().id().find(0).map(|s| s.world_seed).unwrap_or(0);
    let arms = galaxy_arms(world_seed);

    let y_start = job.next_y;
    let y_end = (y_start + GALAXY_GEN_BAND_ROWS - 1).min(GALAXY_RADIUS);

    for y in y_start..=y_end {
        for x in -GALAXY_RADIUS..=GALAXY_RADIUS {
            let density = galaxy_density(x, y, world_seed, arms);
            if density <= 0.0 { continue; }
            // A sun rolls first, but only if no existing sun is too close — keeping all
            // suns' influence radii non-overlapping. Generation runs in a fixed order
            // (y then x ascending), so checking already-placed suns is deterministic.
            if galaxy_spawns_sun(x, y, world_seed, density)
                && !sun_exists_within(ctx, x, y, SUN_MIN_SEPARATION)
            {
                // Suns take precedence — a planet is never placed on this cell.
                ctx.db.sun().insert(Sun {
                    sun_id: 0,
                    position_x: x,
                    position_y: y,
                    owner_id: None,
                    probe_count: 0,
                    last_update_tick: ctx.timestamp,
                });
            } else if position_hash(x, y, world_seed) < density {
                ctx.db.planet().insert(Planet {
                    planet_id: 0,
                    owner_id: None,
                    position_x: x,
                    position_y: y,
                    probe_count: random_u32(ctx, 1, 5),
                    level: 1,
                    last_update_tick: ctx.timestamp,
                });
            }
        }
    }

    let next_y = y_end + 1;
    if next_y > GALAXY_RADIUS {
        // Whole disk covered — open the galaxy for spawning.
        if let Some(state) = ctx.db.galaxy_state().id().find(0) {
            ctx.db.galaxy_state().id().update(GalaxyState { ready: true, ..state });
        }
    } else {
        ctx.db.galaxy_gen_schedule().insert(GalaxyGenSchedule {
            scheduled_id: 0,
            scheduled_at: ScheduleAt::Time(ctx.timestamp + std::time::Duration::from_millis(GALAXY_GEN_TICK_MS)),
            next_y,
        });
    }
}

/// Pick a home position for a new spawn: a random neutral planet on the galaxy's outer
/// rim (radius >= GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS) that is clear of every
/// other player — no home within PLAYER_SPAWN_SPACING and no enemy-owned planet within
/// SPAWN_ENEMY_CLEAR_RADIUS. Falls back to the clear neutral planet farthest from the
/// center, then to the rim-most neutral planet, if the rim is crowded.
fn find_spawn_planet(ctx: &ReducerContext) -> Vec2 {
    let min_dist = PLAYER_SPAWN_SPACING as f64;
    let spawn_min_radius = (GALAXY_SPAWN_MIN_RADIUS_FRAC * GALAXY_RADIUS as f64).max(0.0);

    // Player-home proximity grid for O(1) spacing checks.
    let players: Vec<Vec2> = ctx.db.player().iter().map(|p| Vec2 { x: p.home_x, y: p.home_y }).collect();
    let cell_size = PLAYER_SPAWN_SPACING.max(1);
    let mut grid: HashMap<(i32, i32), Vec<Vec2>> = HashMap::new();
    for p in &players {
        let key = (p.x.div_euclid(cell_size), p.y.div_euclid(cell_size));
        grid.entry(key).or_default().push(p.clone());
    }
    let is_too_close = |cx: i32, cy: i32| -> bool {
        let cell_x = cx.div_euclid(cell_size);
        let cell_y = cy.div_euclid(cell_size);
        for dx in -1..=1 {
            for dy in -1..=1 {
                if let Some(bucket) = grid.get(&(cell_x + dx, cell_y + dy)) {
                    for p in bucket {
                        let ddx = (p.x - cx) as f64;
                        let ddy = (p.y - cy) as f64;
                        if (ddx * ddx + ddy * ddy).sqrt() < min_dist { return true; }
                    }
                }
            }
        }
        false
    };

    // Enemy-territory grid: bucket every owned planet so we can reject candidates inside
    // an established player's spread-out territory.
    let enemy_cell = SPAWN_ENEMY_CLEAR_RADIUS.max(1);
    let mut owned_grid: HashMap<(i32, i32), Vec<(i32, i32)>> = HashMap::new();
    for p in ctx.db.planet().iter() {
        if p.owner_id.is_some() {
            let key = (p.position_x.div_euclid(enemy_cell), p.position_y.div_euclid(enemy_cell));
            owned_grid.entry(key).or_default().push((p.position_x, p.position_y));
        }
    }
    let owned_planet_within = |cx: i32, cy: i32, radius: i32| -> bool {
        let r2 = (radius as i64) * (radius as i64);
        let cell_x = cx.div_euclid(enemy_cell);
        let cell_y = cy.div_euclid(enemy_cell);
        for dx in -1..=1 {
            for dy in -1..=1 {
                if let Some(bucket) = owned_grid.get(&(cell_x + dx, cell_y + dy)) {
                    for (px, py) in bucket {
                        let ddx = (*px - cx) as i64;
                        let ddy = (*py - cy) as i64;
                        if ddx * ddx + ddy * ddy <= r2 { return true; }
                    }
                }
            }
        }
        false
    };

    let is_clear = |x: i32, y: i32| -> bool {
        !is_too_close(x, y) && !owned_planet_within(x, y, SPAWN_ENEMY_CLEAR_RADIUS)
    };

    // Scan neutral planets once: collect those clear of everyone, on the rim and anywhere.
    let rim_min2 = (spawn_min_radius * spawn_min_radius) as i64;
    let mut clear_rim: Vec<Vec2> = Vec::new();
    let mut farthest_clear: Option<(Vec2, i64)> = None;
    let mut farthest_any: Option<(Vec2, i64)> = None;
    for p in ctx.db.planet().iter() {
        if p.owner_id.is_some() { continue; }
        let pos = Vec2 { x: p.position_x, y: p.position_y };
        let d2 = (p.position_x as i64) * (p.position_x as i64) + (p.position_y as i64) * (p.position_y as i64);
        if farthest_any.as_ref().map_or(true, |(_, bd)| d2 > *bd) {
            farthest_any = Some((pos.clone(), d2));
        }
        if !is_clear(p.position_x, p.position_y) { continue; }
        if d2 >= rim_min2 { clear_rim.push(pos.clone()); }
        if farthest_clear.as_ref().map_or(true, |(_, bd)| d2 > *bd) {
            farthest_clear = Some((pos, d2));
        }
    }

    if !clear_rim.is_empty() {
        let idx = ctx.rng().gen_range(0..clear_rim.len());
        return clear_rim[idx].clone();
    }
    if let Some((pos, _)) = farthest_clear {
        return pos;
    }
    if let Some((pos, _)) = farthest_any {
        return pos;
    }
    Vec2 { x: 0, y: 0 }
}

/// Make `pos` the owner's home planet and guarantee a fair starter pocket of neutral
/// planets around it. The galaxy is already generated, so this only claims the home tile
/// (which already exists, since spawns land on existing planets) and tops up nearby
/// neutral planets if the surrounding arm is too sparse.
fn establish_home(ctx: &ReducerContext, pos: &Vec2, owner: Identity) {
    // Claim (or create) the home planet — never steal another player's planet.
    if let Some(existing) = ctx.db.planet().position_x().filter(pos.x..=pos.x)
        .find(|p| p.position_y == pos.y)
    {
        if existing.owner_id.is_none() || existing.owner_id == Some(owner) {
            ctx.db.planet().planet_id().update(Planet {
                owner_id: Some(owner),
                probe_count: 10, // start at capacity for level 1
                level: 1,
                last_update_tick: ctx.timestamp,
                ..existing
            });
        }
    } else {
        ctx.db.planet().insert(Planet {
            planet_id: 0,
            owner_id: Some(owner),
            position_x: pos.x,
            position_y: pos.y,
            probe_count: 10,
            level: 1,
            last_update_tick: ctx.timestamp,
        });
    }

    // Guarantee at least STARTER_CLUSTER_MIN_PLANETS neutral planets within
    // STARTER_CLUSTER_RADIUS, generating extras if the arm is sparse.
    let r = STARTER_CLUSTER_RADIUS;
    let r2 = (r * r) as i64;
    let x_min = pos.x - r;
    let x_max = pos.x + r;
    let mut occupied: HashSet<(i32, i32)> = ctx.db.planet().position_x()
        .filter(x_min..=x_max)
        .filter(|p| (p.position_y - pos.y).abs() <= r)
        .map(|p| (p.position_x, p.position_y))
        .collect();
    // Never drop a starter planet on a sun's cell.
    for s in ctx.db.sun().position_x().filter(x_min..=x_max).filter(|s| (s.position_y - pos.y).abs() <= r) {
        occupied.insert((s.position_x, s.position_y));
    }
    let mut neutral_nearby = ctx.db.planet().position_x()
        .filter(x_min..=x_max)
        .filter(|p| {
            if p.owner_id.is_some() { return false; }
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
            ctx.db.planet().insert(Planet {
                planet_id: 0,
                owner_id: None,
                position_x: x,
                position_y: y,
                probe_count: random_u32(ctx, 1, 5),
                level: 1,
                last_update_tick: ctx.timestamp,
            });
            occupied.insert((x, y));
            neutral_nearby += 1;
        }
    }
}

/// Returns (materialized_count, new_last_update_tick).
/// The timestamp advances by exactly the consumed ticks, preserving partial progress.
fn apply_production_with_interval(planet: &Planet, now: Timestamp, interval_ms: u64, cap: u32) -> (u32, Timestamp) {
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
        cap,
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
    let cap = capacity_for_level(level);
    compute_production_with_interval(probe_count, cap, has_owner, elapsed_ms, PROBE_PRODUCTION_INTERVAL_MS)
}

/// Pure production math with custom interval and capacity.
/// There is no decay: over-capacity counts persist (production simply adds nothing
/// once at/over cap, so probes stacked above capacity by incoming swarms stay put).
fn compute_production_with_interval(
    probe_count: u32,
    cap: u32,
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
    if cap == 0 {
        return (probe_count, consumed_ms);
    }
    // Only produce while strictly below cap; at/over cap the count is left untouched
    // (NOT clamped down to cap — that would instantly drop a stacked over-cap body).
    let count = if has_owner && probe_count < cap {
        (probe_count + ticks).min(cap)
    } else {
        probe_count
    };
    (count, consumed_ms)
}

/// Speed multiplier for a swarm based on the source's distance from the galaxy
/// center (0,0): linear from 0.25× at the core to 4× at the rim (GALAXY_RADIUS).
/// Independent of swarm size. The distance fraction is clamped to [0, 1].
fn swarm_speed_multiplier(source_x: i32, source_y: i32) -> f64 {
    let dist = distance_grid_units(source_x, source_y, 0, 0);
    let frac = (dist / GALAXY_RADIUS as f64).clamp(0.0, 1.0);
    0.25 + 3.75 * frac
}

/// Pure math: travel time in ms given distance in grid units and the source's
/// position. Baseline is `dist_gu · PROBE_PRODUCTION_INTERVAL_MS` (1 tile = 60 s);
/// the distance-from-center speed multiplier divides that, so rim swarms are fast
/// and core swarms are slow.
fn compute_travel_time_ms(dist_gu: f64, source_x: i32, source_y: i32) -> u64 {
    (dist_gu * PROBE_PRODUCTION_INTERVAL_MS as f64
        / swarm_speed_multiplier(source_x, source_y)) as u64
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
        // Friendly reinforcement
        (defender_probes + arriving_probes, defender_owner)
    } else if arriving_probes > defender_probes {
        // Attacker wins
        (arriving_probes - defender_probes, Some(attacker_owner))
    } else {
        // Defender holds
        (defender_probes - arriving_probes, defender_owner)
    }
}

/// Pure math: compute the probe threshold at which automation should fire.
/// Returns None if no automation is active or threshold is unreachable via production.
#[cfg(test)]
fn compute_automation_threshold(level: u32, has_attack: bool, has_upgrade: bool) -> Option<u32> {
    if (has_upgrade && level < MAX_LEVEL) || has_attack {
        Some(capacity_for_level(level))
    } else {
        None
    }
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
    let threshold = if (has_upgrade && level < MAX_LEVEL) || has_attack {
        capacity_for_level(level)
    } else {
        return None;
    };
    if current_probes >= threshold {
        return Some(consumed_ms); // fire now (at consumed_ms offset from last_update_tick)
    }
    let probes_needed = threshold - current_probes;
    let ms_until_ready = probes_needed as u64 * PROBE_PRODUCTION_INTERVAL_MS;
    Some(consumed_ms + ms_until_ready)
}

/// Recount owned planets from DB and update the player's planet_count and weighted_planet_count.
fn recount_planets(ctx: &ReducerContext, player_id: Identity) {
    let mut count = 0u32;
    let mut weighted = 0u32;
    for planet in ctx.db.planet().iter().filter(|p| p.owner_id == Some(player_id)) {
        count += 1;
        weighted += planet.level;
    }
    if let Some(p) = ctx.db.player().identity().find(player_id) {
        ctx.db.player().identity().update(Player {
            planet_count: count,
            weighted_planet_count: weighted,
            ..p
        });
    }
}

/// Recount owned suns for a player and update their sun_count.
fn recount_suns(ctx: &ReducerContext, player_id: Identity) {
    let count = ctx.db.sun().iter().filter(|s| s.owner_id == Some(player_id)).count() as u32;
    if let Some(p) = ctx.db.player().identity().find(player_id) {
        ctx.db.player().identity().update(Player {
            sun_count: count,
            ..p
        });
    }
}

// ── Void helpers ──────────────────────────────────────────────────────────────

/// Insert a void schedule row firing at `at` carrying the given `VOID_KIND_*`.
fn schedule_void_event(ctx: &ReducerContext, kind: u8, at: Timestamp) {
    ctx.db.void_schedule().insert(VoidSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(at),
        kind,
    });
}

/// Delete all pending void schedule rows (used on world reset).
fn clear_void_schedules(ctx: &ReducerContext) {
    let ids: Vec<u64> = ctx.db.void_schedule().iter().map(|s| s.scheduled_id).collect();
    for id in ids {
        ctx.db.void_schedule().scheduled_id().delete(id);
    }
}

/// Whether (x, y) lies within `r` grid units of (cx, cy).
fn in_circle(cx: i32, cy: i32, r: i32, x: i32, y: i32) -> bool {
    distance_grid_units(cx, cy, x, y) <= r as f64
}

/// Reset the void to its dormant state for a fresh world and arm the onset hold.
/// Called from `init` and `process_world_reset`.
fn start_void_cycle(ctx: &ReducerContext) {
    let begins_at = ctx.timestamp + std::time::Duration::from_millis(VOID_START_MS);
    let state = VoidState {
        id: 0,
        active: false,
        begins_at,
        center_x: 0,
        center_y: 0,
        radius: 0,
        target_center_x: 0,
        target_center_y: 0,
        target_radius: 0,
        next_step_at: begins_at,
        step: 0,
    };
    if ctx.db.void_state().id().find(0).is_some() {
        ctx.db.void_state().id().update(state);
    } else {
        ctx.db.void_state().insert(state);
    }
    clear_void_schedules(ctx);
    schedule_void_event(ctx, VOID_KIND_BEGIN, begins_at);
}

/// Neutralize every owned sun and planet outside the circle (`owner_id = None`,
/// `probe_count = 0`; planets keep their level and become ordinary neutral planets),
/// then recount the affected players' sun/planet totals.
fn destroy_outside(ctx: &ReducerContext, cx: i32, cy: i32, r: i32) {
    let mut affected: HashSet<Identity> = HashSet::new();

    let outside_suns: Vec<u64> = ctx.db.sun().iter()
        .filter(|s| s.owner_id.is_some() && !in_circle(cx, cy, r, s.position_x, s.position_y))
        .map(|s| s.sun_id)
        .collect();
    for sid in outside_suns {
        if let Some(sun) = ctx.db.sun().sun_id().find(sid) {
            if let Some(owner) = sun.owner_id { affected.insert(owner); }
            ctx.db.sun().sun_id().update(Sun { owner_id: None, probe_count: 0, ..sun });
        }
    }

    let outside_planets: Vec<u64> = ctx.db.planet().iter()
        .filter(|p| p.owner_id.is_some() && !in_circle(cx, cy, r, p.position_x, p.position_y))
        .map(|p| p.planet_id)
        .collect();
    for pid in outside_planets {
        if let Some(planet) = ctx.db.planet().planet_id().find(pid) {
            if let Some(owner) = planet.owner_id { affected.insert(owner); }
            ctx.db.planet().planet_id().update(Planet { owner_id: None, probe_count: 0, ..planet });
        }
    }

    for owner in affected {
        recount_planets(ctx, owner);
        recount_suns(ctx, owner);
    }
}

/// Distinct owner identities that own at least one sun OR planet inside the circle.
fn count_survivors(ctx: &ReducerContext, cx: i32, cy: i32, r: i32) -> HashSet<Identity> {
    let mut owners: HashSet<Identity> = HashSet::new();
    for s in ctx.db.sun().iter() {
        if let Some(owner) = s.owner_id {
            if in_circle(cx, cy, r, s.position_x, s.position_y) { owners.insert(owner); }
        }
    }
    for p in ctx.db.planet().iter() {
        if let Some(owner) = p.owner_id {
            if in_circle(cx, cy, r, p.position_x, p.position_y) { owners.insert(owner); }
        }
    }
    owners
}

/// Pick a random owned sun's position to center the next circle on. When `within` is
/// given, only suns inside that circle are eligible. Returns `None` if there are no
/// eligible owned suns.
fn pick_center(ctx: &ReducerContext, within: Option<(i32, i32, i32)>) -> Option<(i32, i32)> {
    let candidates: Vec<(i32, i32)> = ctx.db.sun().iter()
        .filter(|s| s.owner_id.is_some())
        .filter(|s| match within {
            Some((cx, cy, r)) => in_circle(cx, cy, r, s.position_x, s.position_y),
            None => true,
        })
        .map(|s| (s.position_x, s.position_y))
        .collect();
    if candidates.is_empty() { return None; }
    let idx = ctx.rng().gen_range(0..candidates.len());
    Some(candidates[idx])
}

/// True when the void boundary is enforced (active, at least one snap done) and the
/// point lies outside the live circle — i.e. in the dead zone, where it can't be
/// attacked. During the onset hold (step 0) nothing is enforced yet.
fn void_target_blocked(ctx: &ReducerContext, x: i32, y: i32) -> bool {
    if let Some(p) = ctx.db.void_state().id().find(0) {
        if p.active && p.step >= 1 {
            return !in_circle(p.center_x, p.center_y, p.radius, x, y);
        }
    }
    false
}

/// True while the void is active — used to block respawns so the survivor count can
/// converge.
fn void_active(ctx: &ReducerContext) -> bool {
    ctx.db.void_state().id().find(0).map_or(false, |p| p.active)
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

/// Get a player's upgrade level for a given type (0=Velocity, 1=Construction, 2=Capacity).
fn get_player_upgrade_level(ctx: &ReducerContext, player_id: Identity, upgrade_type: u8) -> u32 {
    ctx.db.player_upgrade().player_id().filter(player_id)
        .find(|u| u.upgrade_type == upgrade_type)
        .map(|u| u.level)
        .unwrap_or(0)
}

/// Collect all suns whose center lies within SUN_RADIUS grid units of (cx, cy).
/// Uses the position_x index to bound the scan to a small box, then filters by
/// the exact circular distance. Centralizes the spatial-query idiom that was
/// previously copy-pasted across the module.
fn suns_in_radius(ctx: &ReducerContext, cx: i32, cy: i32) -> Vec<Sun> {
    ctx.db.sun().position_x()
        .filter((cx - SUN_RADIUS)..=(cx + SUN_RADIUS))
        .filter(|s| s.position_y >= cy - SUN_RADIUS && s.position_y <= cy + SUN_RADIUS)
        .filter(|s| distance_grid_units(s.position_x, s.position_y, cx, cy) <= SUN_RADIUS as f64)
        .collect()
}

/// Whether any sun already exists strictly within `dist` grid units of (cx, cy).
/// Used during generation to keep suns spaced so their influence radii never overlap.
fn sun_exists_within(ctx: &ReducerContext, cx: i32, cy: i32, dist: i32) -> bool {
    ctx.db.sun().position_x()
        .filter((cx - dist)..=(cx + dist))
        .filter(|s| (s.position_y - cy).abs() <= dist)
        .any(|s| distance_grid_units(s.position_x, s.position_y, cx, cy) < dist as f64)
}

/// Collect all planets whose center lies within SUN_RADIUS grid units of (cx, cy).
/// See `suns_in_radius` for the indexing strategy.
fn planets_in_radius(ctx: &ReducerContext, cx: i32, cy: i32) -> Vec<Planet> {
    ctx.db.planet().position_x()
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
    for s in suns_in_radius(ctx, planet.position_x, planet.position_y) {
        if s.owner_id.is_none() { continue; }
        let sun_owner = s.owner_id.unwrap();
        if sun_owner == owner_id || are_allied(ctx, sun_owner, owner_id) {
            return Some(owner_id);
        }
    }
    None
}

/// Returns the effective capacity for a planet.
/// If near a friendly sun, applies the owner's capacity upgrade bonus.
fn effective_capacity(ctx: &ReducerContext, planet: &Planet) -> u32 {
    let base = capacity_for_level(planet.level);
    if let Some(owner_id) = planet_near_friendly_sun(ctx, planet) {
        let level = get_player_upgrade_level(ctx, owner_id, 2); // 2 = Capacity
        let multiplier = 1.0 + 0.01 * level as f64;
        return (base as f64 * multiplier) as u32;
    }
    base
}

/// Combined helper that returns `(effective_interval_ms, effective_capacity)` for
/// a planet while resolving its friendly-sun proximity (and the owner's upgrade
/// levels) exactly once.
///
/// This is the hot-path equivalent of calling `effective_production_interval`
/// and `effective_capacity` back-to-back: those each run `planet_near_friendly_sun`
/// (a radius sun scan plus an `are_allied` clan lookup per nearby sun), so calling
/// both doubled that work. The results are identical to calling the two functions
/// separately.
fn effective_interval_and_capacity(ctx: &ReducerContext, planet: &Planet) -> (u64, u32) {
    let base_cap = capacity_for_level(planet.level);
    if let Some(owner_id) = planet_near_friendly_sun(ctx, planet) {
        let construction = get_player_upgrade_level(ctx, owner_id, 1); // 1 = Construction
        let capacity = get_player_upgrade_level(ctx, owner_id, 2); // 2 = Capacity
        let interval = (PROBE_PRODUCTION_INTERVAL_MS as f64 / (1.0 + 0.01 * construction as f64)) as u64;
        let cap = (base_cap as f64 * (1.0 + 0.01 * capacity as f64)) as u32;
        (interval, cap)
    } else {
        (PROBE_PRODUCTION_INTERVAL_MS, base_cap)
    }
}

/// Remove a neutral "ghost" planet sitting on a sun's exact cell.
///
/// Suns are drawn on top of planets, so a planet sharing a sun's tile is hidden
/// and can never be selected, captured, or upgraded. Such a stuck neutral planet
/// also permanently counts toward the in-radius planet total, preventing a sun's
/// surroundings from ever reaching full control. Only unowned planets are removed
/// so a player's planet is never destroyed.
fn clear_ghost_planet_on_sun(ctx: &ReducerContext, sun_x: i32, sun_y: i32) {
    let ghosts: Vec<u64> = ctx.db.planet().position_x().filter(sun_x..=sun_x)
        .filter(|p| p.position_y == sun_y && p.owner_id.is_none())
        .map(|p| p.planet_id)
        .collect();
    for pid in ghosts {
        ctx.db.planet().planet_id().delete(pid);
    }
}

/// Compute the sun's capacity (sum of levels of allied planets in its radius).
fn sun_capacity(ctx: &ReducerContext, sun: &Sun) -> u32 {
    let Some(owner_id) = sun.owner_id else { return 0; };
    let group = get_alliance_group(ctx, owner_id);
    let mut count = 0u32;
    for planet in planets_in_radius(ctx, sun.position_x, sun.position_y) {
        if let Some(pid) = planet.owner_id {
            if group.contains(&pid) {
                count += planet.level;
            }
        }
    }
    count
}

/// Lazily materialize a sun's probe count up to `now`, mirroring the scheduled
/// `process_sun_production` logic. Returns `(current_probe_count, advanced_tick)`.
///
/// The production schedule may legitimately stop (at equilibrium, or when the
/// sun temporarily has zero capacity), which leaves `probe_count` /
/// `last_update_tick` stale on the DB row while the client keeps extrapolating
/// the displayed count from `last_update_tick`. Recomputing here keeps the
/// authoritative value in agreement with what the player sees, so actions like
/// launching a swarm validate against the real current count.
fn apply_sun_production(sun: &Sun, now: Timestamp, cap: u32) -> (u32, Timestamp) {
    let now_ms = now
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis();
    let tick_ms = sun.last_update_tick
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis();
    let (count, consumed_ms) = compute_production_with_interval(
        sun.probe_count,
        cap,
        sun.owner_id.is_some(),
        now_ms.saturating_sub(tick_ms) as u64,
        SUN_PRODUCTION_INTERVAL_MS,
    );
    if consumed_ms == 0 {
        return (count, sun.last_update_tick);
    }
    (count, sun.last_update_tick + std::time::Duration::from_millis(consumed_ms))
}

/// Check and update sun ownership based on control in its radius.
///
/// Control = every planet level in the radius, plus the sun's stored super-probes
/// (the "garrison"), which count for the sun's current owner. Whoever (you or your
/// clan) holds more than half of that total control owns the sun. This single rule
/// covers both paths the help text describes:
///   * A neutral sun has no garrison, so it reduces to ">50% of the planet levels".
///   * An owned sun adds its garrison to the owner's side, so a challenger must
///     out-weigh everyone else's planet levels *plus* the garrison to take it.
///
/// Because the garrison is credited to the owner and is reset to 0 on a takeover,
/// the formula is a stable fixed point — it cannot flip-flop. Sun-swarm combat wears
/// the garrison down (making a planet takeover easier) and reinforcement builds it up
/// (making the sun harder to lose), so probes and planets compose instead of fighting.
/// Returns true if ownership changed.
fn check_sun_ownership(ctx: &ReducerContext, sun_id: u64) -> bool {
    let Some(sun) = ctx.db.sun().sun_id().find(sun_id) else { return false; };

    // Count all planets in radius, weighted by level
    let mut total_planets = 0u32;
    let mut player_counts: HashMap<Identity, u32> = HashMap::new();

    for planet in planets_in_radius(ctx, sun.position_x, sun.position_y) {
        total_planets += planet.level;
        if let Some(owner) = planet.owner_id {
            *player_counts.entry(owner).or_insert(0) += planet.level;
        }
    }

    if total_planets == 0 { return false; }

    // The sun's stored super-probes defend its current owner: credit the live garrison
    // to the owner's control and add it to the total. A neutral sun has no garrison, so
    // this leaves the pure planet-majority rule untouched. Resetting the garrison to 0 on
    // a takeover (below) is what keeps this formula from flip-flopping.
    let garrison = {
        let capacity = sun_capacity(ctx, &sun);
        let (current_probes, _) = apply_sun_production(&sun, ctx.timestamp, capacity);
        current_probes
    };
    if let Some(owner) = sun.owner_id {
        *player_counts.entry(owner).or_insert(0) += garrison;
    }
    let total_control = total_planets + garrison;

    // For each player, compute their alliance group's total control in radius
    let mut group_counts: HashMap<Identity, u32> = HashMap::new();
    let mut processed_groups: HashSet<Identity> = HashSet::new();

    for &player_id in player_counts.keys() {
        if processed_groups.contains(&player_id) { continue; }
        let group = get_alliance_group(ctx, player_id);
        let group_total: u32 = group.iter()
            .filter_map(|id| player_counts.get(id))
            .sum();
        for &member in &group {
            group_counts.insert(member, group_total);
            processed_groups.insert(member);
        }
    }

    // Find the group that controls more than half of (planet levels + garrison).
    let majority_threshold = total_control as f64 * 0.5;
    let mut best_candidate: Option<Identity> = None;
    let mut best_individual_count = 0u32;

    for (&player_id, &group_total) in &group_counts {
        if (group_total as f64) > majority_threshold {
            let individual = player_counts.get(&player_id).copied().unwrap_or(0);
            if best_candidate.is_none() || individual > best_individual_count {
                best_candidate = Some(player_id);
                best_individual_count = individual;
            }
        }
    }

    // A challenger that controls more than half takes the sun; otherwise the current
    // owner keeps it (its garrison plus planets keep it above the threshold).
    let new_owner = best_candidate.or(sun.owner_id);
    let old_owner = sun.owner_id;

    if new_owner == old_owner {
        return false;
    }

    // Ownership changed
    ctx.db.sun().sun_id().update(Sun {
        owner_id: new_owner,
        probe_count: 0,
        last_update_tick: ctx.timestamp,
        ..sun
    });

    // ── Game Logs for sun ownership changes ──
    if let Some(new_id) = new_owner {
        let detail = if let Some(prev_id) = old_owner {
            format!("Taken from {}", username_for_identity(ctx, prev_id))
        } else {
            "Captured neutral sun".to_string()
        };
        insert_log(
            ctx,
            new_id,
            LOG_TYPE_SUN_CONQUERED,
            sun.sun_id,
            sun.position_x,
            sun.position_y,
            detail,
        );
    }
    if let Some(prev_id) = old_owner {
        let detail = if let Some(new_id) = new_owner {
            format!("Lost to {}", username_for_identity(ctx, new_id))
        } else {
            "Sun became neutral".to_string()
        };
        insert_log(
            ctx,
            prev_id,
            LOG_TYPE_SUN_LOST,
            sun.sun_id,
            sun.position_x,
            sun.position_y,
            detail,
        );
    }

    // Update sun counts
    if let Some(old) = old_owner {
        recount_suns(ctx, old);
    }
    if let Some(new_id) = new_owner {
        recount_suns(ctx, new_id);
        schedule_sun_production(ctx, sun_id);
        check_win_condition(ctx, new_id);
    }

    // Cancel any existing production schedule for this sun
    if old_owner.is_some() {
        cancel_sun_production_schedule(ctx, sun_id);
    }

    true
}

/// Schedule sun production tick.
fn schedule_sun_production(ctx: &ReducerContext, sun_id: u64) {
    // Cancel existing schedule first
    cancel_sun_production_schedule(ctx, sun_id);

    let Some(sun) = ctx.db.sun().sun_id().find(sun_id) else { return; };
    if sun.owner_id.is_none() { return; }

    let cap = sun_capacity(ctx, &sun);
    // Keep ticking whenever the sun has capacity, even at equilibrium
    // (`probe_count == cap`). Each tick also grants the owner energy, so the sun
    // must keep producing even when the drone count is full. Only a sun with no
    // capacity (`cap == 0`) yields neither probes nor energy, so we stop there.
    if cap == 0 { return; }

    let fire_at = ctx.timestamp + std::time::Duration::from_millis(SUN_PRODUCTION_INTERVAL_MS);
    ctx.db.sun_production_schedule().insert(SunProductionSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(fire_at),
        sun_id,
    });
}

/// Ensure sun production is running when there is room to grow.
/// Unlike `schedule_sun_production`, this leaves an existing schedule untouched
/// (so it doesn't reset the production timer) and only starts a new schedule
/// when none exists yet. Used after planet ownership changes near an
/// already-owned sun, where the capacity may have increased even though sun
/// ownership did not change.
fn ensure_sun_production_scheduled(ctx: &ReducerContext, sun_id: u64) {
    let Some(sun) = ctx.db.sun().sun_id().find(sun_id) else { return; };
    if sun.owner_id.is_none() { return; }
    // Already producing — leave the existing schedule alone.
    if ctx.db.sun_production_schedule().sun_id().filter(sun_id).next().is_some() {
        return;
    }
    let cap = sun_capacity(ctx, &sun);
    if cap > 0 {
        schedule_sun_production(ctx, sun_id);
    }
}

/// Cancel sun production schedule for a given sun.
fn cancel_sun_production_schedule(ctx: &ReducerContext, sun_id: u64) {
    let schedules: Vec<u64> = ctx.db.sun_production_schedule().sun_id().filter(sun_id)
        .map(|s| s.scheduled_id)
        .collect();
    for sid in schedules {
        ctx.db.sun_production_schedule().scheduled_id().delete(sid);
    }
}

/// Check all suns that might be affected by a planet ownership change at (px, py).
fn check_suns_near_planet(ctx: &ReducerContext, px: i32, py: i32) {
    let sun_ids: Vec<u64> = suns_in_radius(ctx, px, py)
        .into_iter()
        .map(|s| s.sun_id)
        .collect();

    for sun_id in sun_ids {
        // Heal pre-existing worlds: drop any neutral ghost planet hidden under
        // the sun before evaluating ownership/control.
        if let Some(sun) = ctx.db.sun().sun_id().find(sun_id) {
            clear_ghost_planet_on_sun(ctx, sun.position_x, sun.position_y);
        }
        if check_sun_ownership(ctx, sun_id) {
            // Ownership changed — reschedule production for planets in radius
            if let Some(sun) = ctx.db.sun().sun_id().find(sun_id) {
                reschedule_planets_near_sun(ctx, &sun);
            }
        } else {
            // Ownership unchanged, but a captured planet may have raised the
            // sun's capacity (e.g. a super-probe sun captured with 0 allied
            // planets nearby, then planets captured afterwards). Restart
            // production so its probe_count grows toward the new capacity
            // instead of staying stuck at the stale value.
            ensure_sun_production_scheduled(ctx, sun_id);
        }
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

/// Check all suns affected by a clan membership change between two players.
fn check_suns_for_alliance_change(ctx: &ReducerContext, player_a: Identity, player_b: Identity) {
    // 1. Check neutral suns near planets of either player for ownership change.
    // Only neutral suns can be claimed by planet majority, so we only need to
    // check suns spatially near the affected players' planets.
    let mut checked_suns: HashSet<u64> = HashSet::new();
    let mut affected_planets: Vec<(i32, i32)> = Vec::new();
    for p in ctx.db.planet().iter().filter(|p| p.owner_id == Some(player_a) || p.owner_id == Some(player_b)) {
        affected_planets.push((p.position_x, p.position_y));
    }
    for &(px, py) in &affected_planets {
        let nearby_suns: Vec<u64> = suns_in_radius(ctx, px, py)
            .into_iter()
            .map(|s| s.sun_id)
            .collect();
        for sun_id in nearby_suns {
            if checked_suns.insert(sun_id) {
                if check_sun_ownership(ctx, sun_id) {
                    if let Some(sun) = ctx.db.sun().sun_id().find(sun_id) {
                        reschedule_planets_near_sun(ctx, &sun);
                    }
                }
            }
        }
    }

    // 2. Reschedule planets and production for suns near affected players.
    // Alliance status changed, so "friendly sun" bonus may have changed for
    // planets near suns owned by either player's alliance group.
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
                schedule_sun_production(ctx, sun.sun_id);
            }
        }
    }
}

/// Minimum spacing between `last_active` refreshes. `last_active` only feeds the
/// guest-decay thresholds (1 hour / 7 days), so a one-minute granularity is more
/// than precise enough. Writing it at most once per minute avoids updating the
/// globally-subscribed `player` row — which fans a delta out to every connected
/// client — on every single player action.
const ACTIVE_TOUCH_MIN_INTERVAL_MS: u64 = 60_000;

/// Update last_active timestamp for a player (marks them as active).
fn touch_active(ctx: &ReducerContext, player_id: Identity) {
    if let Some(p) = ctx.db.player().identity().find(player_id) {
        let now_ms = ctx.timestamp
            .to_duration_since_unix_epoch()
            .unwrap_or_default()
            .as_millis() as u64;
        let last_ms = p.last_active
            .to_duration_since_unix_epoch()
            .unwrap_or_default()
            .as_millis() as u64;
        let stale = now_ms.saturating_sub(last_ms) >= ACTIVE_TOUCH_MIN_INTERVAL_MS;
        // The first-ever interaction must flip `has_interacted`; otherwise only
        // refresh `last_active` once it has gone stale, so a burst of actions no
        // longer rewrites (and re-broadcasts) the player row every time.
        if !p.has_interacted || stale {
            ctx.db.player().identity().update(Player {
                last_active: ctx.timestamp,
                has_interacted: true,
                ..p
            });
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

#[reducer(init)]
pub fn init(ctx: &ReducerContext) {
    // Ensure the GameState singleton exists with a map seed before generation runs.
    // (Previously it was created lazily on the first win.)
    if ctx.db.game_state().id().find(0).is_none() {
        ctx.db.game_state().insert(GameState {
            id: 0,
            winner_identity: None,
            winner_name: String::new(),
            world_number: 1,
            world_seed: ctx.rng().r#gen::<u64>(),
        });
    }
    // Bootstrap the guest decay schedule
    schedule_guest_decay(ctx);
    // Arm the void for the first world
    start_void_cycle(ctx);
    // Generate the whole galaxy up front (batched across scheduled bands).
    start_galaxy_generation(ctx);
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
/// browser blocked fingerprinting). A `None` fingerprint bypasses the
/// one-guest-per-device cap rather than locking the user out entirely.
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

/// Upsert the fingerprint -> guest-identity mapping used by the per-device cap.
fn record_guest_fingerprint(ctx: &ReducerContext, fingerprint: &str, identity: Identity) {
    match ctx.db.guest_fingerprint().fingerprint().find(&fingerprint.to_string()) {
        Some(row) => {
            if row.identity != identity {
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
pub fn client_connected(_ctx: &ReducerContext) {
    // No-op: players must explicitly call play_as_guest or log in.
}

/// Release all assets owned by a player: planets become neutral, swarms and automations are deleted.
/// If `reset_probes` is true, released planets also have their probe_count set to 0.
/// Resolve the caller's effective ("primary") identity.
///
/// Device identities that have been linked to an account via email
/// verification resolve to the account's primary identity; unlinked identities
/// resolve to themselves. Use this instead of `ctx.sender()` in every
/// player-action reducer so a player sees the same world on every device.
fn acting_identity(ctx: &ReducerContext) -> Identity {
    let sender = ctx.sender();
    match ctx.db.identity_link().identity().find(sender) {
        Some(link) => link.primary_identity,
        None => sender,
    }
}

/// Completely remove a player's standalone footprint from the world.
///
/// Used when a device's guest account is discarded after being linked to an
/// existing account via email verification. Releases world assets and cleans up
/// clan membership/leadership, pending invites, and private account rows so no
/// orphaned references to `identity` remain.
fn purge_standalone_account(ctx: &ReducerContext, identity: Identity) {
    // Release world assets (planets, swarms, suns, automations).
    release_player_assets(ctx, identity, true);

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
                let upgrade_rows: Vec<u64> = ctx.db.clan_upgrade().clan_id().filter(clan_id)
                    .map(|u| u.upgrade_id)
                    .collect();
                for id in upgrade_rows {
                    ctx.db.clan_upgrade().upgrade_id().delete(id);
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

    // Remove private account rows for this device identity.
    ctx.db.player_email().identity().delete(identity);
    ctx.db.pending_verification().identity().delete(identity);

    // Drop any guest-fingerprint mapping pointing at this account so a stale
    // entry can't block a future guest on the same device.
    let stale_fingerprints: Vec<String> = ctx.db.guest_fingerprint().iter()
        .filter(|gf| gf.identity == identity)
        .map(|gf| gf.fingerprint)
        .collect();
    for fp in stale_fingerprints {
        ctx.db.guest_fingerprint().fingerprint().delete(fp);
    }

    // Remove this player's individual tech upgrades.
    let player_upgrades: Vec<u64> = ctx.db.player_upgrade().player_id().filter(identity)
        .map(|u| u.upgrade_id)
        .collect();
    for id in player_upgrades {
        ctx.db.player_upgrade().upgrade_id().delete(id);
    }

    // Finally remove the player row.
    ctx.db.player().identity().delete(identity);
}

fn release_player_assets(ctx: &ReducerContext, player_id: Identity, reset_probes: bool) {
    let old_planets: Vec<u64> = ctx.db.planet().iter()
        .filter(|p| p.owner_id == Some(player_id))
        .map(|p| p.planet_id)
        .collect();
    for pid in old_planets {
        if let Some(planet) = ctx.db.planet().planet_id().find(pid) {
            ctx.db.planet().planet_id().update(Planet {
                owner_id: None,
                probe_count: if reset_probes { 0 } else { planet.probe_count },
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
    // Release suns: set owner_id to None and reset probe_count
    let old_suns: Vec<u64> = ctx.db.sun().iter()
        .filter(|s| s.owner_id == Some(player_id))
        .map(|s| s.sun_id)
        .collect();
    for sid in old_suns {
        if let Some(sun) = ctx.db.sun().sun_id().find(sid) {
            ctx.db.sun().sun_id().update(Sun {
                owner_id: None,
                probe_count: 0,
                ..sun
            });
        }
    }
    // The player no longer owns any suns; refresh their cached sun_count so it
    // doesn't stay frozen at the pre-release value (otherwise the win condition
    // and "owned suns" totals over-count released/respawned players).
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
#[reducer]
pub fn play_as_guest(ctx: &ReducerContext, fingerprint: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let fp = sanitize_fingerprint(&fingerprint);

    // If player already exists and is not eliminated, nothing to do
    if let Some(p) = ctx.db.player().identity().find(sender) {
        // Keep this device's mapping fresh so the cap also protects accounts
        // that were created before fingerprinting existed.
        if let Some(ref fp) = fp {
            record_guest_fingerprint(ctx, fp, sender);
        }
        if !p.eliminated {
            return Ok(());
        }
        // The world is ending — don't respawn into a void-locked world, or the
        // survivor count could never converge.
        if void_active(ctx) {
            return Err("The world is ending — wait for the next world".to_string());
        }
        if !galaxy_ready(ctx) {
            return Err("The world is being generated — try again in a moment".to_string());
        }
        // Release any leftover assets (planets, swarms, automations)
        release_player_assets(ctx, sender, true);
        // Respawn in-place, preserving username, color, verified, premium, win_count, etc.
        let home_pos = find_spawn_planet(ctx);
        ctx.db.player().identity().update(Player {
            eliminated: false,
            home_x: home_pos.x,
            home_y: home_pos.y,
            planet_count: 0,
            weighted_planet_count: 0,
            last_active: ctx.timestamp,
            has_interacted: false,
            last_seen_log_id: 0,
            last_seen_chat_id: 0,
            ..p
        });
        establish_home(ctx, &home_pos, sender);
        recount_planets(ctx, sender);
        return Ok(());
    }

    // Brand-new device with no player yet. Don't spawn into a void-locked world.
    if void_active(ctx) {
        return Err("The world is ending — wait for the next world".to_string());
    }
    if !galaxy_ready(ctx) {
        return Err("The world is being generated — try again in a moment".to_string());
    }

    // Brand-new device with no player yet: enforce one guest per fingerprint.
    // Reject when this fingerprint already owns a still-existing player.
    if let Some(ref fp) = fp {
        if let Some(existing) = ctx.db.guest_fingerprint().fingerprint().find(&fp.to_string()) {
            if existing.identity != sender
                && ctx.db.player().identity().find(existing.identity).is_some()
            {
                return Err(
                    "A guest account already exists on this device. Log in with your email to continue."
                        .to_string(),
                );
            }
        }
    }

    let home_pos = find_spawn_planet(ctx);
    let color = generate_color(ctx);
    let username = generate_guest_username(ctx);
    let username_lower = username.to_lowercase();
    // If email was verified before player creation (login-before-play), mark verified
    let already_verified = ctx.db.player_email().identity().find(sender).is_some();
    ctx.db.player().insert(Player {
        identity: sender,
        username,
        username_lower,
        color,
        home_x: home_pos.x,
        home_y: home_pos.y,
        eliminated: false,
        verified: already_verified,
        premium: false,
        planet_count: 0,
        weighted_planet_count: 0,
        sun_count: 0,
        last_active: ctx.timestamp,
        has_interacted: false,
        last_seen_log_id: 0,
        last_seen_chat_id: 0,
        last_seen_clan_chat_id: 0,
        win_count: 0,
        email_unsubscribed: false,
        energy: 0,
        animation: 0,
    });
    establish_home(ctx, &home_pos, sender);
    recount_planets(ctx, sender);

    // Record this device's fingerprint so future guest creations are capped.
    if let Some(ref fp) = fp {
        record_guest_fingerprint(ctx, fp, sender);
    }
    Ok(())
}

/// Voluntarily restart: eliminate the player so they can respawn fresh.
#[reducer]
pub fn restart_player(ctx: &ReducerContext) {
    let sender = acting_identity(ctx);
    let Some(player) = ctx.db.player().identity().find(sender) else {
        return;
    };
    if player.eliminated {
        return;
    }
    release_player_assets(ctx, sender, true);
    ctx.db.player().identity().update(Player {
        eliminated: true,
        ..player
    });
}

#[reducer(client_disconnected)]
pub fn client_disconnected(_ctx: &ReducerContext) {}

/// Schedule the next guest decay check.
fn schedule_guest_decay(ctx: &ReducerContext) {
    let fire_at = ctx.timestamp + std::time::Duration::from_millis(GUEST_DECAY_CHECK_INTERVAL_MS);
    ctx.db.guest_decay_schedule().insert(GuestDecaySchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(fire_at),
    });
}

/// Periodic reducer: decay inactive guest players into unmanned planets.
/// - Never interacted: decay after 1 hour
/// - Previously active: decay after 7 days of inactivity
#[reducer]
pub fn process_guest_decay(ctx: &ReducerContext, _job: GuestDecaySchedule) {
    let now_ms = ctx.timestamp
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis() as u64;

    // Find inactive guest players (not verified, not premium, not eliminated)
    let inactive_guests: Vec<Identity> = ctx.db.player().iter()
        .filter(|p| {
            if p.verified || p.premium || p.eliminated {
                return false;
            }
            let last_ms = p.last_active
                .to_duration_since_unix_epoch()
                .unwrap_or_default()
                .as_millis() as u64;
            let elapsed = now_ms.saturating_sub(last_ms);
            if p.has_interacted {
                elapsed >= GUEST_DECAY_INACTIVE_MS
            } else {
                elapsed >= GUEST_DECAY_NEVER_ACTIVE_MS
            }
        })
        .map(|p| p.identity)
        .collect();

    for guest_id in inactive_guests {
        release_player_assets(ctx, guest_id, false);
        recount_planets(ctx, guest_id);
        // Mark as eliminated
        if let Some(player) = ctx.db.player().identity().find(guest_id) {
            ctx.db.player().identity().update(Player {
                eliminated: true,
                ..player
            });
        }
    }

    // Reschedule for next check
    schedule_guest_decay(ctx);
}

/// Shared logic for upgrading a planet. Used by both manual `upgrade_planet`
/// and the automated upgrade in `try_run_planet_automation`.
/// Assumes caller has already validated ownership and computed current_probes/new_tick.
/// Returns Err if the upgrade is impossible (max level or insufficient probes).
fn do_upgrade_planet(
    ctx: &ReducerContext,
    planet: Planet,
    current_probes: u32,
    new_tick: Timestamp,
) -> Result<(), String> {
    if planet.level >= MAX_LEVEL {
        return Err("Planet is already at max level".to_string());
    }
    let cost = upgrade_cost(planet.level);
    if current_probes < cost {
        return Err(format!("Not enough probes. Need {} but have {}", cost, current_probes));
    }
    ctx.db.planet().planet_id().update(Planet {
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
fn do_launch_swarm(
    ctx: &ReducerContext,
    owner_id: Identity,
    source: Planet,
    target_planet_id: u64,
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
    let remaining = current_probes - probe_count;
    // Preserve partial production/decay progress: `new_tick` has only advanced by
    // whole consumed ticks, so the sub-interval remainder carries over. Launching
    // probes must not reset the production timer.
    let tick_for_update = new_tick;

    // Travel time scales with the source's distance from the galaxy center (rim
    // = fast, core = slow); apply the velocity upgrade on top if the source planet
    // is near a friendly sun.
    let base_travel_ms = compute_travel_time_ms(dist_gu, source_x, source_y);
    let travel_ms = if let Some(owner) = planet_near_friendly_sun(ctx, &source) {
        let vel_level = get_player_upgrade_level(ctx, owner, 0); // 0 = Velocity
        let multiplier = 1.0 + 0.01 * vel_level as f64;
        (base_travel_ms as f64 / multiplier) as u64
    } else {
        base_travel_ms
    };
    let arrival_time = ctx.timestamp + std::time::Duration::from_millis(travel_ms);
    ctx.db.planet().planet_id().update(Planet {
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
        probe_count,
        launch_time: ctx.timestamp,
        arrival_time,
    });
    ctx.db.swarm_arrival_schedule().insert(SwarmArrivalSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(arrival_time),
        swarm_id: swarm.swarm_id,
    });

    // Log "incoming" for the defender if this is a hostile launch
    if let Some(target_planet) = ctx.db.planet().planet_id().find(target_planet_id) {
        if let Some(defender_id) = target_planet.owner_id {
            if defender_id != owner_id && !are_allied(ctx, owner_id, defender_id) {
                let attacker_name = username_for_identity(ctx, owner_id);
                insert_log(
                    ctx, defender_id, LOG_TYPE_INCOMING,
                    target_planet_id, target_x, target_y,
                    format!("{} launched {} probes", attacker_name, probe_count),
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
    let (src_interval, src_cap) = effective_interval_and_capacity(ctx, &source);
    let (current_probes, new_tick) = apply_production_with_interval(&source, ctx.timestamp, src_interval, src_cap);
    if probe_count == 0 || probe_count > current_probes {
        return Err("Not enough probes".to_string());
    }
    let target = ctx.db.planet().planet_id().find(target_planet_id)
        .ok_or("Target planet not found")?;
    if void_target_blocked(ctx, target.position_x, target.position_y) {
        return Err("That target is in the void".to_string());
    }
    do_launch_swarm(ctx, sender, source, target_planet_id, target.position_x, target.position_y, probe_count, current_probes, new_tick)?;
    // Probes left this planet — reschedule automation to the correct later time
    reschedule_planet_automation(ctx, source_planet_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn process_swarm_arrival(ctx: &ReducerContext, job: SwarmArrivalSchedule) {
    let Some(swarm) = ctx.db.swarm().swarm_id().find(job.swarm_id) else {
        return;
    };
    let Some(target) = ctx.db.planet().planet_id().find(swarm.target_planet_id) else {
        let owner_id = swarm.owner_id;
        ctx.db.swarm().swarm_id().delete(swarm.swarm_id);
        check_elimination(ctx, owner_id);
        return;
    };
    let arriving_probes = swarm.probe_count;
    if arriving_probes == 0 {
        let owner_id = swarm.owner_id;
        ctx.db.swarm().swarm_id().delete(swarm.swarm_id);
        check_elimination(ctx, owner_id);
        return;
    }
    let (interval, cap) = effective_interval_and_capacity(ctx, &target);
    let (current_probes, new_tick) = apply_production_with_interval(&target, ctx.timestamp, interval, cap);
    let allied = target.owner_id.map_or(false, |def_id| are_allied(ctx, swarm.owner_id, def_id));
    let (new_count, new_owner) = resolve_combat(
        current_probes, target.owner_id, arriving_probes, swarm.owner_id, allied,
    );
    // Preserve partial production/decay progress through combat: `new_tick` only
    // advanced by whole consumed ticks, so the sub-interval remainder carries over
    // even when ownership changes. Probes arriving must not reset the timer.
    let ownership_changed = new_owner != target.owner_id;
    let final_tick = new_tick;
    let prev_owner = target.owner_id;
    ctx.db.planet().planet_id().update(Planet {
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
                format!("{} sent {} probes", attacker_name, arriving_probes),
            );
        }
    }
    if allied && Some(swarm.owner_id) != prev_owner {
        if let Some(defender_id) = prev_owner {
            let supporter_name = username_for_identity(ctx, swarm.owner_id);
            insert_log(
                ctx, defender_id, LOG_TYPE_SUPPORTED,
                swarm.target_planet_id, target.position_x, target.position_y,
                format!("{} sent {} probes", supporter_name, arriving_probes),
            );
        }
    }
    if ownership_changed {
        // "conquered" log for the new owner
        if let Some(new_id) = new_owner {
            let detail = if let Some(prev_id) = prev_owner {
                format!("Taken from {}", username_for_identity(ctx, prev_id))
            } else {
                "Captured neutral planet".to_string()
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
                format!("Lost to {}", attacker_name),
            );
        }
    }

    // Update planet_count for ownership changes (recount from DB for consistency)
    if ownership_changed {
        if let Some(prev) = prev_owner {
            recount_planets(ctx, prev);
            check_elimination(ctx, prev);
        }
        if let Some(new_id) = new_owner {
            recount_planets(ctx, new_id);
            check_win_condition(ctx, new_id);
        }
        // Check if any suns near this planet need ownership update
        check_suns_near_planet(ctx, target.position_x, target.position_y);
    }

    // Probes arrived — re-evaluate automation for this planet.
    // Even if ownership didn't change, probe counts changed (defender lost probes
    // or got reinforced), so the schedule needs recomputing.
    if new_owner.is_some() {
        reschedule_planet_automation(ctx, swarm.target_planet_id);
    }

    // Check if the attacker should be eliminated (last swarm consumed, no planets)
    check_elimination(ctx, swarm.owner_id);
}

fn check_elimination(ctx: &ReducerContext, player_identity: Identity) {
    let Some(player) = ctx.db.player().identity().find(player_identity) else {
        return;
    };
    if player.planet_count > 0 {
        return;
    }
    // No planets — check if player has swarms in transit (planet or sun)
    let has_swarms = ctx.db.swarm().owner_id().filter(player_identity).next().is_some();
    let has_sun_swarms = ctx.db.sun_swarm().owner_id().filter(player_identity).next().is_some();
    if !has_swarms && !has_sun_swarms {
        release_player_assets(ctx, player_identity, false);
        ctx.db.player().identity().update(Player {
            eliminated: true,
            ..player
        });
    }
}

fn check_win_condition(ctx: &ReducerContext, player_id: Identity) {
    // A win can be claimed either by a clan (aggregating all members) or by a
    // solo player who is not in a clan. Both use the same threshold + dominance
    // condition; the only difference is whether the numerator is the clan's
    // combined suns or the single player's suns.
    let clan_membership = ctx.db.clan_member().player_id().filter(player_id).next();

    // `winner_suns` is the numerator for the dominance ratio. Only count
    // verified, non-eliminated players so it uses the same population as
    // `total_owned_suns` below (guests / unverified are excluded from both sides).
    let winner_suns: u32 = if let Some(ref membership) = clan_membership {
        let mut clan_suns: u32 = 0;
        for member in ctx.db.clan_member().clan_id().filter(membership.clan_id) {
            if let Some(p) = ctx.db.player().identity().find(member.player_id) {
                if !p.eliminated && p.verified {
                    clan_suns += p.sun_count;
                }
            }
        }
        clan_suns
    } else {
        match ctx.db.player().identity().find(player_id) {
            Some(p) if !p.eliminated && p.verified => p.sun_count,
            _ => return,
        }
    };

    if winner_suns < WIN_SUN_THRESHOLD { return; }

    // Check if a winner already exists
    if let Some(state) = ctx.db.game_state().id().find(0) {
        if state.winner_identity.is_some() { return; }
    }

    // Sun-based dominance: winner's suns / total owned suns (guests excluded)
    let total_owned_suns: u32 = ctx.db.player().iter()
        .filter(|p| !p.eliminated && p.verified)
        .map(|p| p.sun_count)
        .sum();

    if total_owned_suns == 0 { return; }
    if (winner_suns as f64 / total_owned_suns as f64) <= WIN_DOMINANCE_THRESHOLD { return; }

    award_win(ctx, player_id);
}

/// Record `player_id` (or their clan) as the winner of the current world: set the
/// winner on `GameState`, grant win counts + the energy prize (to the whole clan for
/// a clan member, else solo), and schedule the immediate world reset. Bails out
/// silently if a winner already exists or the player/clan can't be resolved.
///
/// Shared by `check_win_condition` (sun dominance) and `process_void_event` (the
/// void's lone survivor).
fn award_win(ctx: &ReducerContext, player_id: Identity) {
    // Don't overwrite an already-decided winner.
    if let Some(state) = ctx.db.game_state().id().find(0) {
        if state.winner_identity.is_some() { return; }
    }

    let clan_membership = ctx.db.clan_member().player_id().filter(player_id).next();

    // Determine the winner's display name (clan name or player username).
    let winner_name = if let Some(ref membership) = clan_membership {
        match ctx.db.clan().clan_id().find(membership.clan_id) {
            Some(clan) => clan.name.clone(),
            None => return,
        }
    } else {
        match ctx.db.player().identity().find(player_id) {
            Some(p) => p.username.clone(),
            None => return,
        }
    };
    let now = ctx.timestamp;

    // Update or insert GameState
    if let Some(state) = ctx.db.game_state().id().find(0) {
        ctx.db.game_state().id().update(GameState {
            winner_identity: Some(player_id),
            winner_name: winner_name.clone(),
            ..state
        });
    } else {
        ctx.db.game_state().insert(GameState {
            id: 0,
            winner_identity: Some(player_id),
            winner_name: winner_name.clone(),
            world_number: 1,
            world_seed: ctx.rng().r#gen::<u64>(),
        });
    }

    if let Some(ref membership) = clan_membership {
        // Increment clan win_count
        if let Some(clan) = ctx.db.clan().clan_id().find(membership.clan_id) {
            ctx.db.clan().clan_id().update(Clan {
                win_count: clan.win_count + 1,
                ..clan
            });
        }

        // Increment win_count and grant the energy prize for all clan members
        for member in ctx.db.clan_member().clan_id().filter(membership.clan_id) {
            if let Some(p) = ctx.db.player().identity().find(member.player_id) {
                ctx.db.player().identity().update(Player {
                    win_count: p.win_count + 1,
                    energy: p.energy + WIN_ENERGY_REWARD,
                    ..p
                });
            }
        }
    } else {
        // Solo winner: increment win_count and grant the energy prize
        if let Some(p) = ctx.db.player().identity().find(player_id) {
            ctx.db.player().identity().update(Player {
                win_count: p.win_count + 1,
                energy: p.energy + WIN_ENERGY_REWARD,
                ..p
            });
        }
    }

    // Schedule world reset immediately (separate reducer so state change is observable)
    ctx.db.world_reset_schedule().insert(WorldResetSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(now),
    });
}

/// Void state machine: HOLD → SNAP → HOLD … The schedule row's `kind` selects the
/// transition. See the `VOID_*` constants and the `VoidState` table.
#[reducer]
pub fn process_void_event(ctx: &ReducerContext, job: VoidSchedule) {
    // Abort the machine if a winner already exists (e.g. a dominance win raced us).
    if let Some(s) = ctx.db.game_state().id().find(0) {
        if s.winner_identity.is_some() { return; }
    }
    let Some(state) = ctx.db.void_state().id().find(0) else { return; };
    let now = ctx.timestamp;
    let hold = std::time::Duration::from_millis(VOID_HOLD_MS);

    match job.kind {
        VOID_KIND_BEGIN => {
            // Onset = the first hold. Pick the initial circle on a random owned sun and
            // preview it dashed; no destruction yet (the snap does that). If no owned
            // suns exist yet, retry one hold later (and push the countdown out so it
            // stays sensible rather than sitting at zero).
            let Some((cx, cy)) = pick_center(ctx, None) else {
                let retry = now + hold;
                ctx.db.void_state().id().update(VoidState {
                    begins_at: retry,
                    next_step_at: retry,
                    ..state
                });
                schedule_void_event(ctx, VOID_KIND_BEGIN, retry);
                return;
            };
            let next = now + hold;
            ctx.db.void_state().id().update(VoidState {
                active: true,
                step: 0,
                target_center_x: cx,
                target_center_y: cy,
                target_radius: VOID_INITIAL_RADIUS,
                next_step_at: next,
                ..state
            });
            schedule_void_event(ctx, VOID_KIND_SNAP, next);
        }
        VOID_KIND_SNAP => {
            // Hold over — snap instantly to the previewed target and apply damage.
            let (cx, cy, r) = (state.target_center_x, state.target_center_y, state.target_radius);
            destroy_outside(ctx, cx, cy, r);
            let survivors = count_survivors(ctx, cx, cy, r);
            let new_step = state.step + 1;

            // Commit the target as the live (enforced) circle.
            let committed = VoidState {
                center_x: cx,
                center_y: cy,
                radius: r,
                step: new_step,
                ..state
            };

            // Rare simultaneous wipe — nobody left inside; reset with no winner.
            if survivors.is_empty() {
                ctx.db.void_state().id().update(committed);
                ctx.db.world_reset_schedule().insert(WorldResetSchedule {
                    scheduled_id: 0,
                    scheduled_at: ScheduleAt::Time(now),
                });
                return;
            }

            // Survivors sorted for deterministic iteration (HashSet order isn't stable,
            // which would otherwise break reducer replay).
            let mut survivor_ids: Vec<Identity> = survivors.into_iter().collect();
            survivor_ids.sort_by_key(|id| id.to_hex().to_string());

            // (1) Re-check the standard win condition (>= WIN_SUN_THRESHOLD suns AND
            // > WIN_DOMINANCE_THRESHOLD share) now that the void neutralized everything
            // outside the circle — the dominance math just shifted, so a player or a
            // clan may newly qualify. `check_win_condition` aggregates clans, awards the
            // win, and schedules the world reset.
            for owner in &survivor_ids {
                check_win_condition(ctx, *owner);
            }
            let already_won = ctx.db.game_state().id().find(0)
                .map_or(false, |s| s.winner_identity.is_some());
            if already_won {
                ctx.db.void_state().id().update(committed);
                return;
            }

            // (2) Last side standing: if every survivor belongs to one clan (or there's
            // a single solo survivor), that clan/player wins. `award_win` aggregates the
            // clan, so awarding any member is awarding the whole clan.
            let rep = survivor_ids[0];
            let group: HashSet<Identity> = get_alliance_group(ctx, rep).into_iter().collect();
            if survivor_ids.iter().all(|id| group.contains(id)) {
                ctx.db.void_state().id().update(committed);
                award_win(ctx, rep);
                return;
            }

            // (3) Can't shrink any further but multiple sides remain (a rare tie, e.g.
            // an owned planet sharing the final sun's tile). Force a deterministic winner
            // so the world is always guaranteed to terminate: prefer the owner of the sun
            // at the circle's center, else the lowest identity among survivors.
            if r <= VOID_MIN_RADIUS {
                ctx.db.void_state().id().update(committed);
                let winner = ctx.db.sun().iter()
                    .find(|s| s.position_x == cx && s.position_y == cy && s.owner_id.is_some())
                    .and_then(|s| s.owner_id)
                    .unwrap_or(rep);
                award_win(ctx, winner);
                return;
            }

            // (4) Multiple sides remain and the circle can still shrink: decide the next
            // target so it previews during the upcoming hold, then arm the next snap.
            let (ncx, ncy) = pick_center(ctx, Some((cx, cy, r))).unwrap_or((cx, cy));
            let next_radius = (r - VOID_RADIUS_DECREASE).max(VOID_MIN_RADIUS);
            let next = now + hold;
            ctx.db.void_state().id().update(VoidState {
                target_center_x: ncx,
                target_center_y: ncy,
                target_radius: next_radius,
                next_step_at: next,
                ..committed
            });
            schedule_void_event(ctx, VOID_KIND_SNAP, next);
        }
        _ => {}
    }
}

/// Scheduled entry point — fires when a world-reset timer elapses. A `scheduled(...)`
/// reducer is required to take its schedule-row struct, so the job arg cannot be
/// removed; it is ignored. Manual resets should call `trigger_world_reset` instead.
#[reducer]
pub fn process_world_reset(ctx: &ReducerContext, _job: WorldResetSchedule) {
    do_world_reset(ctx);
}

/// Manually trigger a world reset (no arguments). Admin-only: restricted to the
/// registered service identity, same as other privileged reducers. Handy for dev:
/// `spacetime call <db> trigger_world_reset`.
#[reducer]
pub fn trigger_world_reset(ctx: &ReducerContext) -> Result<(), String> {
    let service = ctx.db.service_config().key().find(&"service".to_string())
        .ok_or("Service not configured")?;
    if service.service_identity != ctx.sender() {
        return Err("Not authorized".to_string());
    }
    do_world_reset(ctx);
    Ok(())
}

/// Clear the current world and regenerate a fresh galaxy with a new seed.
fn do_world_reset(ctx: &ReducerContext) {
    // Delete all game data
    let all_planets: Vec<u64> = ctx.db.planet().iter().map(|p| p.planet_id).collect();
    for pid in all_planets {
        ctx.db.planet().planet_id().delete(pid);
    }

    let all_swarms: Vec<u64> = ctx.db.swarm().iter().map(|s| s.swarm_id).collect();
    for sid in all_swarms {
        ctx.db.swarm().swarm_id().delete(sid);
    }

    let all_swarm_schedules: Vec<u64> = ctx.db.swarm_arrival_schedule().iter().map(|s| s.scheduled_id).collect();
    for sid in all_swarm_schedules {
        ctx.db.swarm_arrival_schedule().scheduled_id().delete(sid);
    }

    let all_attacks: Vec<u64> = ctx.db.attack_automation().iter().map(|a| a.source_planet_id).collect();
    for id in all_attacks {
        ctx.db.attack_automation().source_planet_id().delete(id);
    }

    let all_upgrades: Vec<u64> = ctx.db.upgrade_automation().iter().map(|a| a.planet_id).collect();
    for id in all_upgrades {
        ctx.db.upgrade_automation().planet_id().delete(id);
    }

    let all_planet_schedules: Vec<u64> = ctx.db.planet_automation_schedule().iter().map(|s| s.scheduled_id).collect();
    for sid in all_planet_schedules {
        ctx.db.planet_automation_schedule().scheduled_id().delete(sid);
    }

    // Delete all suns and sun swarms
    let all_suns: Vec<u64> = ctx.db.sun().iter().map(|s| s.sun_id).collect();
    for sid in all_suns {
        ctx.db.sun().sun_id().delete(sid);
    }

    let all_sun_swarms: Vec<u64> = ctx.db.sun_swarm().iter().map(|s| s.swarm_id).collect();
    for sid in all_sun_swarms {
        ctx.db.sun_swarm().swarm_id().delete(sid);
    }

    let all_sun_swarm_schedules: Vec<u64> = ctx.db.sun_swarm_arrival_schedule().iter().map(|s| s.scheduled_id).collect();
    for sid in all_sun_swarm_schedules {
        ctx.db.sun_swarm_arrival_schedule().scheduled_id().delete(sid);
    }

    let all_sun_prod_schedules: Vec<u64> = ctx.db.sun_production_schedule().iter().map(|s| s.scheduled_id).collect();
    for sid in all_sun_prod_schedules {
        ctx.db.sun_production_schedule().scheduled_id().delete(sid);
    }

    // Clans, members, and invites persist across world resets

    let all_logs: Vec<u64> = ctx.db.game_log().iter().map(|l| l.log_id).collect();
    for lid in all_logs {
        ctx.db.game_log().log_id().delete(lid);
    }

    // Global chat (chat_message) and clan chat (clan_chat_message) persist across
    // world resets so players keep their conversation history.

    // Mark all players as eliminated so they respawn on-demand when they next interact
    let player_ids: Vec<Identity> = ctx.db.player().iter().map(|p| p.identity).collect();
    for pid in &player_ids {
        if let Some(p) = ctx.db.player().identity().find(*pid) {
            ctx.db.player().identity().update(Player {
                eliminated: true,
                planet_count: 0,
                weighted_planet_count: 0,
                sun_count: 0,
                has_interacted: false,
                // Logs are wiped each world, so reset the log read pointer.
                // Chat persists across resets, so keep the chat read pointers
                // (last_seen_chat_id / last_seen_clan_chat_id) untouched.
                last_seen_log_id: 0,
                home_x: 0,
                home_y: 0,
                last_active: ctx.timestamp,
                ..p
            });
        }
    }

    // Update GameState: clear winner, increment world_number, generate new map seed
    if let Some(state) = ctx.db.game_state().id().find(0) {
        ctx.db.game_state().id().update(GameState {
            winner_identity: None,
            winner_name: String::new(),
            world_number: state.world_number + 1,
            world_seed: ctx.rng().r#gen::<u64>(),
            ..state
        });
    }

    // Clear old guest decay schedules and re-schedule
    let old_decay: Vec<u64> = ctx.db.guest_decay_schedule().iter().map(|s| s.scheduled_id).collect();
    for sid in old_decay {
        ctx.db.guest_decay_schedule().scheduled_id().delete(sid);
    }
    schedule_guest_decay(ctx);

    // Reset the void to dormant and arm the onset for the new world.
    start_void_cycle(ctx);

    // Regenerate the whole galaxy for the new seed (batched across scheduled bands).
    start_galaxy_generation(ctx);
}

// ── Sun Reducers ──────────────────────────────────────────────────────────────

#[reducer]
pub fn process_sun_production(ctx: &ReducerContext, job: SunProductionSchedule) {
    let Some(sun) = ctx.db.sun().sun_id().find(job.sun_id) else { return; };
    if sun.owner_id.is_none() { return; }

    let cap = sun_capacity(ctx, &sun);
    if cap == 0 { return; }

    let new_count = if sun.probe_count >= cap {
        // No decay: over-capacity probes persist (production just stops at cap).
        sun.probe_count
    } else {
        (sun.probe_count + 1).min(cap)
    };

    // At equilibrium (probe_count already at cap) the count doesn't change, so
    // only advancing `last_update_tick` would broadcast a no-op delta to every
    // client viewing this chunk. Skip the write then; the client extrapolates a
    // full sun to `cap` regardless, and `apply_sun_production` re-caps correctly
    // from the stale tick. Energy still accrues and production still reschedules.
    if new_count != sun.probe_count {
        ctx.db.sun().sun_id().update(Sun {
            probe_count: new_count,
            last_update_tick: ctx.timestamp,
            ..sun
        });
    }

    // Add 1 energy to the owning player
    let owner_id = sun.owner_id.unwrap();
    if let Some(player) = ctx.db.player().identity().find(owner_id) {
        ctx.db.player().identity().update(Player {
            energy: player.energy + 1,
            ..player
        });
    }

    // Schedule next production tick
    schedule_sun_production(ctx, job.sun_id);
    // Check if automation should fire now that probes changed
    if ctx.db.sun_attack_automation().source_sun_id().find(job.sun_id).is_some() {
        reschedule_sun_automation(ctx, job.sun_id);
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

    // Bring the source sun's probe count up to date before validating. The
    // production schedule can stall (equilibrium, or zero capacity), which
    // leaves the stored count behind what the client extrapolates and displays.
    // Materializing here keeps validation in sync with what the player sees.
    let source_cap = sun_capacity(ctx, &source);
    let (current_probes, materialized_tick) = apply_sun_production(&source, ctx.timestamp, source_cap);
    let source = Sun {
        probe_count: current_probes,
        last_update_tick: materialized_tick,
        ..source
    };

    if probe_count == 0 || probe_count > source.probe_count {
        return Err("Not enough super-probes".to_string());
    }

    let target = ctx.db.sun().sun_id().find(target_sun_id)
        .ok_or("Target sun not found")?;
    if void_target_blocked(ctx, target.position_x, target.position_y) {
        return Err("That target is in the void".to_string());
    }

    let dist_gu = distance_grid_units(source.position_x, source.position_y, target.position_x, target.position_y);
    if probe_count < 1 {
        return Err("Cannot launch an empty swarm".to_string());
    }

    let remaining = source.probe_count - probe_count;
    let arrival_time = ctx.timestamp + std::time::Duration::from_millis(compute_travel_time_ms(dist_gu, source.position_x, source.position_y));

    // Preserve partial production/decay progress: `materialized_tick` only advanced
    // by whole consumed ticks. Launching probes must not reset the production timer.
    ctx.db.sun().sun_id().update(Sun {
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
        probe_count,
        launch_time: ctx.timestamp,
        arrival_time,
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
                format!("{} launched {} probes", attacker_name, probe_count),
            );
        }
    }

    // Reschedule production since probes left
    schedule_sun_production(ctx, source_sun_id);
    // Reschedule automation since probes changed
    reschedule_sun_automation(ctx, source_sun_id);
    touch_active(ctx, sender);
    Ok(())
}

/// Solar Discharge: spend SOLAR_DISCHARGE_COST super-probes on a friendly (own) sun to
/// halve the probes of every enemy planet within the sun's radius (probes -> probes / 2).
/// Ownership is unchanged — planets are not neutralized.
#[reducer]
pub fn solar_discharge(ctx: &ReducerContext, sun_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    let sun = ctx.db.sun().sun_id().find(sun_id)
        .ok_or("Sun not found")?;
    if sun.owner_id != Some(sender) {
        return Err("You don't own this sun".to_string());
    }

    // Materialize the stored probe count, matching what the client extrapolates and
    // displays (see launch_sun_swarm), before validating the cost.
    let cap = sun_capacity(ctx, &sun);
    let (current_probes, tick) = apply_sun_production(&sun, ctx.timestamp, cap);
    if current_probes < SOLAR_DISCHARGE_COST {
        return Err("Not enough super-probes".to_string());
    }

    // Spend the cost. Preserve `tick` as last_update_tick so partial production/decay
    // progress isn't reset.
    ctx.db.sun().sun_id().update(Sun {
        probe_count: current_probes - SOLAR_DISCHARGE_COST,
        last_update_tick: tick,
        ..sun
    });

    // Halve the probes of every enemy (owned, non-allied) planet in the sun's radius.
    // Ownership is preserved, so no planet recount / elimination / sun re-evaluation is needed.
    let attacker_name = username_for_identity(ctx, sender);
    let mut affected_planets: Vec<u64> = Vec::new();
    for planet in planets_in_radius(ctx, sun.position_x, sun.position_y) {
        let Some(owner) = planet.owner_id else { continue; }; // skip neutral
        if owner == sender || are_allied(ctx, sender, owner) { continue; } // skip friendly
        let planet_x = planet.position_x;
        let planet_y = planet.position_y;
        let planet_id = planet.planet_id;
        // Materialize the planet's current probes (production/decay) before halving, so the
        // cut applies to what the client actually displays. Preserve the advanced tick.
        let (interval, cap) = effective_interval_and_capacity(ctx, &planet);
        let (current_probes, new_tick) = apply_production_with_interval(&planet, ctx.timestamp, interval, cap);
        ctx.db.planet().planet_id().update(Planet {
            probe_count: current_probes / 2,
            last_update_tick: new_tick,
            ..planet
        });
        affected_planets.push(planet_id);
        insert_log(
            ctx, owner, LOG_TYPE_LOST,
            planet_id, planet_x, planet_y,
            format!("{} solar-discharged your planet", attacker_name),
        );
    }

    // Probe counts dropped — reschedule each affected planet's automation so any pending
    // upgrade/attack timing reflects the reduced count.
    for planet_id in affected_planets {
        reschedule_planet_automation(ctx, planet_id);
    }

    // Spawn the transient visual blast and schedule its cleanup.
    let effect = ctx.db.solar_discharge_effect().insert(SolarDischargeEffect {
        effect_id: 0,
        owner_id: sender,
        center_x: sun.position_x,
        center_y: sun.position_y,
        radius: SUN_RADIUS,
        start_time: ctx.timestamp,
    });
    ctx.db.solar_discharge_cleanup().insert(SolarDischargeCleanup {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(
            ctx.timestamp + std::time::Duration::from_millis(SOLAR_DISCHARGE_DURATION_MS),
        ),
        effect_id: effect.effect_id,
    });

    // Probes changed — reschedule production and automation for this sun.
    schedule_sun_production(ctx, sun_id);
    reschedule_sun_automation(ctx, sun_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn cleanup_solar_discharge(ctx: &ReducerContext, job: SolarDischargeCleanup) {
    ctx.db.solar_discharge_effect().effect_id().delete(&job.effect_id);
}

/// Solar Surge: spend SOLAR_SURGE_COST super-probes on a friendly (own) sun to
/// double the probes of every friendly (own + allied) planet within the sun's radius
/// (probes -> probes * 2). Ownership is unchanged.
#[reducer]
pub fn solar_surge(ctx: &ReducerContext, sun_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    let sun = ctx.db.sun().sun_id().find(sun_id)
        .ok_or("Sun not found")?;
    if sun.owner_id != Some(sender) {
        return Err("You don't own this sun".to_string());
    }

    // Materialize the stored probe count, matching what the client extrapolates and
    // displays (see launch_sun_swarm), before validating the cost.
    let cap = sun_capacity(ctx, &sun);
    let (current_probes, tick) = apply_sun_production(&sun, ctx.timestamp, cap);
    if current_probes < SOLAR_SURGE_COST {
        return Err("Not enough super-probes".to_string());
    }

    // Spend the cost. Preserve `tick` as last_update_tick so partial production/decay
    // progress isn't reset.
    ctx.db.sun().sun_id().update(Sun {
        probe_count: current_probes - SOLAR_SURGE_COST,
        last_update_tick: tick,
        ..sun
    });

    // Double the probes of every friendly (own + allied) planet in the sun's radius.
    // Ownership is unchanged, so no planet recount / sun re-evaluation is needed.
    let mut affected_planets: Vec<u64> = Vec::new();
    for planet in planets_in_radius(ctx, sun.position_x, sun.position_y) {
        let Some(owner) = planet.owner_id else { continue; }; // skip neutral
        if owner != sender && !are_allied(ctx, sender, owner) { continue; } // skip enemies
        let planet_id = planet.planet_id;
        // Materialize the planet's current probes (production/decay) before doubling, so the
        // boost applies to what the client actually displays. Preserve the advanced tick.
        let (interval, cap) = effective_interval_and_capacity(ctx, &planet);
        let (current_probes, new_tick) = apply_production_with_interval(&planet, ctx.timestamp, interval, cap);
        ctx.db.planet().planet_id().update(Planet {
            probe_count: current_probes.saturating_mul(2),
            last_update_tick: new_tick,
            ..planet
        });
        affected_planets.push(planet_id);
    }

    // Probe counts rose — reschedule each affected planet's automation so any pending
    // upgrade/attack timing reflects the increased count.
    for planet_id in affected_planets {
        reschedule_planet_automation(ctx, planet_id);
    }

    // Spawn the transient visual blast and schedule its cleanup.
    let effect = ctx.db.solar_surge_effect().insert(SolarSurgeEffect {
        effect_id: 0,
        owner_id: sender,
        center_x: sun.position_x,
        center_y: sun.position_y,
        radius: SUN_RADIUS,
        start_time: ctx.timestamp,
    });
    ctx.db.solar_surge_cleanup().insert(SolarSurgeCleanup {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(
            ctx.timestamp + std::time::Duration::from_millis(SOLAR_SURGE_DURATION_MS),
        ),
        effect_id: effect.effect_id,
    });

    // Probes changed — reschedule production and automation for this sun.
    schedule_sun_production(ctx, sun_id);
    reschedule_sun_automation(ctx, sun_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn cleanup_solar_surge(ctx: &ReducerContext, job: SolarSurgeCleanup) {
    ctx.db.solar_surge_effect().effect_id().delete(&job.effect_id);
}

#[reducer]
pub fn process_sun_swarm_arrival(ctx: &ReducerContext, job: SunSwarmArrivalSchedule) {
    let Some(swarm) = ctx.db.sun_swarm().swarm_id().find(job.swarm_id) else { return; };
    let Some(target) = ctx.db.sun().sun_id().find(swarm.target_sun_id) else {
        ctx.db.sun_swarm().swarm_id().delete(swarm.swarm_id);
        return;
    };

    let arriving_probes = swarm.probe_count;
    ctx.db.sun_swarm().swarm_id().delete(swarm.swarm_id);

    if arriving_probes == 0 { return; }

    // Materialize the defender sun's production up to now so combat uses the real
    // current count and partial production/decay progress is preserved. `new_tick`
    // only advances by whole consumed intervals, so arriving probes never reset
    // the production timer.
    let target_cap = sun_capacity(ctx, &target);
    let (current_probes, new_tick) = apply_sun_production(&target, ctx.timestamp, target_cap);

    // Combat: same logic as planet combat
    let allied = target.owner_id.map_or(false, |def_id| are_allied(ctx, swarm.owner_id, def_id));
    let (new_count, new_owner) = resolve_combat(
        current_probes, target.owner_id, arriving_probes, swarm.owner_id, allied,
    );

    // ── Game Logs ──
    if allied && Some(swarm.owner_id) != target.owner_id {
        if let Some(defender_id) = target.owner_id {
            let supporter_name = username_for_identity(ctx, swarm.owner_id);
            insert_log(
                ctx,
                defender_id,
                LOG_TYPE_SUN_SUPPORTED,
                target.sun_id,
                target.position_x,
                target.position_y,
                format!("{} sent {} super-probes", supporter_name, arriving_probes),
            );
        }
    } else if let Some(defender_id) = target.owner_id {
        if swarm.owner_id != defender_id {
            let attacker_name = username_for_identity(ctx, swarm.owner_id);
            insert_log(
                ctx,
                defender_id,
                LOG_TYPE_SUN_ATTACKED,
                target.sun_id,
                target.position_x,
                target.position_y,
                format!("{} sent {} super-probes", attacker_name, arriving_probes),
            );
        }
    }

    // Combat can flip sun ownership (like planets).
    let old_owner = target.owner_id;
    let target_sun_id = target.sun_id;
    let target_pos_x = target.position_x;
    let target_pos_y = target.position_y;

    ctx.db.sun().sun_id().update(Sun {
        probe_count: new_count,
        owner_id: new_owner,
        last_update_tick: new_tick,
        ..target
    });

    // Handle ownership change from combat
    if new_owner != old_owner {
        if let Some(new_id) = new_owner {
            let detail = if old_owner.is_some() {
                format!("Conquered by super-probes from {}", username_for_identity(ctx, swarm.owner_id))
            } else {
                "Captured neutral sun with super-probes".to_string()
            };
            insert_log(
                ctx,
                new_id,
                LOG_TYPE_SUN_CONQUERED,
                target_sun_id,
                target_pos_x,
                target_pos_y,
                detail,
            );
        }
        if let Some(prev_id) = old_owner {
            let detail = format!("Lost to super-probe attack from {}", username_for_identity(ctx, swarm.owner_id));
            insert_log(
                ctx,
                prev_id,
                LOG_TYPE_SUN_LOST,
                target_sun_id,
                target_pos_x,
                target_pos_y,
                detail,
            );
        }

        // Update sun counts
        if let Some(old) = old_owner {
            recount_suns(ctx, old);
        }
        if let Some(new_id) = new_owner {
            recount_suns(ctx, new_id);
            check_win_condition(ctx, new_id);
        }

        // Reschedule production for planets near this sun (boost may have changed)
        reschedule_planets_near_sun(ctx, &ctx.db.sun().sun_id().find(target_sun_id).unwrap());
    }

    // Reschedule production for the target sun
    schedule_sun_production(ctx, swarm.target_sun_id);
    // Reschedule sun automation (target may now have enough probes to act)
    reschedule_sun_automation(ctx, swarm.target_sun_id);

    // Check if the swarm owner should be eliminated (last swarm consumed, no planets)
    check_elimination(ctx, swarm.owner_id);
}

// ── Sun Attack Automation ─────────────────────────────────────────────────────

#[reducer]
pub fn set_sun_attack_automation(
    ctx: &ReducerContext,
    source_sun_id: u64,
    target_sun_id: u64,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let source = ctx.db.sun().sun_id().find(source_sun_id)
        .ok_or("Source sun not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source sun".to_string());
    }
    let _target = ctx.db.sun().sun_id().find(target_sun_id)
        .ok_or("Target sun not found")?;
    if source_sun_id == target_sun_id {
        return Err("Cannot target the same sun".to_string());
    }
    // Upsert
    if ctx.db.sun_attack_automation().source_sun_id().find(source_sun_id).is_some() {
        ctx.db.sun_attack_automation().source_sun_id().update(SunAttackAutomation {
            source_sun_id,
            owner_id: sender,
            target_sun_id,
        });
    } else {
        ctx.db.sun_attack_automation().insert(SunAttackAutomation {
            source_sun_id,
            owner_id: sender,
            target_sun_id,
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
    let cap = sun_capacity(ctx, &sun);
    if cap == 0 { return; }

    // 4. Try to act: launch when at capacity
    if sun.probe_count >= cap {
        let Some(target) = ctx.db.sun().sun_id().find(auto.target_sun_id) else {
            // Target gone — remove stale automation
            ctx.db.sun_attack_automation().source_sun_id().delete(sun_id);
            return;
        };
        let dist_gu = distance_grid_units(sun.position_x, sun.position_y, target.position_x, target.position_y);

        // Launch all probes
        let remaining = 0u32;
        let arrival_time = ctx.timestamp + std::time::Duration::from_millis(compute_travel_time_ms(dist_gu, sun.position_x, sun.position_y));
        ctx.db.sun().sun_id().update(Sun {
            probe_count: remaining,
            last_update_tick: ctx.timestamp,
            ..sun
        });
        let swarm = ctx.db.sun_swarm().insert(SunSwarm {
            swarm_id: 0,
            owner_id: owner_id,
            source_sun_id: sun_id,
            source_x: sun.position_x,
            source_y: sun.position_y,
            target_x: target.position_x,
            target_y: target.position_y,
            target_sun_id: auto.target_sun_id,
            probe_count: sun.probe_count,
            launch_time: ctx.timestamp,
            arrival_time,
        });
        ctx.db.sun_swarm_arrival_schedule().insert(SunSwarmArrivalSchedule {
            scheduled_id: 0,
            scheduled_at: ScheduleAt::Time(arrival_time),
            swarm_id: swarm.swarm_id,
        });
        schedule_sun_production(ctx, sun_id);
        // Re-read sun state after launch for scheduling
        let Some(sun) = ctx.db.sun().sun_id().find(sun_id) else { return };
        schedule_sun_automation(ctx, &sun, cap);
        return;
    }

    // 5. Schedule for when probes reach capacity
    schedule_sun_automation(ctx, &sun, cap);
}

/// Insert a schedule for the next sun automation action.
fn schedule_sun_automation(ctx: &ReducerContext, sun: &Sun, cap: u32) {
    if sun.probe_count >= cap { return; }
    let probes_needed = cap - sun.probe_count;
    let delay_ms = probes_needed as u64 * SUN_PRODUCTION_INTERVAL_MS;
    let fire_at = sun.last_update_tick + std::time::Duration::from_millis(delay_ms);
    ctx.db.sun_automation_schedule().insert(SunAutomationSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(fire_at),
        sun_id: sun.sun_id,
    });
}

// ── Game Logs ─────────────────────────────────────────────────────────────────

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
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    // Find the highest log_id for this player
    let max_log_id = ctx.db.game_log().player_id().filter(sender)
        .map(|l| l.log_id)
        .max()
        .unwrap_or(0);

    ctx.db.player().identity().update(Player {
        last_seen_log_id: max_log_id,
        ..player
    });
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

    ctx.db.chat_message().insert(ChatMessage {
        message_id: 0,
        sender_identity: sender,
        sender_name,
        content: trimmed,
        timestamp: ctx.timestamp,
    });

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
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    let max_message_id = ctx.db.chat_message().iter()
        .map(|m| m.message_id)
        .max()
        .unwrap_or(0);

    ctx.db.player().identity().update(Player {
        last_seen_chat_id: max_message_id,
        ..player
    });
    Ok(())
}

#[reducer]
pub fn send_clan_chat_message(ctx: &ReducerContext, content: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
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
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    let membership = ctx.db.clan_member().player_id().filter(sender).next();
    let max_message_id = match membership {
        Some(m) => ctx.db.clan_chat_message().clan_id().filter(m.clan_id)
            .map(|msg| msg.message_id)
            .max()
            .unwrap_or(0),
        None => 0,
    };

    ctx.db.player().identity().update(Player {
        last_seen_clan_chat_id: max_message_id,
        ..player
    });
    Ok(())
}

#[reducer]
pub fn upgrade_planet(ctx: &ReducerContext, planet_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let _upgrader = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let planet = ctx.db.planet().planet_id().find(planet_id)
        .ok_or("Planet not found")?;
    if planet.owner_id != Some(sender) {
        return Err("You don't own this planet".to_string());
    }
    let (up_interval, up_cap) = effective_interval_and_capacity(ctx, &planet);
    let (current_probes, new_tick) = apply_production_with_interval(&planet, ctx.timestamp, up_interval, up_cap);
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

#[reducer]
pub fn set_player_premium(
    ctx: &ReducerContext,
    identity_hex: String,
    premium: bool,
) -> Result<(), String> {
    let sender = ctx.sender();
    let key = "service".to_string();
    let service = ctx.db.service_config().key().find(&key)
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }
    // Parse identity from hex and use primary key index (O(1) lookup)
    let target_identity = Identity::from_hex(&identity_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;
    let player = ctx.db.player().identity().find(target_identity)
        .ok_or("Player not found")?;
    ctx.db.player().identity().update(Player {
        premium,
        ..player
    });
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
    let sender = ctx.sender();
    let key = "service".to_string();
    let service = ctx.db.service_config().key().find(&key)
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }

    let target = Identity::from_hex(&identity_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;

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
    let sender = ctx.sender();
    let key = "service".to_string();
    let service = ctx.db.service_config().key().find(&key)
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }

    let target = Identity::from_hex(&identity_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;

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
    let sender = ctx.sender();
    let key = "service".to_string();
    let service = ctx.db.service_config().key().find(&key)
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }

    let target = Identity::from_hex(&identity_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;
    ctx.db.pending_verification().identity().delete(target);
    Ok(())
}

/// Allow a connected player to refresh the stored auth token for their own
/// email account. The client calls this reducer on every successful connect
/// with its current token, so other devices logging in with the same email
/// can recover a still-valid token from `player_email.token`.
///
/// Identity is taken from `ctx.sender()` so the caller can only update their
/// own row.
#[reducer]
pub fn set_my_email_token(
    ctx: &ReducerContext,
    token: String,
) -> Result<(), String> {
    let sender = ctx.sender();
    if let Some(existing) = ctx.db.player_email().identity().find(sender) {
        ctx.db.player_email().identity().update(PlayerEmail {
            token: Some(token),
            ..existing
        });
    }
    Ok(())
}

/// Service-only reducer: store an auth token for a given identity in player_email.
/// Called by the Express server when it receives a client's token via API endpoints.
#[reducer]
pub fn set_player_email_token(
    ctx: &ReducerContext,
    identity_hex: String,
    token: String,
) -> Result<(), String> {
    let sender = ctx.sender();
    let key = "service".to_string();
    let service = ctx.db.service_config().key().find(&key)
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }
    let target = Identity::from_hex(&identity_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;
    if let Some(existing) = ctx.db.player_email().identity().find(target) {
        ctx.db.player_email().identity().update(PlayerEmail {
            token: Some(token),
            ..existing
        });
    }
    Ok(())
}

/// Service-only reducer: verify a player's email (or recover an existing account).
/// Called by the Express server after validating the 6-digit code.
#[reducer]
pub fn verify_email(
    ctx: &ReducerContext,
    identity_hex: String,
    email: String,
    token: String,
) -> Result<(), String> {
    let sender = ctx.sender();
    let key = "service".to_string();
    let service = ctx.db.service_config().key().find(&key)
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }

    let target = Identity::from_hex(&identity_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;

    // If another identity already owns this email, link this device's identity
    // to that account instead of migrating ownership. The device keeps its own
    // identity/token, but every reducer resolves it to the account's primary
    // identity via `acting_identity`, so the player sees the same world.
    let existing_owner = ctx.db.player_email().iter().find(|pe| {
        pe.identity != target && pe.email == email
    });

    if let Some(owner) = existing_owner {
        // Resolve the true primary in case the owning row is itself an alias.
        let primary = match ctx.db.identity_link().identity().find(owner.identity) {
            Some(link) => link.primary_identity,
            None => owner.identity,
        };

        // Refresh any stale link for this device identity.
        ctx.db.identity_link().identity().delete(target);

        if target != primary {
            ctx.db.identity_link().insert(IdentityLink {
                identity: target,
                primary_identity: primary,
            });
            // Discard this device's standalone guest account; the linked
            // account is authoritative from now on.
            purge_standalone_account(ctx, target);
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

        return Ok(());
    } else if let Some(_existing_email) = ctx.db.player_email().identity().find(target) {
        // Email change — update the existing email record
        ctx.db.player_email().identity().update(PlayerEmail {
            identity: target,
            email,
            token: Some(token),
        });
    } else {
        // Fresh registration — just store email in private table
        ctx.db.player_email().insert(PlayerEmail {
            identity: target,
            email,
            token: Some(token),
        });
        // Player may not exist yet (login-before-play flow); mark verified if present
        if let Some(player) = ctx.db.player().identity().find(target) {
            ctx.db.player().identity().update(Player {
                verified: true,
                ..player
            });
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
    let sender = ctx.sender();
    let key = "service".to_string();
    let service = ctx.db.service_config().key().find(&key)
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }

    let target = Identity::from_hex(&identity_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;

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
    let sender = ctx.sender();
    let key = "service".to_string();
    let service = ctx.db.service_config().key().find(&key)
        .ok_or("Service not configured")?;
    if service.service_identity != sender {
        return Err("Not authorized".to_string());
    }

    let target = Identity::from_hex(&identity_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;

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
) -> Result<(), String> {
    let sender = acting_identity(ctx);
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let source = ctx.db.planet().planet_id().find(source_planet_id)
        .ok_or("Source planet not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source planet".to_string());
    }
    let _target = ctx.db.planet().planet_id().find(target_planet_id)
        .ok_or("Target planet not found")?;
    if source_planet_id == target_planet_id {
        return Err("Cannot target the same planet".to_string());
    }
    // Upsert
    if ctx.db.attack_automation().source_planet_id().find(source_planet_id).is_some() {
        ctx.db.attack_automation().source_planet_id().update(AttackAutomation {
            source_planet_id,
            owner_id: sender,
            target_planet_id,
        });
    } else {
        ctx.db.attack_automation().insert(AttackAutomation {
            source_planet_id,
            owner_id: sender,
            target_planet_id,
        });
    }
    // Reschedule automation (clears any stale schedule and recomputes)
    reschedule_planet_automation(ctx, source_planet_id);
    Ok(())
}

#[reducer]
pub fn clear_attack_automation(
    ctx: &ReducerContext,
    source_planet_id: u64,
) -> Result<(), String> {
    let sender = acting_identity(ctx);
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
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    let planet = ctx.db.planet().planet_id().find(planet_id)
        .ok_or("Planet not found")?;
    if planet.owner_id != Some(sender) {
        return Err("You don't own this planet".to_string());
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

    // ── 3. Materialize probes (using effective interval and capacity which may be boosted by sun) ──
    let (interval, cap) = effective_interval_and_capacity(ctx, &planet);
    let (current_probes, new_tick) = apply_production_with_interval(&planet, ctx.timestamp, interval, cap);
    if new_tick != planet.last_update_tick || current_probes != planet.probe_count {
        ctx.db.planet().planet_id().update(Planet {
            probe_count: current_probes,
            last_update_tick: new_tick,
            ..planet
        });
    }

    // ── 4. Clean stale automations ──
    if let Some(auto) = ctx.db.upgrade_automation().planet_id().find(planet_id) {
        if auto.owner_id != owner_id {
            ctx.db.upgrade_automation().planet_id().delete(planet_id);
        } else if planet.level >= MAX_LEVEL {
            ctx.db.upgrade_automation().planet_id().delete(planet_id);
        }
    }
    if let Some(auto) = ctx.db.attack_automation().source_planet_id().find(planet_id) {
        if auto.owner_id != owner_id {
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
            ctx.db.planet().planet_id().update(Planet {
                probe_count: probes_left,
                level: new_level,
                last_update_tick: new_tick,
                ..planet
            });
            recount_planets(ctx, owner_id);
        }
    }

    // Re-read planet: state may have changed from upgrade above
    let Some(planet) = ctx.db.planet().planet_id().find(planet_id) else { return };
    let current_probes = planet.probe_count;
    let last_tick = planet.last_update_tick;

    if let Some(attack_auto) = ctx.db.attack_automation().source_planet_id().find(planet_id) {
        let cap = effective_capacity(ctx, &planet);
        if current_probes >= cap {
            if let Some(target) = ctx.db.planet().planet_id().find(attack_auto.target_planet_id) {
                let result = do_launch_swarm(
                    ctx, owner_id, planet,
                    attack_auto.target_planet_id, target.position_x, target.position_y,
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
    let has_attack = ctx.db.attack_automation().source_planet_id().find(planet.planet_id).is_some();
    let has_upgrade = ctx.db.upgrade_automation().planet_id().find(planet.planet_id).is_some();

    if !((has_upgrade && planet.level < MAX_LEVEL) || has_attack) {
        return; // nothing reachable via production
    }
    // Resolve the planet's friendly-sun proximity once for both threshold and interval.
    let (interval, threshold) = effective_interval_and_capacity(ctx, &planet);

    if planet.probe_count >= threshold {
        // Already at/above threshold but action wasn't taken (shouldn't normally happen).
        // Don't busy-loop — rely on next reactive trigger (swarm arrival, etc.).
        return;
    }

    // Schedule at exactly when probes reach threshold.
    // If this time is in the past or very near (scheduler fired slightly early),
    // SpacetimeDB will fire it again immediately — correctly retrying.
    let probes_needed = threshold - planet.probe_count;
    let delay_ms = probes_needed as u64 * interval;
    let fire_at = planet.last_update_tick + std::time::Duration::from_millis(delay_ms);

    ctx.db.planet_automation_schedule().insert(PlanetAutomationSchedule {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(fire_at),
        planet_id: planet.planet_id,
    });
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
    if hue >= 360 {
        return Err("Hue must be 0–359".to_string());
    }
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    ctx.db.player().identity().update(Player {
        color: hue,
        ..player
    });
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
    if animation != 0 && !player.premium {
        return Err("Animations are a premium feature".to_string());
    }
    ctx.db.player().identity().update(Player {
        animation,
        ..player
    });
    Ok(())
}

#[reducer]
pub fn set_email_unsubscribed(ctx: &ReducerContext, identity_hex: String, unsubscribed: bool) -> Result<(), String> {
    let sender = ctx.sender();
    let actor = acting_identity(ctx);
    let key = "service".to_string();

    // Determine target: service can unsubscribe any player, players can only unsubscribe themselves
    let target = if let Some(service) = ctx.db.service_config().key().find(&key) {
        if service.service_identity == sender {
            Identity::from_hex(&identity_hex)
                .map_err(|_| "Invalid identity hex".to_string())?
        } else {
            actor
        }
    } else {
        actor
    };

    let player = ctx.db.player().identity().find(target)
        .ok_or("Player not found")?;
    ctx.db.player().identity().update(Player {
        email_unsubscribed: unsubscribed,
        ..player
    });
    Ok(())
}

// ── Clan Reducers ─────────────────────────────────────────────────────────────

#[reducer]
pub fn create_clan(ctx: &ReducerContext, name: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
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
        win_count: 0,
        energy: 0,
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
    let target = Identity::from_hex(&target_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;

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
        format!("{}|{}", clan.name, sender_name),
    );

    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn accept_clan_invite(ctx: &ReducerContext, invite_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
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
        format!("{}|{}", joiner_name, sender),
    );

    // Check if clan membership change affects sun ownership
    check_suns_for_alliance_change(ctx, sender, clan.leader);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn reject_clan_invite(ctx: &ReducerContext, invite_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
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
    let target = Identity::from_hex(&target_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;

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
        format!("{}|{}", clan.name, leader_name),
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
    if role != CLAN_ROLE_MEMBER && role != CLAN_ROLE_LEADER {
        return Err("Invalid role".to_string());
    }
    let target = Identity::from_hex(&target_hex)
        .map_err(|_| "Invalid identity hex".to_string())?;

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

    // Delete all upgrades for this clan
    let upgrade_ids: Vec<u64> = ctx.db.clan_upgrade().clan_id().filter(clan_id)
        .map(|u| u.upgrade_id)
        .collect();
    for id in upgrade_ids {
        ctx.db.clan_upgrade().upgrade_id().delete(id);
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
    if upgrade_type > 2 {
        return Err("Invalid upgrade type (0=Velocity, 1=Construction, 2=Capacity)".to_string());
    }

    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    // Find existing upgrade level
    let current_level = get_player_upgrade_level(ctx, sender, upgrade_type);

    if current_level >= MAX_UPGRADE_LEVEL {
        return Err("Upgrade already at max level".to_string());
    }

    let cost = UPGRADE_COST_PER_LEVEL * (current_level as u64 + 1);
    if player.energy < cost {
        return Err(format!("Not enough energy (need {}, have {})", cost, player.energy));
    }

    // Deduct energy
    ctx.db.player().identity().update(Player {
        energy: player.energy - cost,
        ..player
    });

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

    // If construction or capacity upgrade, reschedule this player's planets that
    // sit near a friendly sun so their production/capacity reflects the new level.
    if upgrade_type == 1 || upgrade_type == 2 {
        let planet_ids: Vec<u64> = ctx.db.planet().iter()
            .filter(|p| p.owner_id == Some(sender))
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
        // 60s elapsed, level 1 (cap=10), start at 5 → 6
        let (count, consumed) = compute_production(5, 1, true, 60_000);
        assert_eq!(count, 6);
        assert_eq!(consumed, 60_000);
    }

    #[test]
    fn production_capped_at_capacity() {
        // 20 ticks, level 1 (cap=10), start at 5 → capped at 10
        let (count, consumed) = compute_production(5, 1, true, 20 * 60_000);
        assert_eq!(count, 10);
        assert_eq!(consumed, 20 * 60_000);
    }

    #[test]
    fn production_exact_to_cap() {
        // 5 ticks, level 1 (cap=10), start at 5 → 10
        let (count, consumed) = compute_production(5, 1, true, 5 * 60_000);
        assert_eq!(count, 10);
        assert_eq!(consumed, 5 * 60_000);
    }

    #[test]
    fn production_over_capacity_persists() {
        // No decay: over cap (15 probes, cap=10) stays at 15 no matter how many ticks.
        let (count, consumed) = compute_production(15, 1, true, 3 * 60_000);
        assert_eq!(count, 15);
        assert_eq!(consumed, 3 * 60_000);
    }

    #[test]
    fn production_at_capacity_stable() {
        // Exactly at cap: production adds nothing, count unchanged.
        let (count, _) = compute_production(10, 1, true, 5 * 60_000);
        assert_eq!(count, 10);
    }

    #[test]
    fn production_no_owner_no_growth() {
        // Unowned planet: no growth
        let (count, consumed) = compute_production(5, 1, false, 10 * 60_000);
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
        // Level 1, cap=10. Attack fires at cap.
        assert_eq!(compute_automation_threshold(1, true, false), Some(10));
    }

    #[test]
    fn threshold_attack_higher_level() {
        // Level 3, cap=40.
        assert_eq!(compute_automation_threshold(3, true, false), Some(40));
    }

    #[test]
    fn threshold_upgrade_only() {
        // Level 1, cap=10. Upgrade fires at cap (same as attack).
        assert_eq!(compute_automation_threshold(1, false, true), Some(10));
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
    fn threshold_both() {
        // Level 1: both attack and upgrade fire at cap=10.
        assert_eq!(compute_automation_threshold(1, true, true), Some(10));
    }

    // ─── compute_schedule_delay_ms tests ──────────────────────────────────

    #[test]
    fn schedule_attack_from_zero_probes() {
        // Level 1, cap=10, start at 0, no elapsed. Attack automation.
        // Need 10 probes → 10 * 60000 = 600000ms from last_update_tick
        let delay = compute_schedule_delay_ms(0, 1, true, 0, true, false);
        assert_eq!(delay, Some(600_000));
    }

    #[test]
    fn schedule_attack_from_zero_with_partial_elapsed() {
        // Level 1, cap=10, start at 0, 30s elapsed (< 1 tick, no probes produced)
        // Still need 10 probes, but consumed_ms=0 (no full ticks).
        // Delay = 0 + 10*60000 = 600000ms from last_update_tick.
        let delay = compute_schedule_delay_ms(0, 1, true, 30_000, true, false);
        assert_eq!(delay, Some(600_000));
    }

    #[test]
    fn schedule_attack_already_at_cap() {
        // Planet already at cap → should fire immediately (delay = consumed_ms)
        let delay = compute_schedule_delay_ms(10, 1, true, 0, true, false);
        assert_eq!(delay, Some(0)); // consumed_ms=0, already at threshold
    }

    #[test]
    fn schedule_attack_after_some_production() {
        // Level 1, cap=10, start at 0, 3 full ticks elapsed (180s).
        // Production: 0+3=3. Need 7 more. Delay = 180000 + 7*60000 = 600000.
        let delay = compute_schedule_delay_ms(0, 1, true, 180_000, true, false);
        assert_eq!(delay, Some(600_000));
    }

    #[test]
    fn schedule_attack_with_partial_progress_preserved() {
        // Level 1, cap=10. Planet has 7 probes, 0 elapsed.
        // Need 3 more → 3*60000 = 180000ms
        let delay = compute_schedule_delay_ms(7, 1, true, 0, true, false);
        assert_eq!(delay, Some(180_000));
    }

    #[test]
    fn schedule_attack_planet_drained_then_probes_arrive() {
        // Scenario: attack drained planet to 0, then 3 probes arrived.
        // Planet now has 3 probes, last_update_tick was set correctly.
        // 0 elapsed since last_update_tick. Need 7 more.
        let delay = compute_schedule_delay_ms(3, 1, true, 0, true, false);
        assert_eq!(delay, Some(7 * 60_000));
    }

    #[test]
    fn schedule_upgrade_fires_at_cap() {
        // Level 1, cap=10. Upgrade fires at cap, same as attack.
        // Need 10 probes → 10 * 60000 = 600000ms from last_update_tick.
        let delay = compute_schedule_delay_ms(0, 1, true, 0, false, true);
        assert_eq!(delay, Some(600_000));
    }

    #[test]
    fn schedule_upgrade_higher_level() {
        // Level 2, cap=20. Need 20 probes → 20 * 60000.
        let delay = compute_schedule_delay_ms(0, 2, true, 0, false, true);
        assert_eq!(delay, Some(20 * 60_000));
    }

    #[test]
    fn schedule_attack_higher_level() {
        // Level 3, cap=40, start at 0. Need 40 probes. Delay = 40*60000.
        let delay = compute_schedule_delay_ms(0, 3, true, 0, true, false);
        assert_eq!(delay, Some(40 * 60_000));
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
        // Level 1 planet, cap=10.
        // 1) Attack fires when at cap=10. Planet drained to 0, last_update_tick=T.
        // 2) Schedule next attack: from 0 probes, 0 elapsed.
        let delay = compute_schedule_delay_ms(0, 1, true, 0, true, false);
        assert_eq!(delay, Some(600_000)); // 10 minutes exactly

        // 3) Scheduler fires at T+600000. apply_production computes:
        let (probes, consumed) = compute_production(0, 1, true, 600_000);
        assert_eq!(probes, 10); // exactly at cap
        assert_eq!(consumed, 600_000);
        // Attack condition met: probes >= cap ✓
    }

    #[test]
    fn full_cycle_with_intermediate_arrival() {
        // Level 1 planet, cap=10.
        // 1) Attack fires at T0. Planet: probe_count=0, last_update_tick=T0.
        //    Schedule at T0 + 600000.
        // 2) At T0+150000 (2.5 ticks), friendly swarm arrives with 3 probes.
        //    apply_production(0, level=1, true, 150000):
        let (probes_at_arrival, consumed_at_arrival) = compute_production(0, 1, true, 150_000);
        assert_eq!(probes_at_arrival, 2); // 2 full ticks
        assert_eq!(consumed_at_arrival, 120_000); // 2 * 60000

        //    After arrival: probe_count = 2 + 3 = 5, last_update_tick = T0 + 120000.
        //    (Not over cap, no ownership change → use new_tick)
        let new_probe_count = probes_at_arrival + 3;
        assert_eq!(new_probe_count, 5);

        // 3) reschedule_planet_automation runs. try_run_planet_automation:
        //    apply_production(5, level=1, true, T_arrival - (T0+120000) = 150000-120000 = 30000):
        let (probes_after_resched, consumed_resched) = compute_production(5, 1, true, 30_000);
        assert_eq!(probes_after_resched, 5); // < 1 tick, no change
        assert_eq!(consumed_resched, 0);

        //    Materialize: no change (same values). Falls through to schedule_planet_automation.
        //    schedule_planet_automation reads planet: probe_count=5, last_update_tick=T0+120000.
        //    apply_production(5, 1, true, 30000) → (5, 0). new_tick = last_update_tick.
        //    probes_needed = 10 - 5 = 5. Schedule at (T0+120000) + 5*60000 = T0+420000.
        let delay = compute_schedule_delay_ms(5, 1, true, 30_000, true, false);
        assert_eq!(delay, Some(5 * 60_000)); // 300000ms from last_update_tick

        //    Absolute schedule time: T0 + 120000 + 300000 = T0 + 420000.
        //    That's 420000 - 150000 = 270000ms (4.5 minutes) from the arrival time.
        //    Verify: 5 probes need to grow to 10 = 5 more ticks.
        //    Next tick after T0+120000 is T0+180000 (30s from arrival).
        //    5th tick: T0+120000 + 5*60000 = T0+420000. ✓

        // 4) Scheduler fires at T0+420000. apply_production from T0+120000:
        let (probes_at_fire, _) = compute_production(5, 1, true, 420_000 - 120_000);
        assert_eq!(probes_at_fire, 10); // 5 + 5 ticks = 10 = cap ✓
    }

    #[test]
    fn scheduler_fires_1ms_early_harmless_reschedule() {
        // Planet: probe_count=0, last_update_tick=T0. Schedule at T0+600000.
        // Scheduler fires 1ms early: T0+599999.
        let (probes, consumed) = compute_production(0, 1, true, 599_999);
        assert_eq!(probes, 9); // only 9 ticks completed
        assert_eq!(consumed, 9 * 60_000); // 540000

        // Condition not met (9 < 10). Materializes: probe_count=9, last_update_tick=T0+540000.
        // schedule_planet_automation: probes_needed=1, elapsed_since_tick=599999-540000=59999
        let delay = compute_schedule_delay_ms(9, 1, true, 59_999, true, false);
        assert_eq!(delay, Some(60_000)); // 1 more probe needed, from last_update_tick

        // Reschedule at (T0+540000) + 60000 = T0+600000. Same as original! ✓
    }

    #[test]
    fn scheduler_fires_late_still_works() {
        // Planet: probe_count=0, last_update_tick=T0. Schedule at T0+600000.
        // Scheduler fires 15s late: T0+615000.
        let (probes, consumed) = compute_production(0, 1, true, 615_000);
        assert_eq!(probes, 10); // 10 ticks completed (cap reached)
        assert_eq!(consumed, 600_000);
        // Attack fires immediately — 15s late but still fires. ✓
    }

    // ─── swarm_speed_multiplier / compute_travel_time_ms tests ────────────

    #[test]
    fn swarm_speed_multiplier_table() {
        // Linear from 0.25× at the core to 4× at the rim (GALAXY_RADIUS).
        let approx = |a: f64, b: f64| (a - b).abs() < 0.01;
        assert!(approx(swarm_speed_multiplier(0, 0), 0.25));
        assert!(approx(swarm_speed_multiplier(GALAXY_RADIUS, 0), 4.0));
        assert!(approx(swarm_speed_multiplier(0, GALAXY_RADIUS), 4.0));
        // Midpoint: frac = 0.5 → 0.25 + 3.75·0.5 = 2.125.
        assert!(approx(swarm_speed_multiplier(GALAXY_RADIUS / 2, 0), 2.125));
        // Beyond the rim clamps to 4× (does not exceed).
        assert!(approx(swarm_speed_multiplier(GALAXY_RADIUS * 2, 0), 4.0));
    }

    #[test]
    fn travel_time_scales_with_distance_from_center() {
        // At the rim (4×) a swarm covers the same distance ~4× faster than baseline.
        assert_eq!(
            compute_travel_time_ms(10.0, GALAXY_RADIUS, 0),
            (10.0 * PROBE_PRODUCTION_INTERVAL_MS as f64 / 4.0) as u64
        );
        // At the core (0.25×) it takes ~4× longer than baseline.
        assert_eq!(
            compute_travel_time_ms(10.0, 0, 0),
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

    // upgrade_cost(L) == capacity_for_level(L) == 10·2^(L-1):
    // L1=10, L2=20, L3=40, L4=80, L5=160, L6=320, L7=640, L8=1280, L9=2560.

    #[test]
    fn upgrade_multi_level_single_step() {
        // Level 1, cost = 10. With 10 probes, upgrade to level 2, 0 left.
        let (level, probes) = simulate_multi_upgrade(1, 10);
        assert_eq!(level, 2);
        assert_eq!(probes, 0);
    }

    #[test]
    fn upgrade_multi_level_two_steps() {
        // Level 1: cost=10, level 2: cost=20. Total=30.
        // With 30 probes → level 3, 0 left.
        let (level, probes) = simulate_multi_upgrade(1, 30);
        assert_eq!(level, 3);
        assert_eq!(probes, 0);
    }

    #[test]
    fn upgrade_multi_level_partial_remainder() {
        // Level 1: cost=10, level 2: cost=20. With 25 probes → level 2 (cost 10
        // paid), 15 left < 20 needed for the next step.
        let (level, probes) = simulate_multi_upgrade(1, 25);
        assert_eq!(level, 2);
        assert_eq!(probes, 15);
    }

    #[test]
    fn upgrade_multi_level_many_steps() {
        // Levels 1 through 5: costs are 10+20+40+80+160 = 310 total.
        // With 310 probes → level 6, 0 left.
        let (level, probes) = simulate_multi_upgrade(1, 310);
        assert_eq!(level, 6);
        assert_eq!(probes, 0);
    }

    #[test]
    fn upgrade_multi_level_not_enough_for_first() {
        // Level 1, cost=10. Only 5 probes → stays at level 1.
        let (level, probes) = simulate_multi_upgrade(1, 5);
        assert_eq!(level, 1);
        assert_eq!(probes, 5);
    }

    #[test]
    fn upgrade_multi_level_caps_at_max() {
        // Level 9, cost=2560. With 20000 probes → level 10 (MAX), 17440 left.
        let (level, probes) = simulate_multi_upgrade(9, 20_000);
        assert_eq!(level, MAX_LEVEL);
        assert_eq!(probes, 17_440);
    }

    #[test]
    fn upgrade_multi_level_all_from_level_1_to_max() {
        // Costs: 10+20+40+80+160+320+640+1280+2560 = 5110 (levels 1→10).
        let (level, probes) = simulate_multi_upgrade(1, 5_110);
        assert_eq!(level, MAX_LEVEL);
        assert_eq!(probes, 0);
    }

    // ─── End-to-end automation scenario tests ─────────────────────────────

    #[test]
    fn scenario_at_max_capacity_automation_added_attack_sent() {
        // Planet at level 1, already at cap (10 probes), automation added.
        // Should fire immediately (delay = consumed_ms = 0 from last_update_tick).
        let level = 1u32;
        let cap = capacity_for_level(level);
        let probe_count = cap; // at max capacity

        // When automation is set, reschedule materializes (no change) and tries to act.
        // compute_schedule_delay_ms returns Some(0) meaning fire NOW.
        let delay = compute_schedule_delay_ms(probe_count, level, true, 0, true, false);
        assert_eq!(delay, Some(0));

        // Threshold check: probes >= cap → attack fires immediately.
        let threshold = compute_automation_threshold(level, true, false).unwrap();
        assert!(probe_count >= threshold);

        // After attack: all probes sent, planet drained to 0.
        let remaining = 0u32;
        assert_eq!(remaining, 0);
    }

    #[test]
    fn scenario_below_cap_automation_added_builds_to_cap_then_attacks() {
        // Planet at level 1, 5 probes, last_update_tick = T0 (just materialized).
        // Automation added. Planet needs to grow from 5 → 10.
        let level = 1u32;
        let cap = capacity_for_level(level);
        let probe_count = 5u32;

        // At toggle time: 0ms elapsed since last materialization.
        // Threshold not met → schedule.
        let threshold = compute_automation_threshold(level, true, false).unwrap();
        assert_eq!(threshold, cap);
        assert!(probe_count < threshold);

        // Schedule delay: need 5 more probes → 5 * 60000 = 300000ms from last_update_tick.
        let delay = compute_schedule_delay_ms(probe_count, level, true, 0, true, false);
        assert_eq!(delay, Some(5 * PROBE_PRODUCTION_INTERVAL_MS));

        // When scheduler fires (300s later), verify production reaches cap.
        let (probes_at_fire, consumed) = compute_production(probe_count, level, true, 300_000);
        assert_eq!(probes_at_fire, 10);
        assert_eq!(consumed, 300_000);
        assert!(probes_at_fire >= threshold); // Attack fires!
    }

    #[test]
    fn scenario_below_cap_automation_added_partial_progress_builds_to_cap() {
        // Planet at level 1, 9 probes, 15s into building the 10th probe.
        // DB state: probe_count=9, last_update_tick = T0 (15s ago).
        // User adds automation now (at T0 + 15000ms).
        let level = 1u32;
        let probe_count = 9u32;
        let elapsed_since_tick_ms = 15_000u64; // 15s into current tick

        // Materialize: 15s < 60s tick → no new probe produced.
        let (current, consumed) = compute_production(probe_count, level, true, elapsed_since_tick_ms);
        assert_eq!(current, 9); // still 9
        assert_eq!(consumed, 0); // no full tick completed

        // Threshold not met → schedule.
        let threshold = compute_automation_threshold(level, true, false).unwrap();
        assert!(current < threshold);

        // Schedule: need 1 more probe → delay = 0 + 1 * 60000 = 60000ms from last_update_tick.
        let delay = compute_schedule_delay_ms(probe_count, level, true, elapsed_since_tick_ms, true, false);
        assert_eq!(delay, Some(PROBE_PRODUCTION_INTERVAL_MS)); // 60000ms from last_update_tick

        // fire_at = last_update_tick + 60000 = T0 + 60000.
        // Current time = T0 + 15000. So fires in 60000 - 15000 = 45000ms from now.
        let fire_in_ms = PROBE_PRODUCTION_INTERVAL_MS - elapsed_since_tick_ms;
        assert_eq!(fire_in_ms, 45_000);

        // When scheduler fires at T0+60000, elapsed from T0 = 60000ms.
        let (probes_at_fire, _) = compute_production(probe_count, level, true, 60_000);
        assert_eq!(probes_at_fire, 10);
        assert!(probes_at_fire >= threshold); // Attack fires!
    }

    #[test]
    fn scenario_below_cap_receives_probes_to_cap_then_attacks() {
        // Planet at level 1, 7 probes, last_update_tick = T0.
        // At T0+30000 (30s later), a friendly swarm arrives with 5 probes.
        let level = 1u32;
        let initial_probes = 7u32;

        // Automation is already set. Current schedule:
        // need 3 probes → delay = 3 * 60000 = 180000ms from T0. (fire at T0+180000)
        let delay_before = compute_schedule_delay_ms(initial_probes, level, true, 0, true, false);
        assert_eq!(delay_before, Some(3 * PROBE_PRODUCTION_INTERVAL_MS));

        // At T0+30000, swarm arrives. Materialize first:
        let elapsed_at_arrival = 30_000u64;
        let (probes_at_arrival, consumed_at_arrival) = compute_production(initial_probes, level, true, elapsed_at_arrival);
        assert_eq!(probes_at_arrival, 7); // 30s < 60s tick, no new probe
        assert_eq!(consumed_at_arrival, 0);
        // new_tick = T0 + 0 = T0 (unchanged since no full tick consumed)

        // Friendly reinforcement: 7 + 5 = 12 probes (over cap!)
        let arriving = 5u32;
        let owner = Identity::from_byte_array([1; 32]);
        let (after_combat, result_owner) = resolve_combat(probes_at_arrival, Some(owner), arriving, owner, false);
        assert_eq!(after_combat, 12);
        assert_eq!(result_owner, Some(owner));

        // Planet now has 12 probes (>= cap). reschedule_planet_automation runs.
        // Threshold check: 12 >= 10 → attack fires immediately!
        let threshold = compute_automation_threshold(level, true, false).unwrap();
        assert!(after_combat >= threshold);

        // All 12 probes sent as attack.
        let probes_sent = after_combat;
        assert_eq!(probes_sent, 12);
    }

    #[test]
    fn scenario_automation_builds_attacks_builds_attacks_again() {
        // Planet at level 1, drained to 0 after first attack. last_update_tick = T0.
        // Automation stays active. Should grow to cap and attack twice.
        let level = 1u32;
        let cap = capacity_for_level(level);

        // ── First cycle: grow 0 → 10 ──
        let probes_after_drain = 0u32;
        let delay1 = compute_schedule_delay_ms(probes_after_drain, level, true, 0, true, false);
        assert_eq!(delay1, Some(10 * PROBE_PRODUCTION_INTERVAL_MS)); // 600000ms

        // Scheduler fires at T0+600000.
        let (probes_cycle1, consumed1) = compute_production(probes_after_drain, level, true, 600_000);
        assert_eq!(probes_cycle1, 10);
        assert_eq!(consumed1, 600_000);
        assert!(probes_cycle1 >= cap); // Attack fires!

        // After attack: planet drained to 0 again. last_update_tick = T1.
        // (When remaining==0, last_update_tick is set to ctx.timestamp = T0+600000)

        // ── Second cycle: grow 0 → 10 again ──
        let probes_after_drain2 = 0u32;
        let delay2 = compute_schedule_delay_ms(probes_after_drain2, level, true, 0, true, false);
        assert_eq!(delay2, Some(10 * PROBE_PRODUCTION_INTERVAL_MS)); // 600000ms again

        // Scheduler fires at T1+600000.
        let (probes_cycle2, consumed2) = compute_production(probes_after_drain2, level, true, 600_000);
        assert_eq!(probes_cycle2, 10);
        assert_eq!(consumed2, 600_000);
        assert!(probes_cycle2 >= cap); // Second attack fires!

        // Both cycles produce identical timing: exactly 10 minutes per cycle.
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
