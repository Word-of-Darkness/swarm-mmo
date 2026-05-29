use spacetimedb::{reducer, ReducerContext};

use crate::*;

#[reducer(update)]
pub fn migration_update(ctx: &ReducerContext) {

    // Release orphaned suns whose owner_id points to an eliminated or non-existent player
    let orphaned_suns: Vec<u64> = ctx.db.sun().iter()
        .filter(|s| {
            if let Some(owner) = s.owner_id {
                match ctx.db.player().identity().find(owner) {
                    Some(p) => p.eliminated,
                    None => true,
                }
            } else {
                false
            }
        })
        .map(|s| s.sun_id)
        .collect();
    for sid in orphaned_suns {
        if let Some(sun) = ctx.db.sun().sun_id().find(sid) {
            ctx.db.sun().sun_id().update(Sun {
                owner_id: None,
                probe_count: 0,
                ..sun
            });
        }
    }
}
