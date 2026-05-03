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
const PLAYER_SPAWN_SPACING: i32 = 8; // grid units
const SPAWN_SCAN_RADIUS: i32 = 8;    // scan area around home position
const NOISE_FREQUENCY: f64 = 0.2;    // controls cluster size,  lower = larger clusters, higher = smaller tighter clusters
const NOISE_THRESHOLD: f64 = 0.2;    // higher = sparser, minimum noise value to allow a spawn; raise for sparser, lower for denser
const VERIFICATION_CODE_LENGTH: usize = 6;
const VERIFICATION_EXPIRY_MS: u64 = 600_000; // 10 minutes

#[table(accessor = player, public)]
pub struct Player {
    #[primary_key]
    pub identity: Identity,
    pub username: String,
    #[index(btree)]
    pub username_lower: String,
    pub color: String,
    #[index(btree)]
    pub home_x: i32,
    pub home_y: i32,
    pub eliminated: bool,
    pub verified: bool,
    pub premium: bool,
    pub planet_count: u32,
}

#[table(accessor = player_email, private)]
pub struct PlayerEmail {
    #[primary_key]
    pub identity: Identity,
    pub email: String,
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





#[table(accessor = pending_verification, private)]
pub struct PendingVerification {
    #[primary_key]
    pub identity: Identity,
    pub email: String,
    pub code: String,
    pub attempts: u32,
    pub expires_at: Timestamp,
}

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

fn distance_grid_units(ax: i32, ay: i32, bx: i32, by: i32) -> f64 {
    let dx = (bx - ax) as f64;
    let dy = (by - ay) as f64;
    (dx * dx + dy * dy).sqrt()
}

fn capacity_for_level(level: u32) -> u32 {
    level * CAPACITY_PER_LEVEL
}

fn upgrade_cost(current_level: u32) -> u32 {
    (current_level + 1) * CAPACITY_PER_LEVEL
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

/// Sample noise at grid position, returns value in roughly [-0.7, 0.7]
fn noise_at(x: i32, y: i32) -> f64 {
    perlin2d(x as f64 * NOISE_FREQUENCY, y as f64 * NOISE_FREQUENCY)
}

/// Returns (materialized_count, new_last_update_tick).
/// The timestamp advances by exactly the consumed ticks, preserving partial progress.
fn apply_production(planet: &Planet, now: Timestamp) -> (u32, Timestamp) {
    let now_ms = now
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis();
    let tick_ms = planet.last_update_tick
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis();
    let elapsed_ms = now_ms.saturating_sub(tick_ms);
    let ticks = (elapsed_ms / PROBE_PRODUCTION_INTERVAL_MS as u128) as u32;
    if ticks == 0 {
        return (planet.probe_count, planet.last_update_tick);
    }
    let consumed_ms = ticks as u64 * PROBE_PRODUCTION_INTERVAL_MS;
    let new_tick = planet.last_update_tick + std::time::Duration::from_millis(consumed_ms);
    let cap = capacity_for_level(planet.level);
    let mut count = planet.probe_count;
    if count > cap {
        let decay = ticks.min(count - cap);
        count -= decay;
    } else if planet.owner_id.is_some() {
        count = (count + ticks).min(cap);
    }
    (count, new_tick)
}

fn random_f64(ctx: &ReducerContext, min: f64, max: f64) -> f64 {
    ctx.rng().gen_range(min..max)
}

fn random_u32(ctx: &ReducerContext, min: u32, max: u32) -> u32 {
    ctx.rng().gen_range(min..=max)
}

fn generate_color(ctx: &ReducerContext) -> String {
    let hue = ctx.rng().gen_range(0u32..360);
    format!("hsl({}, 80%, 60%)", hue)
}

/// Spawn planets in a region using Perlin noise for density.
/// The home position always gets a planet owned by `owner`.
fn spawn_region(ctx: &ReducerContext, center: &Vec2, owner: Option<Identity>) {
    // Pre-load occupied positions in the bounding box using the btree index on position_x
    let x_min = center.x - SPAWN_SCAN_RADIUS;
    let x_max = center.x + SPAWN_SCAN_RADIUS;
    let y_min = center.y - SPAWN_SCAN_RADIUS;
    let y_max = center.y + SPAWN_SCAN_RADIUS;
    let mut occupied: HashSet<(i32, i32)> = ctx.db.planet().position_x()
        .filter(x_min..=x_max)
        .filter(|p| p.position_y >= y_min && p.position_y <= y_max)
        .map(|p| (p.position_x, p.position_y))
        .collect();

    // Always place the home/center planet
    if !occupied.contains(&(center.x, center.y)) {
        let (probe_count, level, planet_owner) = if owner.is_some() {
            (10u32, 1u32, owner) // start at capacity for level 1
        } else {
            (random_u32(ctx, 1, 5), 1u32, None)
        };
        ctx.db.planet().insert(Planet {
            planet_id: 0,
            owner_id: planet_owner,
            position_x: center.x,
            position_y: center.y,
            probe_count,
            level,
            last_update_tick: ctx.timestamp,
        });
        occupied.insert((center.x, center.y));
    }

    // Scan grid cells around center, use noise to decide spawns
    for dx in -SPAWN_SCAN_RADIUS..=SPAWN_SCAN_RADIUS {
        for dy in -SPAWN_SCAN_RADIUS..=SPAWN_SCAN_RADIUS {
            if dx == 0 && dy == 0 { continue; } // already placed center
            let x = center.x + dx;
            let y = center.y + dy;
            if occupied.contains(&(x, y)) { continue; }

            let noise = noise_at(x, y);
            if noise < NOISE_THRESHOLD { continue; }

            // Higher noise = higher spawn chance
            let probability = ((noise - NOISE_THRESHOLD) / (0.7 - NOISE_THRESHOLD)).min(1.0);
            let roll: f64 = random_f64(ctx, 0.0, 1.0);
            if roll < probability {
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
            }
        }
    }
}

fn find_spawn_position(ctx: &ReducerContext) -> Vec2 {
    let min_dist = PLAYER_SPAWN_SPACING as f64;
    let players: Vec<Vec2> = ctx.db.player().iter().map(|p| Vec2 { x: p.home_x, y: p.home_y }).collect();

    if players.is_empty() {
        return Vec2 { x: 0, y: 0 };
    }

    // Bucket players into grid cells for O(1) proximity checks
    let cell_size = PLAYER_SPAWN_SPACING;
    let mut grid: HashMap<(i32, i32), Vec<&Vec2>> = HashMap::new();
    for p in &players {
        let key = (p.x.div_euclid(cell_size), p.y.div_euclid(cell_size));
        grid.entry(key).or_default().push(p);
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
                        if (ddx * ddx + ddy * ddy).sqrt() < min_dist {
                            return true;
                        }
                    }
                }
            }
        }
        false
    };

    // Search radius grows with player count to ensure space
    let base_radius = min_dist;
    let max_radius = min_dist * (2.0 + players.len() as f64 * 0.5);

    for _ in 0..200 {
        let angle: f64 = random_f64(ctx, 0.0, std::f64::consts::TAU);
        let dist = random_f64(ctx, base_radius, max_radius);

        // Pick a random existing player as anchor
        let idx = ctx.rng().gen_range(0..players.len());
        let ax = players[idx].x as f64;
        let ay = players[idx].y as f64;

        let cx = (ax + angle.cos() * dist).round() as i32;
        let cy = (ay + angle.sin() * dist).round() as i32;

        // Prefer positions with positive noise (inside a cluster)
        if noise_at(cx, cy) < 0.0 { continue; }

        if !is_too_close(cx, cy) {
            return Vec2 { x: cx, y: cy };
        }
    }
    // Fallback: pick something far from all players
    let angle: f64 = random_f64(ctx, 0.0, std::f64::consts::TAU);
    let dist = max_radius * 1.5;
    let sx: f64 = players.iter().map(|p| p.x as f64).sum();
    let sy: f64 = players.iter().map(|p| p.y as f64).sum();
    let ax = sx / players.len() as f64;
    let ay = sy / players.len() as f64;
    Vec2 {
        x: (ax + angle.cos() * dist).round() as i32,
        y: (ay + angle.sin() * dist).round() as i32,
    }
}

