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
}
