use std::collections::{HashMap, HashSet};

use spacetimedb::{reducer, Identity, ReducerContext, Table};

#[allow(unused_imports)]
use crate::*;

/// One-time data migration hook, invoked on EVERY production deploy (see
/// `scripts/publish-*.sh`).
///
/// Historically every migration here had to be *self-draining* — it drained or deleted
/// the source rows it read, so a later run was a no-op. A migration that cannot drain,
/// because players immediately recreate the state it touched, guards itself with the
/// `applied_migration` marker table instead (`migration_done` / `mark_migration_done`).
///
/// Reference — previous migrations (all since removed) copied clan-owned energy/upgrades
/// onto individual players and then zeroed the source; refunded a removed upgrade type;
/// cleared removed schedules; adopted a pre-multi-galaxy world into "galaxy 0"; and
/// backfilled `player_private` from the mirror columns that used to sit on `player`.
///
/// NOTE ON AUTHORIZATION: this reducer is deliberately not gated on `require_service`.
/// The publish scripts call it as the CLI owner identity, whereas the registered service
/// identity belongs to the Express server (`register_service` is called from
/// client/server.ts), so a `require_service` check would reject the deploy's own call.
/// Every migration below must therefore be safe to trigger from an arbitrary client at
/// an arbitrary moment — which the marker guard plus curve gating gives us: firing it
/// early performs exactly the intended migration, just sooner, and only once.
///
/// The `ensure_world_loops` call is not a migration; it is how a running database picks up
/// a world loop it has never had, or one whose interval or schedule kind has changed since
/// its last deploy. `init` cannot do that job — it only runs on a database's first publish.
#[reducer]
#[allow(unused_variables)]
pub fn migration_update(ctx: &ReducerContext) {
    migrate_tech_quadratic_reset(ctx);
    migrate_backfill_owner_key(ctx);
    migrate_clear_email_tokens(ctx);
    migrate_sun_relay_thresholds(ctx);
    migrate_player_score_split(ctx);
    // Deliberately last of the tech-touching migrations: it derives from
    // `player_upgrade`, which `migrate_tech_quadratic_reset` above may have just zeroed.
    migrate_backfill_player_tech(ctx);
    migrate_backfill_chat_head(ctx);
    ensure_world_loops(ctx);
}

/// Seed `chat_head` from the existing `chat_message` backlog.
///
/// Without this an already-running world has no head row until somebody sends the next
/// message, and until then no client can see that it has unread chat. `reset_world`
/// preserves chat history, so this is the only path that needs to catch up.
///
/// Derived state, recomputed rather than guarded, so it is idempotent and doubles as a
/// repair pass — same reasoning as `migrate_backfill_player_tech`.
fn migrate_backfill_chat_head(ctx: &ReducerContext) {
    let Some(newest) = ctx.db.chat_message().iter().max_by_key(|m| m.message_id) else {
        return; // No chat yet; the first message writes the row.
    };
    let want = ChatHead {
        id: CHAT_HEAD_ID,
        latest_message_id: newest.message_id,
        latest_sender: newest.sender_identity,
    };
    match ctx.db.chat_head().id().find(CHAT_HEAD_ID) {
        Some(existing)
            if existing.latest_message_id == want.latest_message_id
                && existing.latest_sender == want.latest_sender => {}
        Some(_) => {
            ctx.db.chat_head().id().update(want);
            log::info!("migration_update: corrected chat_head to {}", newest.message_id);
        }
        None => {
            ctx.db.chat_head().insert(want);
            log::info!("migration_update: seeded chat_head at {}", newest.message_id);
        }
    }
}

/// Populate `player_tech` from `player_upgrade` for every player who has bought tech.
///
/// Neither marker-guarded nor self-draining, and deliberately so: `put_player_tech` is a
/// full recompute from the source table with a no-op guard on the write, so running this
/// is idempotent by construction. That makes it a repair pass as much as a backfill — if a
/// future write path ever touches `player_upgrade` without updating the mirror, the next
/// deploy silently corrects it.
///
/// Driven off the distinct owners in `player_upgrade` rather than off `player`: a player
/// with no upgrades gets no row (see `PlayerTech`), so walking every account would be a
/// scan that writes nothing for the majority of them.
fn migrate_backfill_player_tech(ctx: &ReducerContext) {
    // Snapshot before mutating: never write a table while iterating it.
    let owners: HashSet<Identity> = ctx.db.player_upgrade().iter().map(|u| u.player_id).collect();
    let before = ctx.db.player_tech().iter().count();
    for id in &owners {
        put_player_tech(ctx, *id);
    }
    let after = ctx.db.player_tech().iter().count();
    if after != before {
        log::info!(
            "migration_update: player_tech rows {} -> {} across {} tech owners",
            before, after, owners.len()
        );
    }
}