#[reducer(init)]
pub fn init(_ctx: &ReducerContext) {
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

#[reducer(client_connected)]
pub fn client_connected(ctx: &ReducerContext) {
    let sender = ctx.sender();
    let needs_spawn = match ctx.db.player().identity().find(sender) {
        None => true,
        Some(p) if p.eliminated => {
            // Clean up old planets and swarms for eliminated player
            let old_planets: Vec<u64> = ctx.db.planet().iter()
                .filter(|p| p.owner_id == Some(sender))
                .map(|p| p.planet_id)
                .collect();
            for pid in old_planets {
                if let Some(planet) = ctx.db.planet().planet_id().find(pid) {
                    ctx.db.planet().planet_id().update(Planet {
                        owner_id: None,
                        probe_count: 0,
                        ..planet
                    });
                }
            }
            let old_swarms: Vec<u64> = ctx.db.swarm().owner_id().filter(sender)
                .map(|s| s.swarm_id)
                .collect();
            for sid in old_swarms {
                ctx.db.swarm().swarm_id().delete(sid);
            }
            // Clean up automations
            let old_attacks: Vec<u64> = ctx.db.attack_automation().owner_id().filter(sender)
                .map(|a| a.source_planet_id)
                .collect();
            for id in old_attacks {
                ctx.db.attack_automation().source_planet_id().delete(id);
            }
            let old_upgrades: Vec<u64> = ctx.db.upgrade_automation().owner_id().filter(sender)
                .map(|a| a.planet_id)
                .collect();
            for id in old_upgrades {
                ctx.db.upgrade_automation().planet_id().delete(id);
            }
            ctx.db.player().identity().delete(sender);
            true
        }
        Some(_) => false,
    };
    if needs_spawn {
        let home_pos = find_spawn_position(ctx);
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
            verified: false,
            premium: false,
            planet_count: 0,
        });
        spawn_region(ctx, &home_pos, Some(sender));
        // Recount from DB to ensure accuracy (home planet may not have been created
        // if the position was already occupied by another region's planet)
        let actual_count = ctx.db.planet().iter()
            .filter(|p| p.owner_id == Some(sender))
            .count() as u32;
        if let Some(p) = ctx.db.player().identity().find(sender) {
            ctx.db.player().identity().update(Player {
                planet_count: actual_count,
                ..p
            });
        }
    }
}

