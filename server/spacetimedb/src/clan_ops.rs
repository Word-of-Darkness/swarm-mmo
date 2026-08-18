//! Clan reducers: create, invite, join, leave, manage roles, and disband.
//!
//! Named `clan_ops` rather than `clan`: the latter is already taken by the accessor
//! trait `#[table(accessor = clan, ...)]` generates at crate scope, and the two would
//! collide.
//!
//! Split out of lib.rs on the same `use crate::*` convention as `command` and
//! `migrations` — this module reaches into the shared player/planet/sun helpers
//! (`check_suns_for_alliance_change`, `touch_active`, `are_allied`, and the table
//! accessors) rather than duplicating them.
#[allow(unused_imports)]
use crate::*;

// ── Clan Reducers ─────────────────────────────────────────────────────────────

#[reducer]
pub fn create_clan(ctx: &ReducerContext, name: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let _player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;

    // Validate name
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Clan name cannot be empty".to_string());
    }
    if trimmed.len() > MAX_CLAN_NAME_LENGTH {
        return Err(format!("Clan name must be at most {} characters", MAX_CLAN_NAME_LENGTH));
    }

    // Check uniqueness (case-insensitive)
    let name_lower = trimmed.to_lowercase();
    if ctx.db.clan().name_lower().filter(&name_lower).next().is_some() {
        return Err("A clan with that name already exists".to_string());
    }

    // Check player is not already in a clan
    if ctx.db.clan_member().player_id().filter(sender).next().is_some() {
        return Err("You are already in a clan".to_string());
    }

    // Create clan
    let clan = ctx.db.clan().insert(Clan {
        clan_id: 0,
        name: trimmed,
        name_lower,
        leader: sender,
        timestamp: ctx.timestamp,
    });

    // Add founder as member (owner is tracked via Clan.leader)
    ctx.db.clan_member().insert(ClanMember {
        member_id: 0,
        clan_id: clan.clan_id,
        player_id: sender,
        timestamp: ctx.timestamp,
        role: CLAN_ROLE_MEMBER,
    });

    touch_active(ctx, sender);
    Ok(())
}

/// Returns true if `sender` is the owner (`Clan.leader`) or an elected leader
/// (member with `role == CLAN_ROLE_LEADER`) of the given clan.
pub(crate) fn is_clan_manager(ctx: &ReducerContext, clan_id: u64, sender: Identity) -> bool {
    if let Some(clan) = ctx.db.clan().clan_id().find(clan_id) {
        if clan.leader == sender {
            return true;
        }
    }
    if let Some(member) = ctx.db.clan_member().player_id().filter(sender).next() {
        if member.clan_id == clan_id && member.role == CLAN_ROLE_LEADER {
            return true;
        }
    }
    false
}