/// Lifetime energy moved off the public `player` row onto `PlayerScore`. Copy every
/// existing value across.
///
/// Nothing is deleted. `Player.total_energy` keeps whatever it held — dropping a column
/// is a data-destroying schema change, and the publish scripts never pass
/// `--delete-data`. The column is simply no longer written, and `total_energy_of` still
/// reads it for any player this has not reached.
///
/// Marker-guarded rather than self-draining, and the guard is load-bearing rather than an
/// optimisation: the source column is retired in place, not cleared, so a second run would
/// find the same frozen numbers and overwrite everything players earned in between.
///
/// Order against a live world does not matter. A sun payout landing before this runs seeds
/// the row through `add_total_energy`, which carries the retired column across itself, so
/// the player is already correct and the skip below is right to leave them alone. A payout
/// landing after finds a backfilled row and adds to it. Either way nobody's history is
/// reset, which is why the skip tests for the row rather than for a zero value.
fn migrate_player_score_split(ctx: &ReducerContext) {
    if migration_done(ctx, MIGRATION_PLAYER_SCORE_SPLIT) {
        return;
    }

    // Snapshot before mutating: never write a table while iterating it.
    let players: Vec<Player> = ctx.db.player().iter().collect();
    let mut copied = 0usize;
    let mut carried = 0u64;
    for p in players {
        if ctx.db.player_score().identity().find(p.identity).is_some() {
            continue;
        }
        ctx.db.player_score().insert(PlayerScore {
            identity: p.identity,
            total_energy: p.total_energy,
        });
        copied += 1;
        carried = carried.saturating_add(p.total_energy);
    }

    mark_migration_done(ctx, MIGRATION_PLAYER_SCORE_SPLIT);
    log::info!(
        "{}: carried {} lifetime energy across {} players",
        MIGRATION_PLAYER_SCORE_SPLIT, carried, copied
    );
}

/// Correct the `threshold` column on sun→sun relay rows.
///
/// The setter used to write a flat TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN (100) for this
/// pairing, purely to keep the column inside a range nothing validated, while the relay
/// actually fired at one super-probe (ten across a galaxy border). The number on the row
/// described nothing, and the Command Center's "automation threshold above/below" filters
/// read it. `sun_relay_stored_threshold` is now the value written; this brings the existing
/// rows to it.
///
/// Self-draining rather than marker-guarded: nothing writes the old value any more, so the
/// first run corrects every row and later runs find none. Firing it early is harmless — the
/// firing path derives its own threshold either way, so this only changes what is reported.
///
/// Black-hole relays are untouched: their threshold is the player's, and their setter has
/// always validated it against the range.
fn migrate_sun_relay_thresholds(ctx: &ReducerContext) {
    // Snapshot before mutating: never write a table while iterating it.
    let stale: Vec<(SunAttackAutomation, u32)> = ctx.db.sun_attack_automation().iter()
        .filter(|a| !a.target_black_hole)
        .filter_map(|a| {
            // A row whose source or target sun is gone is left alone; the firing path
            // deletes it the next time it looks at that sun. Same for one pointing into an
            // unreachable galaxy: no payload crosses that border, so there is no number
            // the relay could be said to be waiting for, and the row is left as written
            // until the target galaxy is settled enough to have one.
            let source = ctx.db.sun().sun_id().find(a.source_sun_id)?;
            let target = ctx.db.sun().sun_id().find(a.target_sun_id)?;
            let want = sun_relay_stored_threshold(ctx, &source, target.galaxy_id)?;
            if a.threshold == want { None } else { Some((a, want)) }
        })
        .collect();
    if stale.is_empty() {
        return;
    }

    let corrected = stale.len();
    for (row, threshold) in stale {
        ctx.db.sun_attack_automation().source_sun_id().update(SunAttackAutomation {
            threshold,
            ..row
        });
    }
    log::info!(
        "migration_update: corrected the threshold on {} sun-to-sun relays",
        corrected
    );
}

