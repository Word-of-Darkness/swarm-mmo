//! Game logs and chat: the per-player event log (`GameLog`), global chat, and
//! per-clan chat.
//!
//! Split out of lib.rs on the same `use crate::*` convention as `command` and
//! `clan_ops` — `insert_log` and `username_for_identity` in particular are called from
//! nearly every domain (combat, swarm arrival, clans, automation), so this module's
//! exports have to reach everywhere lib.rs's own items already did.
#[allow(unused_imports)]
use crate::*;

// ── Game Logs ─────────────────────────────────────────────────────────────────

/// Marks `GameLog::detail` as a structured payload rather than a finished sentence.
///
/// Rows written before this change carry no marker and hold English composed here. The
/// client renders those verbatim, which is what the player already saw, so there is no
/// migration: `MAX_LOGS_PER_PLAYER` pruning retires them. Parsing free-form English back
/// into arguments would be strictly worse than waiting.
pub(crate) const LOG_MARK: char = '\u{1}';

/// Separates the message key from its arguments.
///
/// A control character, not '|'. `set_username` validates length and nothing else, so a
/// player can put a pipe in their name, which already corrupted the clan logs that used
/// `format!("{}|{}", ..)` as an ad-hoc payload.
pub(crate) const LOG_SEP: char = '\u{1F}';

/// Build a `detail` payload.
///
/// `key` names an entry in the client's catalogue (client/src/i18n/en.ts, the `log.*`
/// keys); `args` are substituted positionally. The sentence is composed on the client, in
/// the reader's language, so nothing here is English any more.
pub(crate) fn log_detail(key: &str, args: &[&str]) -> String {
    let mut out = String::with_capacity(48);
    out.push(LOG_MARK);
    out.push_str(key);
    for arg in args {
        out.push(LOG_SEP);
        // Usernames and clan names are unvalidated beyond length. One control character
        // in a name would otherwise shift every argument after it.
        out.extend(arg.chars().filter(|c| !c.is_control()));
    }
    out
}

pub(crate) fn insert_log(
    ctx: &ReducerContext,
    player_id: Identity,
    log_type: &str,
    planet_id: u64,
    planet_x: i32,
    planet_y: i32,
    detail: String,
) {
    // Skip generation if the player has unsubscribed from this log type. The row
    // is never created, so it neither shows in the Logs panel nor pushes.
    if let Some(pref) = ctx.db.log_preference().identity().find(player_id) {
        if pref.disabled_types.split(',').any(|t| t == log_type) {
            return;
        }
    }

    ctx.db.game_log().insert(GameLog {
        log_id: 0,
        player_id,
        log_type: log_type.to_string(),
        planet_id,
        planet_x,
        planet_y,
        timestamp: ctx.timestamp,
        detail,
    });

    // Prune oldest logs beyond the cap
    let mut logs: Vec<u64> = ctx.db.game_log().player_id().filter(player_id)
        .map(|l| l.log_id)
        .collect();
    if logs.len() > MAX_LOGS_PER_PLAYER {
        logs.sort_unstable();
        let to_remove = logs.len() - MAX_LOGS_PER_PLAYER;
        for &id in &logs[..to_remove] {
            ctx.db.game_log().log_id().delete(id);
        }
    }
}

pub(crate) fn username_for_identity(ctx: &ReducerContext, identity: Identity) -> String {
    ctx.db.player().identity().find(identity)
        .map(|p| if p.username.is_empty() { "Guest".to_string() } else { p.username })
        .unwrap_or_else(|| "Unknown".to_string())
}

#[reducer]
pub fn mark_logs_seen(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if ctx.db.player().identity().find(sender).is_none() {
        return Err("Player not found".to_string());
    }

    // Find the highest log_id for this player
    let max_log_id = ctx.db.game_log().player_id().filter(sender)
        .map(|l| l.log_id)
        .max()
        .unwrap_or(0);

    update_private(ctx, sender, |pp| pp.last_seen_log_id = max_log_id);
    Ok(())
}

/// Set the caller's log subscription preferences.
///
/// `disabled_types` is a comma-separated list of `log_type` values to unsubscribe
/// from. Pass an empty string to subscribe to everything.
#[reducer]
pub fn set_log_preferences(ctx: &ReducerContext, disabled_types: String) -> Result<(), String> {
    let id = acting_identity(ctx);
    if let Some(existing) = ctx.db.log_preference().identity().find(id) {
        ctx.db.log_preference().identity().update(LogPreference {
            disabled_types,
            ..existing
        });
    } else {
        ctx.db.log_preference().insert(LogPreference {
            identity: id,
            disabled_types,
        });
    }
    Ok(())
}

