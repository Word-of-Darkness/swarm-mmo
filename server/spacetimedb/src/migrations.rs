use spacetimedb::{reducer, ReducerContext};

use crate::*;

#[reducer]
pub fn migration_update(ctx: &ReducerContext) {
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
            world_seed: 0,
        });
    }

    // Recompute weighted_planet_count for all players (idempotent)
    for player in ctx.db.player().iter().collect::<Vec<_>>() {
        recount_planets(ctx, player.identity);
    }
}
