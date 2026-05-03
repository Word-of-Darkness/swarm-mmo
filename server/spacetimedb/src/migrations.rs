use spacetimedb::{reducer, ReducerContext, Table};

use crate::*;

#[reducer(update)]
pub fn migration_update(ctx: &ReducerContext) {
    // Recompute planet counts for all players
    let players: Vec<_> = ctx.db.player().iter().collect();
    let player_count = players.len();
    let mut updated = 0u32;
    for player in players {
        let actual_count = ctx.db.planet().iter()
            .filter(|p| p.owner_id == Some(player.identity))
            .count() as u32;
        if player.planet_count != actual_count {
            ctx.db.player().identity().update(Player {
                planet_count: actual_count,
                ..player
            });
            updated += 1;
        }
    }
    log::info!("migration_update: checked {} players, updated {} planet counts", player_count, updated);
}