#[reducer(client_disconnected)]
pub fn client_disconnected(_ctx: &ReducerContext) {}

#[reducer]
pub fn launch_swarm(
    ctx: &ReducerContext,
    source_planet_id: u64,
    target_planet_id: u64,
    probe_count: u32,
) -> Result<(), String> {
    let sender = ctx.sender();
    if source_planet_id == target_planet_id {
        return Err("Cannot target the same planet".to_string());
    }
    let source = ctx.db.planet().planet_id().find(source_planet_id)
        .ok_or("Source planet not found")?;
    if source.owner_id != Some(sender) {
        return Err("You don't own the source planet".to_string());
    }
    let (current_probes, new_tick) = apply_production(&source, ctx.timestamp);
    if probe_count == 0 || probe_count > current_probes {
        return Err("Not enough probes".to_string());
    }
    let target = ctx.db.planet().planet_id().find(target_planet_id)
        .ok_or("Target planet not found")?;
    let dist_gu = distance_grid_units(source.position_x, source.position_y, target.position_x, target.position_y);
    let travel_time_ms = (dist_gu * PROBE_PRODUCTION_INTERVAL_MS as f64) as u64;
    if probe_count as f64 <= dist_gu.floor() {
        return Err("Swarm would be destroyed by attrition before arrival".to_string());
    }
    let arrival_time = ctx.timestamp + std::time::Duration::from_millis(travel_time_ms);
    ctx.db.planet().planet_id().update(Planet {
        probe_count: current_probes - probe_count,
        last_update_tick: new_tick,
        ..source
    });
    let swarm = ctx.db.swarm().insert(Swarm {
        swarm_id: 0,
        owner_id: sender,
        source_x: source.position_x,
        source_y: source.position_y,
        target_x: target.position_x,
        target_y: target.position_y,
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
    // Probes left this planet — reschedule automation to the correct later time
    reschedule_planet_automation(ctx, source_planet_id);
    Ok(())
}

#[reducer]
pub fn process_swarm_arrival(ctx: &ReducerContext, job: SwarmArrivalSchedule) {
    let Some(swarm) = ctx.db.swarm().swarm_id().find(job.swarm_id) else {
        return;
    };
    let Some(target) = ctx.db.planet().planet_id().find(swarm.target_planet_id) else {
        ctx.db.swarm().swarm_id().delete(swarm.swarm_id);
        return;
    };
    let dist_gu = distance_grid_units(
        swarm.source_x, swarm.source_y,
        target.position_x, target.position_y,
    );
    let attrition = dist_gu.floor() as u32;
    let arriving_probes = swarm.probe_count.saturating_sub(attrition);
    if arriving_probes == 0 {
        ctx.db.swarm().swarm_id().delete(swarm.swarm_id);
        return;
    }
    let (current_probes, new_tick) = apply_production(&target, ctx.timestamp);
    let (new_count, new_owner) = if target.owner_id == Some(swarm.owner_id) {
        (current_probes + arriving_probes, target.owner_id)
    } else if arriving_probes > current_probes {
        (arriving_probes - current_probes, Some(swarm.owner_id))
    } else {
        (current_probes - arriving_probes, target.owner_id)
    };
    // Reset production timer when ownership changes or planet goes over capacity
    let ownership_changed = new_owner != target.owner_id;
    let over_capacity = new_count > capacity_for_level(target.level);
    let final_tick = if ownership_changed || over_capacity {
        ctx.timestamp
    } else {
        new_tick
    };
    let prev_owner = target.owner_id;
    ctx.db.planet().planet_id().update(Planet {
        probe_count: new_count,
        owner_id: new_owner,
        last_update_tick: final_tick,
        ..target
    });
    ctx.db.swarm().swarm_id().delete(swarm.swarm_id);

    // Update planet_count for ownership changes (recount from DB for consistency)
    if ownership_changed {
        if let Some(prev) = prev_owner {
            if let Some(prev_player) = ctx.db.player().identity().find(prev) {
                let actual_count = ctx.db.planet().iter()
                    .filter(|p| p.owner_id == Some(prev))
                    .count() as u32;
                ctx.db.player().identity().update(Player {
                    planet_count: actual_count,
                    ..prev_player
                });
            }
            check_elimination(ctx, prev);
        }
        if let Some(new_id) = new_owner {
            if let Some(new_player) = ctx.db.player().identity().find(new_id) {
                let actual_count = ctx.db.planet().iter()
                    .filter(|p| p.owner_id == Some(new_id))
                    .count() as u32;
                ctx.db.player().identity().update(Player {
                    planet_count: actual_count,
                    ..new_player
                });
            }
        }
    }

    // Probes arrived — re-evaluate automation for this planet.
    // Even if ownership didn't change, probe counts changed (defender lost probes
    // or got reinforced), so the schedule needs recomputing.
    if new_owner.is_some() {
        reschedule_planet_automation(ctx, swarm.target_planet_id);
    }
}

fn check_elimination(ctx: &ReducerContext, player_identity: Identity) {
    let Some(player) = ctx.db.player().identity().find(player_identity) else {
        return;
    };
    if player.planet_count > 0 {
        return;
    }
    // No planets — check if player has swarms in transit
    let has_swarms = ctx.db.swarm().owner_id().filter(player_identity).next().is_some();
    if !has_swarms {
        ctx.db.player().identity().update(Player {
            eliminated: true,
            ..player
        });
    }
}

#[reducer]
pub fn upgrade_planet(ctx: &ReducerContext, planet_id: u64) -> Result<(), String> {
    let sender = ctx.sender();
    let planet = ctx.db.planet().planet_id().find(planet_id)
        .ok_or("Planet not found")?;
    if planet.owner_id != Some(sender) {
        return Err("You don't own this planet".to_string());
    }
    if planet.level >= MAX_LEVEL {
        return Err("Planet is already at max level".to_string());
    }
    let (current_probes, new_tick) = apply_production(&planet, ctx.timestamp);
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
    // Level and probe count changed — reschedule automation
    reschedule_planet_automation(ctx, planet_id);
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

#[reducer]
pub fn set_attack_automation(
    ctx: &ReducerContext,
    source_planet_id: u64,
    target_planet_id: u64,
) -> Result<(), String> {
    let sender = ctx.sender();
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    if !player.premium {
        return Err("Premium subscription required for automation".to_string());
    }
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
    let sender = ctx.sender();
    let auto = ctx.db.attack_automation().source_planet_id().find(source_planet_id)
        .ok_or("No attack automation for this planet")?;
    if auto.owner_id != sender {
        return Err("Not your automation".to_string());
    }
    ctx.db.attack_automation().source_planet_id().delete(source_planet_id);
    Ok(())
}

#[reducer]
pub fn set_upgrade_automation(
    ctx: &ReducerContext,
    planet_id: u64,
) -> Result<(), String> {
    let sender = ctx.sender();
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    if !player.premium {
        return Err("Premium subscription required for automation".to_string());
    }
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
    let sender = ctx.sender();
    let auto = ctx.db.upgrade_automation().planet_id().find(planet_id)
        .ok_or("No upgrade automation for this planet")?;
    if auto.owner_id != sender {
        return Err("Not your automation".to_string());
    }
    ctx.db.upgrade_automation().planet_id().delete(planet_id);
    Ok(())
}

#[reducer]
pub fn process_planet_automation(ctx: &ReducerContext, _job: PlanetAutomationSchedule) {
    // Use reschedule which does a thorough cleanup of all schedules + re-evaluate
    reschedule_planet_automation(ctx, _job.planet_id);
}

/// Attempt to run automation for a single planet. Called on schedule and on swarm arrival.
fn try_run_planet_automation(ctx: &ReducerContext, planet_id: u64) {
    let Some(planet) = ctx.db.planet().planet_id().find(planet_id) else {
        return;
    };
    let Some(owner_id) = planet.owner_id else {
        return;
    };
    let Some(player) = ctx.db.player().identity().find(owner_id) else {
        return;
    };
    if !player.premium {
        return;
    }

    let now = ctx.timestamp;
    let (current_probes, new_tick) = apply_production(&planet, now);

    // Always materialize the lazy production state to DB so that
    // schedule_planet_automation reads fresh values from the database.
    if new_tick != planet.last_update_tick || current_probes != planet.probe_count {
        ctx.db.planet().planet_id().update(Planet {
            probe_count: current_probes,
            last_update_tick: new_tick,
            ..planet
        });
    }

    // --- Upgrade automation (priority: upgrade before attacking) ---
    if let Some(upgrade_auto) = ctx.db.upgrade_automation().planet_id().find(planet_id) {
        if upgrade_auto.owner_id != owner_id {
            // Planet changed hands — stale automation from previous owner
            ctx.db.upgrade_automation().planet_id().delete(planet_id);
        } else if planet.level < MAX_LEVEL {
            let cost = upgrade_cost(planet.level);
            if current_probes >= cost {
                ctx.db.planet().planet_id().update(Planet {
                    probe_count: current_probes - cost,
                    level: planet.level + 1,
                    last_update_tick: now,
                    ..planet
                });
                // After upgrade, schedule again for the next upgrade or attack
                schedule_planet_automation(ctx, planet_id);
                return;
            }
        } else {
            // Max level reached, remove automation
            ctx.db.upgrade_automation().planet_id().delete(planet_id);
        }
    }

    // --- Attack automation ---
    if let Some(attack_auto) = ctx.db.attack_automation().source_planet_id().find(planet_id) {
        if attack_auto.owner_id != owner_id {
            ctx.db.attack_automation().source_planet_id().delete(planet_id);
        } else {
            let cap = capacity_for_level(planet.level);
            if current_probes >= cap {
                let target = match ctx.db.planet().planet_id().find(attack_auto.target_planet_id) {
                    Some(t) => t,
                    None => {
                        ctx.db.attack_automation().source_planet_id().delete(planet_id);
                        schedule_planet_automation(ctx, planet_id);
                        return;
                    }
                };
                let dist_gu = distance_grid_units(
                    planet.position_x, planet.position_y,
                    target.position_x, target.position_y,
                );
                if (current_probes as f64) > dist_gu.floor() {
                    let travel_time_ms = (dist_gu * PROBE_PRODUCTION_INTERVAL_MS as f64) as u64;
                    let arrival_time = now + std::time::Duration::from_millis(travel_time_ms);
                    ctx.db.planet().planet_id().update(Planet {
                        probe_count: 0,
                        last_update_tick: now,
                        ..planet
                    });
                    let swarm = ctx.db.swarm().insert(Swarm {
                        swarm_id: 0,
                        owner_id,
                        source_x: planet.position_x,
                        source_y: planet.position_y,
                        target_x: target.position_x,
                        target_y: target.position_y,
                        target_planet_id: attack_auto.target_planet_id,
                        probe_count: current_probes,
                        launch_time: now,
                        arrival_time,
                    });
                    ctx.db.swarm_arrival_schedule().insert(SwarmArrivalSchedule {
                        scheduled_id: 0,
                        scheduled_at: ScheduleAt::Time(arrival_time),
                        swarm_id: swarm.swarm_id,
                    });
                    // After draining, schedule for when planet refills
                    schedule_planet_automation(ctx, planet_id);
                    return;
                }
            }
        }
    }

    // Conditions not met yet — schedule for when they will be
    schedule_planet_automation(ctx, planet_id);
}

/// Delete any existing automation schedule for a planet and re-evaluate immediately.
/// Use this when probe counts change externally (swarm arrival, manual launch, upgrade)
/// or when automation is toggled. Fires immediately if conditions are already met.
fn reschedule_planet_automation(ctx: &ReducerContext, planet_id: u64) {
    // Delete all existing schedules for this planet
    let existing: Vec<u64> = ctx.db.planet_automation_schedule().planet_id()
        .filter(planet_id)
        .map(|s| s.scheduled_id)
        .collect();
    for id in existing {
        ctx.db.planet_automation_schedule().scheduled_id().delete(id);
    }
    // Run immediately — fires if conditions met, otherwise schedules for the correct future time
    try_run_planet_automation(ctx, planet_id);
}

/// Calculate when automation should next fire for a planet and schedule it.
/// Callers must ensure no existing schedule remains for this planet (via reschedule_planet_automation).
fn schedule_planet_automation(ctx: &ReducerContext, planet_id: u64) {
    let Some(planet) = ctx.db.planet().planet_id().find(planet_id) else {
        return;
    };
    let Some(owner_id) = planet.owner_id else {
        return;
    };
    // Check if this planet has any automation at all
    let has_attack = ctx.db.attack_automation().source_planet_id().find(planet_id).is_some();
    let has_upgrade = ctx.db.upgrade_automation().planet_id().find(planet_id).is_some();
    if !has_attack && !has_upgrade {
        return;
    }
    // Check premium
    let Some(player) = ctx.db.player().identity().find(owner_id) else {
        return;
    };
    if !player.premium {
        return;
    }

    let now = ctx.timestamp;
    // Planet state is fresh (materialized by try_run_planet_automation),
    // so apply_production will return the stored values directly.
    let (current_probes, new_tick) = apply_production(&planet, now);

    // Determine the probe threshold to trigger.
    // Production caps at capacity, so any threshold above capacity is unreachable
    // via production alone (only via incoming swarms, which trigger reactively).
    let cap = capacity_for_level(planet.level);
    let threshold = {
        let mut t = u32::MAX;
        if has_upgrade && planet.level < MAX_LEVEL {
            let uc = upgrade_cost(planet.level);
            if uc <= cap {
                t = t.min(uc);
            }
            // If uc > cap, upgrade can only fire reactively via incoming swarms
        }
        if has_attack {
            t = t.min(cap);
        }
        if t == u32::MAX {
            return; // nothing achievable via production — rely on reactive triggers
        }
        t
    };

    if current_probes >= threshold {
        // Already at threshold — fire on next tick (short delay to avoid infinite loop)
        ctx.db.planet_automation_schedule().insert(PlanetAutomationSchedule {
            scheduled_id: 0,
            scheduled_at: ScheduleAt::Time(now + std::time::Duration::from_millis(100)),
            planet_id,
        });
    } else {
        // Calculate time until threshold is reached.
        // Production base is new_tick (= planet.last_update_tick after materialization).
        // Add 1s buffer to ensure the scheduler fires AFTER the threshold is crossed,
        // avoiding off-by-one from scheduler timing jitter.
        let probes_needed = threshold - current_probes;
        let ms_until_ready = probes_needed as u64 * PROBE_PRODUCTION_INTERVAL_MS + 1000;
        ctx.db.planet_automation_schedule().insert(PlanetAutomationSchedule {
            scheduled_id: 0,
            scheduled_at: ScheduleAt::Time(new_tick + std::time::Duration::from_millis(ms_until_ready)),
            planet_id,
        });
    }
}



#[reducer]
pub fn set_username(ctx: &ReducerContext, username: String) -> Result<(), String> {
    let sender = ctx.sender();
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
pub fn request_magic_link(ctx: &ReducerContext, email: String, code: String) -> Result<(), String> {
    let sender = ctx.sender();
    if email.is_empty() || !email.contains('@') {
        return Err("Invalid email".to_string());
    }
    if code.len() != VERIFICATION_CODE_LENGTH || !code.chars().all(|c| c.is_ascii_digit()) {
        return Err("Invalid verification code".to_string());
    }
    let expires_at = ctx.timestamp + std::time::Duration::from_millis(VERIFICATION_EXPIRY_MS);
    // Upsert: delete any existing pending verification for this identity
    if ctx.db.pending_verification().identity().find(sender).is_some() {
        ctx.db.pending_verification().identity().delete(sender);
    }
    ctx.db.pending_verification().insert(PendingVerification {
        identity: sender,
        email: email.clone(),
        code: code.clone(),
        attempts: 0,
        expires_at,
    });
    log::info!("Verification code stored for identity {}", sender);
    Ok(())
}

#[reducer]
pub fn verify_magic_link(ctx: &ReducerContext, code: String) -> Result<(), String> {
    let sender = ctx.sender();
    let pending = ctx.db.pending_verification().identity().find(sender)
        .ok_or("No pending verification")?;
    let now_ms = ctx.timestamp
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis();
    let expires_ms = pending.expires_at
        .to_duration_since_unix_epoch()
        .unwrap_or_default()
        .as_millis();
    if now_ms > expires_ms {
        ctx.db.pending_verification().identity().delete(sender);
        return Err("Code expired".to_string());
    }
    if pending.attempts >= 5 {
        ctx.db.pending_verification().identity().delete(sender);
        return Err("Too many attempts. Request a new code.".to_string());
    }
    if pending.code != code {
        ctx.db.pending_verification().identity().update(PendingVerification {
            attempts: pending.attempts + 1,
            ..pending
        });
        return Err("Invalid code".to_string());
    }
    let email = pending.email.clone();
    ctx.db.pending_verification().identity().delete(sender);

    // Check if another player already owns this email (account recovery)
    let existing_owner = ctx.db.player_email().iter().find(|pe| {
        pe.identity != sender && pe.email == email
    });

    if let Some(old_email_record) = existing_owner {
        let old_id = old_email_record.identity;
        let old_player = ctx.db.player().identity().find(old_id)
            .ok_or("Old player not found")?;

        // Transfer all planets from old identity to sender
        let planet_ids: Vec<u64> = ctx.db.planet().iter()
            .filter(|p| p.owner_id == Some(old_id))
            .map(|p| p.planet_id)
            .collect();
        for pid in planet_ids {
            if let Some(planet) = ctx.db.planet().planet_id().find(pid) {
                ctx.db.planet().planet_id().update(Planet {
                    owner_id: Some(sender),
                    ..planet
                });
            }
        }

        // Transfer all swarms from old identity to sender
        let swarm_ids: Vec<u64> = ctx.db.swarm().iter()
            .filter(|s| s.owner_id == old_id)
            .map(|s| s.swarm_id)
            .collect();
        for sid in swarm_ids {
            if let Some(swarm) = ctx.db.swarm().swarm_id().find(sid) {
                ctx.db.swarm().swarm_id().update(Swarm {
                    owner_id: sender,
                    ..swarm
                });
            }
        }

        // Transfer automations from old identity to sender
        let old_attacks: Vec<u64> = ctx.db.attack_automation().owner_id().filter(old_id)
            .map(|a| a.source_planet_id)
            .collect();
        for id in old_attacks {
            if let Some(auto) = ctx.db.attack_automation().source_planet_id().find(id) {
                ctx.db.attack_automation().source_planet_id().update(AttackAutomation {
                    owner_id: sender,
                    ..auto
                });
            }
        }
        let old_upgrades: Vec<u64> = ctx.db.upgrade_automation().owner_id().filter(old_id)
            .map(|a| a.planet_id)
            .collect();
        for id in old_upgrades {
            if let Some(auto) = ctx.db.upgrade_automation().planet_id().find(id) {
                ctx.db.upgrade_automation().planet_id().update(UpgradeAutomation {
                    owner_id: sender,
                    ..auto
                });
            }
        }

        // Copy over username and home_position, then delete old player
        let old_username = old_player.username.clone();
        let old_home_x = old_player.home_x;
        let old_home_y = old_player.home_y;
        let old_color = old_player.color.clone();
        ctx.db.player_email().identity().delete(old_id);
        ctx.db.player().identity().delete(old_id);

        // Update current player with the recovered account data
        let player = ctx.db.player().identity().find(sender)
            .ok_or("Player not found")?;

        // Delete the new player's orphaned planets (the fresh spawn)
        let orphan_planets: Vec<u64> = ctx.db.planet().iter()
            .filter(|p| p.owner_id == Some(sender) && p.position_x == player.home_x && p.position_y == player.home_y)
            .map(|p| p.planet_id)
            .collect();
        // Only remove the home planet that was just spawned for this new identity
        for pid in orphan_planets {
            if let Some(planet) = ctx.db.planet().planet_id().find(pid) {
                ctx.db.planet().planet_id().update(Planet {
                    owner_id: None,
                    probe_count: 0,
                    ..planet
                });
            }
        }

        ctx.db.player_email().insert(PlayerEmail {
            identity: sender,
            email,
        });
        let old_premium = old_player.premium;
        // Recount from DB for accuracy after planet transfers and orphan removal
        let actual_count = ctx.db.planet().iter()
            .filter(|p| p.owner_id == Some(sender))
            .count() as u32;
        ctx.db.player().identity().update(Player {
            username: old_username.clone(),
            username_lower: old_username.to_lowercase(),
            home_x: old_home_x,
            home_y: old_home_y,
            color: old_color,
            verified: true,
            premium: old_premium,
            planet_count: actual_count,
            ..player
        });
    } else if let Some(_existing_email) = ctx.db.player_email().identity().find(sender) {
        // Email change — update the existing email record
        ctx.db.player_email().identity().update(PlayerEmail {
            identity: sender,
            email,
        });
    } else {
        // Fresh registration — just store email in private table
        ctx.db.player_email().insert(PlayerEmail {
            identity: sender,
            email,
        });
        let player = ctx.db.player().identity().find(sender)
            .ok_or("Player not found")?;
        ctx.db.player().identity().update(Player {
            verified: true,
            ..player
        });
    }

    Ok(())
}
