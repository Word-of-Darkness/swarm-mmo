use spacetimedb::{reducer, ReducerContext};

// Kept in scope for the commented-out migration body below, which is re-enabled
// and adapted per deploy when a data migration is needed.
#[allow(unused_imports)]
use crate::*;

/// One-time data migration hook, invoked on EVERY production deploy (see
/// `scripts/publish-*.sh`). It is currently a no-op: there is nothing to migrate.
///
/// When a future schema change needs a data migration, re-enable a body here.
/// Because this runs on every deploy, any such migration MUST be effectively
/// one-time — drain/delete the source rows it reads so a later run is a no-op.
///
/// Reference — previous migrations (all since removed) copied clan-owned
/// energy/upgrades onto individual players and then zeroed the source; refunded a
/// removed upgrade type; cleared removed schedules; adopted a pre-multi-galaxy
/// world into "galaxy 0"; and backfilled `player_private` from the mirror columns
/// that used to sit on `player`. Model new migrations on that idempotent,
/// self-draining shape.
#[reducer]
#[allow(unused_variables)]
pub fn migration_update(ctx: &ReducerContext) {
    log::info!("migration_update: nothing to migrate");
}
