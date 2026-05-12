use spacetimedb::{reducer, ReducerContext};

use crate::*;

#[reducer]
pub fn migration_update(ctx: &ReducerContext) {
    // Backfill last_active and has_interacted for existing players.
    let epoch_ms = 0u128;
    for player in ctx.db.player().iter() {
        let last_ms = player.last_active
            .to_duration_since_unix_epoch()
            .unwrap_or_default()
            .as_millis();
        if last_ms == epoch_ms {
            ctx.db.player().identity().update(Player {
                last_active: ctx.timestamp,
                has_interacted: true, // assume existing players have interacted
                ..player
            });
        }
    }
    // Ensure guest decay schedule exists (idempotent)
    if ctx.db.guest_decay_schedule().iter().next().is_none() {
        schedule_guest_decay(ctx);
    }

    // Initialize GameState singleton if it doesn't exist
    if ctx.db.game_state().id().find(0).is_none() {
        ctx.db.game_state().insert(GameState {
            id: 0,
            winner_identity: None,
            winner_name: String::new(),
            world_number: 1,
        });
    }

    // Migrate planet levels from old linear system (level * 10 capacity, max 100)
    // to new doubling system (10 * 2^(level-1) capacity, max 10).
    // Pick the smallest new level whose capacity >= old capacity so planets
    // don't suddenly become over-capacity.
    for planet in ctx.db.planet().iter().collect::<Vec<_>>() {
        if planet.level > MAX_LEVEL {
            let old_level = planet.level;
            // smallest L such that 2^(L-1) >= old_level
            let new_level = if old_level <= 1 {
                1
            } else {
                (32 - (old_level - 1).leading_zeros() + 1).min(MAX_LEVEL)
            };
            ctx.db.planet().planet_id().update(Planet {
                level: new_level,
                ..planet
            });
        }
    }

    // Backfill weighted_planet_count for existing players
    for player in ctx.db.player().iter().collect::<Vec<_>>() {
        recount_planets(ctx, player.identity);
    }
}