#[reducer]
pub fn send_chat_message(ctx: &ReducerContext, content: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    if player.eliminated {
        return Err("Eliminated players cannot chat".to_string());
    }

    let trimmed = content.trim().to_string();
    if trimmed.is_empty() {
        return Err("Message cannot be empty".to_string());
    }
    if trimmed.len() > MAX_CHAT_MESSAGE_LENGTH {
        return Err(format!("Message too long (max {} characters)", MAX_CHAT_MESSAGE_LENGTH));
    }

    let sender_name = if player.username.is_empty() { "Guest".to_string() } else { player.username.clone() };

    let inserted = ctx.db.chat_message().insert(ChatMessage {
        message_id: 0,
        sender_identity: sender,
        sender_name,
        content: trimmed,
        timestamp: ctx.timestamp,
    });

    // Track the newest message for the unread dot, so clients need not hold the backlog.
    // Only the insert updates this: the prune below removes the OLDEST rows, which can
    // never be the newest one.
    let head = ChatHead {
        id: CHAT_HEAD_ID,
        latest_message_id: inserted.message_id,
        latest_sender: sender,
    };
    if ctx.db.chat_head().id().find(CHAT_HEAD_ID).is_some() {
        ctx.db.chat_head().id().update(head);
    } else {
        ctx.db.chat_head().insert(head);
    }

    // Prune oldest messages beyond the cap
    let mut ids: Vec<u64> = ctx.db.chat_message().iter()
        .map(|m| m.message_id)
        .collect();
    if ids.len() > MAX_CHAT_MESSAGES {
        ids.sort_unstable();
        let to_remove = ids.len() - MAX_CHAT_MESSAGES;
        for &id in &ids[..to_remove] {
            ctx.db.chat_message().message_id().delete(id);
        }
    }

    Ok(())
}

#[reducer]
pub fn mark_chat_seen(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if ctx.db.player().identity().find(sender).is_none() {
        return Err("Player not found".to_string());
    }

    let max_message_id = ctx.db.chat_message().iter()
        .map(|m| m.message_id)
        .max()
        .unwrap_or(0);

    update_private(ctx, sender, |pp| pp.last_seen_chat_id = max_message_id);
    Ok(())
}

#[reducer]
pub fn send_clan_chat_message(ctx: &ReducerContext, content: String) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if !allow_player_action(ctx, sender)? { return Ok(()); }
    let player = ctx.db.player().identity().find(sender)
        .ok_or("Player not found")?;
    if player.eliminated {
        return Err("Eliminated players cannot chat".to_string());
    }

    let membership = ctx.db.clan_member().player_id().filter(sender).next()
        .ok_or("You are not in a clan")?;
    let clan_id = membership.clan_id;

    let trimmed = content.trim().to_string();
    if trimmed.is_empty() {
        return Err("Message cannot be empty".to_string());
    }
    if trimmed.len() > MAX_CHAT_MESSAGE_LENGTH {
        return Err(format!("Message too long (max {} characters)", MAX_CHAT_MESSAGE_LENGTH));
    }

    let sender_name = if player.username.is_empty() { "Guest".to_string() } else { player.username.clone() };

    ctx.db.clan_chat_message().insert(ClanChatMessage {
        message_id: 0,
        clan_id,
        sender_identity: sender,
        sender_name,
        content: trimmed,
        timestamp: ctx.timestamp,
    });

    // Prune oldest clan messages beyond the cap
    let mut ids: Vec<u64> = ctx.db.clan_chat_message().clan_id().filter(clan_id)
        .map(|m| m.message_id)
        .collect();
    if ids.len() > MAX_CLAN_CHAT_MESSAGES {
        ids.sort_unstable();
        let to_remove = ids.len() - MAX_CLAN_CHAT_MESSAGES;
        for &id in &ids[..to_remove] {
            ctx.db.clan_chat_message().message_id().delete(id);
        }
    }

    Ok(())
}

#[reducer]
pub fn mark_clan_chat_seen(ctx: &ReducerContext) -> Result<(), String> {
    let sender = acting_identity(ctx);
    if ctx.db.player().identity().find(sender).is_none() {
        return Err("Player not found".to_string());
    }

    let membership = ctx.db.clan_member().player_id().filter(sender).next();
    let max_message_id = match membership {
        Some(m) => ctx.db.clan_chat_message().clan_id().filter(m.clan_id)
            .map(|msg| msg.message_id)
            .max()
            .unwrap_or(0),
        None => 0,
    };

    update_private(ctx, sender, |pp| pp.last_seen_clan_chat_id = max_message_id);
    Ok(())
}
