use spacetimedb::{reducer, ReducerContext, Table};

// Kept in scope for the commented-out migration body below, which is re-enabled
// and adapted per deploy when a data migration is needed.
#[allow(unused_imports)]
use crate::*;

/// One-time data migration hook, invoked on EVERY production deploy (see
/// `scripts/publish-*.sh`). It is currently a no-op: the legacy tables and their
/// backfills were dropped in a `--clear-database` maintenance deploy, so `init`
/// builds a fresh world and there is nothing to migrate.
///
/// When a future schema change needs a data migration, re-enable a body here.
/// Because this runs on every deploy, any such migration MUST be effectively
/// one-time — drain/delete the source rows it reads so a later run is a no-op.
///
/// Reference — a previous migration (removed after the wipe) copied clan-owned
/// energy/upgrades onto individual players, then zeroed the source; refunded a
/// removed upgrade type; cleared the removed void/world-reset schedules; and
/// adopted a pre-multi-galaxy world into "galaxy 0" (guarded on there being no
/// galaxy yet). Model new migrations on that idempotent, self-draining shape.
#[reducer]
#[allow(unused_variables)]
pub fn migration_update(ctx: &ReducerContext) {
    // One-time backfill for the Player -> PlayerPrivate split: seed the companion
    // row for every existing player from the (frozen) legacy private columns still
    // present on the player row. Idempotent and self-draining — only players
    // missing a companion row are touched, so a second run is a no-op. Players
    // created after this deploy already get both rows in `play_as_guest`, and the
    // private-field write helpers seed-on-write, so this pass only fills in idle
    // players who never trigger a write (needed so their client subscription
    // returns a row).
    let missing: Vec<Identity> = ctx.db.player().iter()
        .filter(|p| ctx.db.player_private().identity().find(p.identity).is_none())
        .map(|p| p.identity)
        .collect();
    let mut seeded = 0u64;
    for id in missing {
        if let Some(p) = ctx.db.player().identity().find(id) {
            ctx.db.player_private().insert(player_private_from_player(&p));
            seeded += 1;
        }
    }
    log::info!("migration_update: seeded {} player_private rows", seeded);
}
