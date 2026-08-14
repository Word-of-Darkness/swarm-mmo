//! The four attack pairings, and every rule that differs between them.
//!
//! A launch has a source tier and a target tier, and almost everything about it follows
//! from that pair: what one arriving unit costs, the smallest payload worth sending, the
//! threshold range an automation may be set to, whether a body could aim at itself.
//! Those rules used to be written out once per consumer — the launch reducer, the
//! Command Center's preview, the client's mirror of that preview, the client's radial
//! menu and its drag-to-launch quick send — which is five hand-written restatements of
//! one rule, and they drifted: the preview kept charging the undiscounted
//! `SUPERPROBE_COST` after `launch_swarm_at_sun` started honouring the Conversion tech,
//! so the Command Center reported sends as "skipped" that the drag path performed.
//!
//! Everything here is pure and takes no `ReducerContext`. That is what lets the Command
//! Center's `action_outcome` — which must stay pure so the TypeScript client can mirror
//! it for a live count — reach the same numbers the reducers gate on: the caller resolves
//! the two context-dependent inputs (friendly-sun proximity and the owner's Conversion
//! level) and passes them in.
//!
//! Mirrored client-side as client/src/launchSpec.ts, and pinned against it by the
//! generated fixture in shared/fixtures/launch-spec.json.

use crate::{
    apply_cross_galaxy_loss, min_payload_for, superprobe_cost_at_conversion,
    tiered_threshold_floor, ATTACK_AUTOMATION_THRESHOLD_MAX, ATTACK_AUTOMATION_THRESHOLD_MIN,
    MEGAPROBE_COST, SUN_ATTACK_AUTO_THRESHOLD, SUPERPROBE_COST,
    TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX,
};

/// Which (source, target) pairing a launch or automation belongs to.
///
/// The server twin of `AttackDescriptor` in client/src/attackControls.ts — its four `key`
/// strings are exactly these variants. Every rule below matches exhaustively on it, so a
/// fifth pairing is a compile error in each rule rather than a wildcard arm that quietly
/// returns a plausible number.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum LaunchKind {
    PlanetPlanet,
    PlanetSun,
    SunSun,
    SunBlackHole,
}

impl LaunchKind {
    /// The wire/fixture name, matching `AttackDescriptor.key` client-side.
    pub(crate) fn name(self) -> &'static str {
        match self {
            LaunchKind::PlanetPlanet => "planet->planet",
            LaunchKind::PlanetSun => "planet->sun",
            LaunchKind::SunSun => "sun->sun",
            LaunchKind::SunBlackHole => "sun->blackhole",
        }
    }

    /// Every variant, for the fixture generator and the coverage tests.
    pub(crate) const ALL: [LaunchKind; 4] = [
        LaunchKind::PlanetPlanet,
        LaunchKind::PlanetSun,
        LaunchKind::SunSun,
        LaunchKind::SunBlackHole,
    ];
}

/// Units one ARRIVING unit costs before any discount. Same-tier pairings convert nothing,
/// so one unit costs one; the two tier-up pairings convert 100:1.
pub(crate) fn base_unit_cost(kind: LaunchKind) -> u32 {
    match kind {
        LaunchKind::PlanetPlanet | LaunchKind::SunSun => 1,
        LaunchKind::PlanetSun => SUPERPROBE_COST,
        LaunchKind::SunBlackHole => MEGAPROBE_COST,
    }
}

/// What one arriving unit costs a source with this friendly-sun proximity and Conversion
/// level. Only `PlanetSun` is discountable — the Conversion tech (0.5% per level, and
/// only inside a friendly sun's radius) prices super-probes and nothing else — so every
/// other pairing ignores both inputs.
///
/// Read by `superprobe_conversion_cost` (and so by `launch_swarm_at_sun` and the arrival
/// conversion) and by `planet_facts` when it prices the Command Center's preview floor,
/// which is what keeps the launcher and the preview on one number.
pub(crate) fn unit_cost(kind: LaunchKind, near_friendly_sun: bool, conversion_level: u32) -> u32 {
    match kind {
        LaunchKind::PlanetSun if near_friendly_sun => {
            superprobe_cost_at_conversion(conversion_level)
        }
        _ => base_unit_cost(kind),
    }
}