/// Blank the retired `player_email.token` column.
///
/// It used to hold a device's SpacetimeDB auth token so another device signing in with the
/// same email could recover a valid one. Multi-device login moved to `identity_link`
/// aliasing, which took the last reader with it, and the writers have now gone too. What is
/// left is a table of live credentials at rest that nothing consumes, so clear it.
///
/// Self-draining rather than marker-guarded: with no writer left, the first run empties the
/// column and every later run finds nothing to do.
fn migrate_clear_email_tokens(ctx: &ReducerContext) {
    // Snapshot before mutating: never write a table while iterating it.
    let stale: Vec<PlayerEmail> = ctx.db.player_email().iter()
        .filter(|pe| pe.token.is_some())
        .collect();
    if stale.is_empty() {
        return;
    }

    let cleared = stale.len();
    for row in stale {
        ctx.db.player_email().identity().update(PlayerEmail { token: None, ..row });
    }
    log::info!("migration_update: cleared {} stored email tokens", cleared);
}

/// Tech upgrade costs moved from linear `100·(L+1)` to quadratic `100·(L+1)²`
/// (`tech_step_cost_quadratic`). Every player is reset to level 0 and refunded exactly
/// what they PAID under the old curve — `legacy_tech_cumulative`, a frozen historical
/// formula, deliberately not the live one.
///
/// The refund lands in `player_private.energy` (the spendable balance) ONLY.
/// `total_energy` is a lifetime, monotonic leaderboard counter; a re-spec is not
/// earnings and must not inflate it.
///
/// Writing the marker is also what switches the live curve to quadratic (see
/// `tech_repricing_active`). Both happen in this one transaction, which is the whole
/// point: it leaves no window in which quadratic prices apply to legacy levels. In such
/// a window anyone could call `reset_player_tech` and be refunded the quadratic
/// cumulative for levels bought at linear prices — up to 166M energy for 500 credits,
/// and unrecoverable, since this migration would then find those levels already zeroed.
///
/// This migration is NOT self-draining. After it runs players buy levels again, and a
/// second run would zero those quadratic-priced levels and refund them at the frozen
/// linear rate — mass theft. Hence the marker.
fn migrate_tech_quadratic_reset(ctx: &ReducerContext) {
    if migration_done(ctx, MIGRATION_TECH_QUADRATIC) {
        return;
    }

    // Snapshot before mutating: never write a table while iterating it.
    let upgrades: Vec<PlayerUpgrade> = ctx.db.player_upgrade().iter().collect();

    // ── 1. Materialize production BEFORE Construction is zeroed ───────────────
    // `apply_production_with_interval` recomputes probes over the entire span since
    // `last_update_tick` at the CURRENT interval. A planet with no automation is only
    // materialized lazily, so that span can be days old. Zeroing Construction first
    // would re-price the whole backlog at the slower interval — a silent haircut of up
    // to 33% at Construction 100. Settle the backlog at the rate players actually
    // earned it at, then reset.
    let construction_owners: HashSet<Identity> = upgrades.iter()
        .filter(|u| u.upgrade_type == 1 && u.level > 0)
        .map(|u| u.player_id)
        .collect();
    let mut materialized = 0u32;
    if !construction_owners.is_empty() {
        // ONE pass over `planet`, filtering by set membership. This has to be a scan, not an
        // `owner_key` index probe like `owned_planets` uses: `migration_update` runs this
        // before `migrate_backfill_owner_key`, so the mirror column is still sitting at its
        // `Identity::ZERO` default for every pre-existing row and would report nobody as an
        // owner. Doing it once for all owners keeps this O(world) rather than
        // O(world x owners), which is what a per-player loop would cost.
        let planets: Vec<Planet> = ctx.db.planet().iter()
            .filter(|p| p.owner_id.is_some_and(|o| construction_owners.contains(&o)))
            .collect();
        for planet in planets {
            let (interval, rate) = effective_interval_and_rate(ctx, &planet);
            let (probes, new_tick) = apply_production_with_interval(&planet, ctx.timestamp, interval, rate);
            if new_tick != planet.last_update_tick || probes != planet.probe_count {
                // Through `put_planet` like every other writer, so a grep for direct
                // `planet().planet_id().update` still finds only the four helpers. Ownership
                // is untouched here, but the recounts now read the mirror, so nothing may
                // write this table behind its back.
                put_planet(ctx, Planet {
                    probe_count: probes,
                    last_update_tick: new_tick,
                    ..planet
                });
                materialized += 1;
            }
        }
    }

    // ── 2. Refund at the old price and reset every level to 0 ─────────────────
    let mut refunds: HashMap<Identity, u64> = HashMap::new();
    let mut skipped = 0u32;
    for u in upgrades {
        if u.level == 0 {
            continue;
        }
        // `update_private` silently no-ops when the `player` row is gone, which would
        // evaporate the refund while still zeroing the level. Leave orphans untouched.
        if ctx.db.player().identity().find(u.player_id).is_none() {
            log::warn!(
                "migration_update: skipping orphaned player_upgrade {} (no player row)",
                u.upgrade_id
            );
            skipped += 1;
            continue;
        }
        let entry = refunds.entry(u.player_id).or_insert(0);
        *entry = entry.saturating_add(legacy_tech_cumulative(u.level));
        // Set to 0 rather than delete: zeroed rows keep `reset_player_tech`'s
        // "No upgrades to reset" guard firing, and make a re-run a no-op by construction.
        ctx.db.player_upgrade().upgrade_id().update(PlayerUpgrade { level: 0, ..u });
    }

    let mut total_refund = 0u64;
    for (player_id, refund) in &refunds {
        // Per-player line item: the only forensic record, and the only way to reverse
        // this by hand. Do not remove for tidiness.
        log::info!(
            "migration_update: refunding {} energy to {}",
            refund,
            player_id.to_hex().to_string()
        );
        update_private(ctx, *player_id, |pp| pp.energy = pp.energy.saturating_add(*refund));
        total_refund = total_refund.saturating_add(*refund);
    }

    // Deliberately NOT calling `reschedule_planet_automation` here. It calls
    // `recount_planets` (a whole-world scan) per planet and can fire `do_launch_swarm`,
    // which would mass-launch every auto-attack planet in the world inside this single
    // transaction. A stale schedule merely fires early and self-corrects on the next
    // `process_planet_automation`.

    // ── 3. Marker last: also the switch that makes the quadratic curve live ───
    mark_migration_done(ctx, MIGRATION_TECH_QUADRATIC);
    log::info!(
        "migration_update: {} applied — reset tech for {} players, refunded {} energy, \
         materialized {} planets, skipped {} orphaned rows",
        MIGRATION_TECH_QUADRATIC, refunds.len(), total_refund, materialized, skipped
    );
}