#[reducer]
pub fn invite_to_clan(ctx: &ReducerContext, target_hex: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let target = parse_identity(&target_hex)?;

    if sender == target {
        return Err("Cannot invite yourself".to_string());
    }

    let _target_player = ctx.db.player().identity().find(target)
        .ok_or("Target player not found")?;

    // Sender must be in a clan and be the owner or a leader
    let membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(membership.clan_id)
        .ok_or("Clan not found")?;
    if !is_clan_manager(ctx, clan.clan_id, sender) {
        return Err("Only clan leaders can invite players".to_string());
    }

    // Target must not already be in a clan
    if ctx.db.clan_member().player_id().filter(target).next().is_some() {
        return Err("Target player is already in a clan".to_string());
    }

    // Check clan is not full
    let member_count = ctx.db.clan_member().clan_id().filter(clan.clan_id).count();
    if member_count >= MAX_CLAN_MEMBERS {
        return Err(format!("Clan is full (max {} members)", MAX_CLAN_MEMBERS));
    }

    // Check if invite already pending
    if ctx.db.clan_invite().to_player().filter(target)
        .any(|inv| inv.clan_id == clan.clan_id)
    {
        return Err("Invite already pending for this player".to_string());
    }

    ctx.db.clan_invite().insert(ClanInvite {
        invite_id: 0,
        clan_id: clan.clan_id,
        to_player: target,
        from_player: sender,
        timestamp: ctx.timestamp,
    });

    // Log for the target player
    let sender_name = username_for_identity(ctx, sender);
    insert_log(
        ctx, target, LOG_TYPE_CLAN_INVITE,
        0, _target_player.home_x, _target_player.home_y,
        log_detail("log.clanInvite", &[&clan.name, &sender_name]),
    );

    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn accept_clan_invite(ctx: &ReducerContext, invite_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let invite = ctx.db.clan_invite().invite_id().find(invite_id)
        .ok_or("Clan invite not found")?;
    if invite.to_player != sender {
        return Err("Not your invite to accept".to_string());
    }

    // Ensure player is not already in a clan
    if ctx.db.clan_member().player_id().filter(sender).next().is_some() {
        return Err("You are already in a clan".to_string());
    }

    // Ensure clan still exists
    let clan = ctx.db.clan().clan_id().find(invite.clan_id)
        .ok_or("Clan no longer exists")?;

    // Check clan is not full
    let member_count = ctx.db.clan_member().clan_id().filter(clan.clan_id).count();
    if member_count >= MAX_CLAN_MEMBERS {
        return Err(format!("Clan is full (max {} members)", MAX_CLAN_MEMBERS));
    }

    // Add player to clan
    ctx.db.clan_member().insert(ClanMember {
        member_id: 0,
        clan_id: clan.clan_id,
        player_id: sender,
        timestamp: ctx.timestamp,
        role: CLAN_ROLE_MEMBER,
    });

    // Delete the invite
    ctx.db.clan_invite().invite_id().delete(invite_id);

    // Also delete any other pending invites for this player
    let other_invites: Vec<u64> = ctx.db.clan_invite().to_player().filter(sender)
        .map(|inv| inv.invite_id)
        .collect();
    for id in other_invites {
        ctx.db.clan_invite().invite_id().delete(id);
    }

    // Log for the clan leader
    let joiner_name = username_for_identity(ctx, sender);
    let leader = ctx.db.player().identity().find(clan.leader);
    let (px, py) = leader.map_or((0, 0), |p| (p.home_x, p.home_y));
    insert_log(
        ctx, clan.leader, LOG_TYPE_CLAN_JOINED,
        0, px, py,
        // The clan's name, not `sender`. The other two clan logs pair a name with a name;
        // this one interpolated the joiner's raw Identity, so the leader's notification
        // read "Ada — c200a7e1f3b4...". Nothing depended on that.
        log_detail("log.clanJoined", &[&joiner_name, &clan.name]),
    );

    // Check if clan membership change affects sun ownership
    check_suns_for_alliance_change(ctx, sender, clan.leader);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn reject_clan_invite(ctx: &ReducerContext, invite_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let invite = ctx.db.clan_invite().invite_id().find(invite_id)
        .ok_or("Clan invite not found")?;
    if invite.to_player != sender {
        return Err("Not your invite to reject".to_string());
    }
    ctx.db.clan_invite().invite_id().delete(invite_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn withdraw_clan_invite(ctx: &ReducerContext, invite_id: u64) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let invite = ctx.db.clan_invite().invite_id().find(invite_id)
        .ok_or("Clan invite not found")?;

    // Must be the clan owner or a leader
    let clan = ctx.db.clan().clan_id().find(invite.clan_id)
        .ok_or("Clan not found")?;
    if !is_clan_manager(ctx, clan.clan_id, sender) {
        return Err("Only clan leaders can withdraw invites".to_string());
    }

    ctx.db.clan_invite().invite_id().delete(invite_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn leave_clan(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(membership.clan_id)
        .ok_or("Clan not found")?;

    if clan.leader == sender {
        return Err("The leader cannot leave the clan. Use disband instead.".to_string());
    }

    let leader_id = clan.leader;
    ctx.db.clan_member().member_id().delete(membership.member_id);

    // Check if leaving affects sun ownership
    check_suns_for_alliance_change(ctx, sender, leader_id);
    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn kick_from_clan(ctx: &ReducerContext, target_hex: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let target = parse_identity(&target_hex)?;

    // Sender must be in a clan and be the leader
    let sender_membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(sender_membership.clan_id)
        .ok_or("Clan not found")?;
    if clan.leader != sender {
        return Err("Only the clan leader can kick members".to_string());
    }

    if target == sender {
        return Err("Cannot kick yourself".to_string());
    }

    // Find target's membership in this clan
    let target_membership = ctx.db.clan_member().player_id().filter(target)
        .find(|m| m.clan_id == clan.clan_id)
        .ok_or("Target is not in your clan")?;

    ctx.db.clan_member().member_id().delete(target_membership.member_id);

    // Log for the kicked player
    let leader_name = username_for_identity(ctx, sender);
    let target_player = ctx.db.player().identity().find(target);
    let (px, py) = target_player.map_or((0, 0), |p| (p.home_x, p.home_y));
    insert_log(
        ctx, target, LOG_TYPE_CLAN_KICKED,
        0, px, py,
        log_detail("log.clanKicked", &[&clan.name, &leader_name]),
    );

    // Check if kicking affects sun ownership
    check_suns_for_alliance_change(ctx, target, sender);
    touch_active(ctx, sender);
    Ok(())
}

/// Sets a clan member's role (promote to leader or demote to member). Owner only.
#[reducer]
pub fn set_clan_member_role(ctx: &ReducerContext, target_hex: String, role: u8) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    if role != CLAN_ROLE_MEMBER && role != CLAN_ROLE_LEADER {
        return Err("Invalid role".to_string());
    }
    let target = parse_identity(&target_hex)?;

    // Sender must be in a clan and be the owner
    let sender_membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(sender_membership.clan_id)
        .ok_or("Clan not found")?;
    if clan.leader != sender {
        return Err("Only the clan owner can change member roles".to_string());
    }

    if target == sender {
        return Err("The owner role cannot be changed".to_string());
    }

    let target_membership = ctx.db.clan_member().player_id().filter(target)
        .find(|m| m.clan_id == clan.clan_id)
        .ok_or("Target is not in your clan")?;

    if target_membership.role == role {
        return Ok(());
    }

    ctx.db.clan_member().member_id().update(ClanMember {
        role,
        ..target_membership
    });

    touch_active(ctx, sender);
    Ok(())
}

#[reducer]
pub fn disband_clan(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_action(ctx, sender) { return Ok(()); }
    let membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan = ctx.db.clan().clan_id().find(membership.clan_id)
        .ok_or("Clan not found")?;

    if clan.leader != sender {
        return Err("Only the clan leader can disband the clan".to_string());
    }

    let clan_id = clan.clan_id;

    // Collect all member identities for sun recalculation
    let member_ids: Vec<Identity> = ctx.db.clan_member().clan_id().filter(clan_id)
        .map(|m| m.player_id)
        .collect();

    // Delete all members
    let member_ids_to_delete: Vec<u64> = ctx.db.clan_member().clan_id().filter(clan_id)
        .map(|m| m.member_id)
        .collect();
    for id in member_ids_to_delete {
        ctx.db.clan_member().member_id().delete(id);
    }

    // Delete all pending invites for this clan
    let invite_ids: Vec<u64> = ctx.db.clan_invite().clan_id().filter(clan_id)
        .map(|inv| inv.invite_id)
        .collect();
    for id in invite_ids {
        ctx.db.clan_invite().invite_id().delete(id);
    }

    // Delete the clan
    ctx.db.clan().clan_id().delete(clan_id);

    // Check sun ownership for all former members
    if member_ids.len() > 1 {
        for i in 1..member_ids.len() {
            check_suns_for_alliance_change(ctx, member_ids[0], member_ids[i]);
        }
    }

    touch_active(ctx, sender);
    Ok(())
}