/// The smallest payload a launch of `kind` is accepted at: enough that one unit survives
/// the border toll and then converts. THE floor — every launch path gates on this, and
/// `BodyFacts.payload_floor` carries the result to the preview.
///
/// `loss_pct` is the target galaxy's border toll, 0 for a launch that stays inside one
/// galaxy (see `border_toll`). `None` at 100: nothing arrives from that launch at any
/// payload, so there is no floor and the launch is refused outright.
pub(crate) fn payload_floor(
    kind: LaunchKind,
    near_friendly_sun: bool,
    conversion_level: u32,
    loss_pct: u32,
) -> Option<u32> {
    min_payload_for(unit_cost(kind, near_friendly_sun, conversion_level), loss_pct)
}

/// The inclusive threshold range the automation setter for `kind` accepts.
///
/// Deliberately UNDISCOUNTED, unlike `payload_floor`: a relay fires for as long as it is
/// set, so a floor priced at today's Conversion discount would keep firing after the sun
/// that granted it changed hands, burning the source's whole output on a timer. That
/// asymmetry is the reason this is a separate function and not a wrapper over
/// `payload_floor`.
///
/// A planet→planet relay converts nothing, so it keeps the non-tiered range.
///
/// `None` for a target galaxy at 100% toll. A relay is a standing order, so the range has
/// to be able to say "there is no threshold that would work here" rather than name one:
/// the setters refuse it, and the firing paths hold their garrison instead of burning it
/// against a border nothing crosses.
pub(crate) fn relay_threshold_range(kind: LaunchKind, loss_pct: u32) -> Option<(u32, u32)> {
    Some(match kind {
        // A planet→planet relay converts nothing, but it still has to cross the border, so
        // an unreachable target rules it out like any other pairing.
        LaunchKind::PlanetPlanet => {
            payload_floor(kind, false, 0, loss_pct)?;
            (
                ATTACK_AUTOMATION_THRESHOLD_MIN,
                ATTACK_AUTOMATION_THRESHOLD_MAX,
            )
        }
        LaunchKind::SunSun => (
            // A sun→sun relay takes no threshold from the player: it fires as soon as its
            // garrison is worth sending, which is one super-probe within a galaxy and
            // whatever survives the border across one. That single value is the floor AND
            // what the setter stores (see `relay_stored_threshold`), so the column reads as
            // the number the relay is actually waiting for. It used to state the tiered
            // range here and store its 100 while firing at 1.
            SUN_ATTACK_AUTO_THRESHOLD.max(payload_floor(kind, false, 0, loss_pct)?),
            // The ceiling stays the tiered one. Nothing validates a sun→sun request against
            // it — there is no request — but a degenerate single-value range would give the
            // threshold dial a zero-width log scale if the pairing ever became configurable.
            TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX,
        ),
        LaunchKind::PlanetSun | LaunchKind::SunBlackHole => (
            tiered_threshold_floor(base_unit_cost(kind), loss_pct)?,
            TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX,
        ),
    })
}

/// The threshold value the setter actually WRITES, and so the number the relay fires at.
///
/// `floor` is this pairing's `relay_threshold_range(..).0`. It is passed in rather than
/// re-derived for the same reason `BodyFacts` carries a pre-computed floor: the Command
/// Center's `relay_outcome` has no cross-galaxy flag to derive one from, and a second
/// derivation is a second thing to drift.
///
/// A sun→sun relay ignores `requested` — the player never picks one — and stores its floor,
/// which is what it fires at. Every other pairing stores the request, already validated
/// against the range by its setter.
pub(crate) fn relay_stored_threshold(kind: LaunchKind, requested: u32, floor: u32) -> u32 {
    match kind {
        LaunchKind::SunSun => floor,
        _ => requested,
    }
}