/// `Planet.owner_key` / `Sun.owner_key` were added as mirrors of the `owner_id`
/// `Option` column, because SpacetimeDB SQL cannot compare an `Option` at all and the
/// Command Center needs a client to subscribe to just its own bodies. Both columns
/// carry `#[default(Identity::ZERO)]` so the schema change publishes without deleting
/// the world, which leaves every pre-existing row reading as unowned until something
/// writes it. This corrects them in one pass.
///
/// Not self-draining, so it is guarded by the marker: re-running it would be harmless
/// (it recomputes the same values) but it is a full scan of both tables, and the marker
/// keeps that off every subsequent deploy.
fn migrate_backfill_owner_key(ctx: &ReducerContext) {
    if migration_done(ctx, MIGRATION_OWNER_KEY_BACKFILL) {
        return;
    }

    // Snapshot before mutating: never write a table while iterating it.
    let planets: Vec<Planet> = ctx.db.planet().iter().collect();
    let mut planets_fixed = 0usize;
    for planet in planets {
        let expected = owner_key_of(planet.owner_id);
        if planet.owner_key == expected {
            continue;
        }
        put_planet(ctx, planet);
        planets_fixed += 1;
    }

    let suns: Vec<Sun> = ctx.db.sun().iter().collect();
    let mut suns_fixed = 0usize;
    for sun in suns {
        let expected = owner_key_of(sun.owner_id);
        if sun.owner_key == expected {
            continue;
        }
        put_sun(ctx, sun);
        suns_fixed += 1;
    }

    mark_migration_done(ctx, MIGRATION_OWNER_KEY_BACKFILL);
    log::info!(
        "{}: corrected {} planets and {} suns",
        MIGRATION_OWNER_KEY_BACKFILL, planets_fixed, suns_fixed
    );
}
