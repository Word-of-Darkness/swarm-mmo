use spacetimedb::{reducer, ReducerContext};

// Kept in scope for the commented-out migration body below, which is re-enabled
// and adapted per deploy when a data migration is needed.
#[allow(unused_imports)]
use crate::*;

#[reducer]
#[allow(unused_variables)]
pub fn migration_update(ctx: &ReducerContext) {
    /*
    // ── Move the energy/upgrade system from clans to individuals ──────────────
    // Energy and tech upgrades used to be owned by clans (`Clan.energy`,
    // `ClanUpgrade`). They now belong to individual players (`Player.energy`,
    // `PlayerUpgrade`). Each clan member keeps the clan's energy and upgrade
    // levels they were benefiting from.
    //
    // This reducer is invoked on EVERY production deploy, so the migration must
    // be effectively one-time: after copying a clan's energy/upgrades onto its
    // members we ZERO the clan's energy and DELETE its `ClanUpgrade` rows. That
    // way a later deploy copies nothing and can't refill energy players have
    // since spent (which a blind `clan.energy > player.energy` copy would do).
    //
    // Snapshot the clans first so we never mutate the `clan` table while
    // iterating it.
    
    let clans: Vec<(u64, u64)> = ctx.db.clan().iter()
        .map(|c| (c.clan_id, c.energy))
        .collect();

    for (clan_id, clan_energy) in clans {
        // Snapshot the clan's purchased upgrade levels (type -> level).
        let clan_upgrades: Vec<(u8, u32)> = ctx.db.clan_upgrade().clan_id().filter(clan_id)
            .map(|u| (u.upgrade_type, u.level))
            .collect();

        for member in ctx.db.clan_member().clan_id().filter(clan_id) {
            let player_id = member.player_id;
            let Some(player) = ctx.db.player().identity().find(player_id) else { continue; };

            // Keep the clan's energy (do not shrink existing player energy).
            if clan_energy > player.energy {
                ctx.db.player().identity().update(Player {
                    energy: clan_energy,
                    ..player
                });
            }

            // Keep the clan's upgrade levels, merging into any existing per-player rows.
            for &(upgrade_type, level) in &clan_upgrades {
                if level == 0 { continue; }
                if let Some(existing) = ctx.db.player_upgrade().player_id().filter(player_id)
                    .find(|u| u.upgrade_type == upgrade_type)
                {
                    if level > existing.level {
                        ctx.db.player_upgrade().upgrade_id().update(PlayerUpgrade {
                            level,
                            ..existing
                        });
                    }
                } else {
                    ctx.db.player_upgrade().insert(PlayerUpgrade {
                        upgrade_id: 0,
                        player_id,
                        upgrade_type,
                        level,
                    });
                }
            }
        }

        // One-time cleanup: drain the clan's now-migrated energy and upgrades so
        // re-running this migration on later deploys is a no-op.
        if clan_energy > 0 {
            if let Some(clan) = ctx.db.clan().clan_id().find(clan_id) {
                ctx.db.clan().clan_id().update(Clan {
                    energy: 0,
                    ..clan
                });
            }
        }
        let upgrade_ids: Vec<u64> = ctx.db.clan_upgrade().clan_id().filter(clan_id)
            .map(|u| u.upgrade_id)
            .collect();
        for id in upgrade_ids {
            ctx.db.clan_upgrade().upgrade_id().delete(id);
        }
    }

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
    */

    // ── Refund the removed Capacity upgrade ──────────────────────────────────
    // The Capacity tech (former `upgrade_type == 2`) was removed. Refund every
    // player the full energy they spent on it and delete the rows. The cost to
    // reach level L was `UPGRADE_COST_PER_LEVEL * (1 + 2 + ... + L)`, so the
    // total spent at level L is `UPGRADE_COST_PER_LEVEL * L * (L + 1) / 2`.
    //
    // This reducer runs on EVERY deploy, so it must be one-time: deleting the
    // type-2 rows here makes a later run a no-op (nothing left to refund).
    let capacity_rows: Vec<PlayerUpgrade> = ctx.db.player_upgrade().iter()
        .filter(|u| u.upgrade_type == 2)
        .collect();
    for row in capacity_rows {
        let level = row.level as u64;
        let refund = UPGRADE_COST_PER_LEVEL * level * (level + 1) / 2;
        if refund > 0 {
            if let Some(player) = ctx.db.player().identity().find(row.player_id) {
                ctx.db.player().identity().update(Player {
                    energy: player.energy + refund,
                    ..player
                });
            }
        }
        ctx.db.player_upgrade().upgrade_id().delete(row.upgrade_id);
    }

    // Bootstrap the void for a world created before this feature shipped. `init`
    // only runs on a fresh database, so an already-live world has no `void_state`
    // row or schedule until its next reset — arm it here so the current world also
    // is also subject to the void. Idempotent: only acts when the row is missing, so re-running on
    // later deploys (or after a reset already created the row) is a no-op and never
    // resets an in-progress void.
    if ctx.db.void_state().id().find(0).is_none() {
        start_void_cycle(ctx);
    }
}