/// Whether an automation of `kind` aims at the tier above its source — a planet at a sun,
/// or a sun at a black hole. Mirrors how the automation row is written: a planet relay
/// sets `target_sun_id`, a sun relay sets `target_black_hole`.
pub(crate) fn relay_targets_upper_tier(kind: LaunchKind) -> bool {
    match kind {
        LaunchKind::PlanetPlanet | LaunchKind::SunSun => false,
        LaunchKind::PlanetSun | LaunchKind::SunBlackHole => true,
    }
}

/// Whether source and target are the same tier, so the two ids come from one table and a
/// body could aim at itself. The tier-up pairings draw from disjoint id spaces, where an
/// equal id means two different bodies.
pub(crate) fn same_tier(kind: LaunchKind) -> bool {
    match kind {
        LaunchKind::PlanetPlanet | LaunchKind::SunSun => true,
        LaunchKind::PlanetSun | LaunchKind::SunBlackHole => false,
    }
}

/// The units that actually arrive from a payload of `probes`, for a preview. The border
/// toll first, then the conversion, in that order — the same order the server applies
/// them at launch and on arrival.
pub(crate) fn arriving_units(
    kind: LaunchKind,
    near_friendly_sun: bool,
    conversion_level: u32,
    loss_pct: u32,
    probes: u32,
) -> u32 {
    let cost = unit_cost(kind, near_friendly_sun, conversion_level).max(1);
    apply_cross_galaxy_loss(probes, loss_pct) / cost
}

/// The payload one source must pay for `required` units to arrive: the inverse of
/// `arriving_units`, which takes the border toll first and then converts.
///
/// Both steps floor, so the closed form can land a unit short at the rounding boundary.
/// The candidate is therefore corrected by walking, which keeps this honest without
/// restating the toll arithmetic. `unit_cost` is the source's own discounted cost.
///
/// `None` when no payload up to `max` gets there, and at a 100% toll, where nothing does.
///
/// Mirrored client-side as `payloadToDeliver` in client/src/launchSpec.ts.
pub(crate) fn payload_to_deliver(
    required: u32,
    unit_cost: u32,
    loss_pct: u32,
    max: u32,
) -> Option<u32> {
    if required == 0 || loss_pct >= crate::balance::UNREACHABLE_LOSS_PCT {
        return None;
    }
    let cost = unit_cost.max(1);
    let arriving = |probes: u32| apply_cross_galaxy_loss(probes, loss_pct) / cost;
    // Closed-form start, then correct: the toll is an integer division, so `required ·
    // cost` scaled by the surviving fraction can sit one probe below the boundary.
    let surviving = (100 - loss_pct) as u64;
    let start = (required as u64 * cost as u64 * 100).div_ceil(surviving).max(1);
    if start > max as u64 {
        return None;
    }
    let mut probes = start as u32;
    while arriving(probes) < required {
        if probes >= max {
            return None;
        }
        probes += 1;
    }
    // The closed form can also overshoot, for the same reason. Walk back to the smallest
    // payload that still delivers, so nothing is paid that does not have to be.
    while probes > 1 && arriving(probes - 1) >= required {
        probes -= 1;
    }
    Some(probes)
}

/// `probes` trimmed to what actually converts: the smallest payload that still delivers
/// everything `probes` would have delivered. The difference is the part that would have
/// been destroyed on arrival, and it stays at the source instead.
///
/// At a 0% toll this is `probes / unit_cost * unit_cost`, the whole multiples of the
/// conversion. Across a border the toll is taken first and is a percentage, so the
/// loss-free payloads are not evenly spaced and the inverse above is what finds them.
///
/// `None` when nothing arrives at all, which is the case every launch path already
/// refuses at `payload_floor`.
///
/// Mirrored client-side as `lossFreePayload` in client/src/launchSpec.ts.
pub(crate) fn loss_free_payload(probes: u32, unit_cost: u32, loss_pct: u32) -> Option<u32> {
    let cost = unit_cost.max(1);
    let arriving = apply_cross_galaxy_loss(probes, loss_pct) / cost;
    if arriving == 0 {
        return None;
    }
    payload_to_deliver(arriving, cost, loss_pct, probes)
}
