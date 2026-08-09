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
//! generated fixture in shared/launch-spec.json.

use crate::{
    apply_cross_galaxy_loss, min_payload_for, superprobe_cost_at_conversion,
    tiered_threshold_floor, ATTACK_AUTOMATION_THRESHOLD_MAX, ATTACK_AUTOMATION_THRESHOLD_MIN,
    MEGAPROBE_COST, SUPERPROBE_COST, TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX,
    TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN,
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
pub(crate) fn payload_floor(
    kind: LaunchKind,
    near_friendly_sun: bool,
    conversion_level: u32,
    cross_galaxy: bool,
) -> u32 {
    min_payload_for(unit_cost(kind, near_friendly_sun, conversion_level), cross_galaxy)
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
pub(crate) fn relay_threshold_range(kind: LaunchKind, cross_galaxy: bool) -> (u32, u32) {
    match kind {
        LaunchKind::PlanetPlanet => (
            ATTACK_AUTOMATION_THRESHOLD_MIN,
            ATTACK_AUTOMATION_THRESHOLD_MAX,
        ),
        LaunchKind::SunSun => (
            // A sun→sun relay takes no threshold from the player; the setter stores
            // `relay_stored_threshold` itself. The range is stated anyway so the column
            // is always in bounds and the preview has something to compare against.
            TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN,
            TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX,
        ),
        LaunchKind::PlanetSun | LaunchKind::SunBlackHole => (
            tiered_threshold_floor(base_unit_cost(kind), cross_galaxy),
            TIERED_ATTACK_AUTOMATION_THRESHOLD_MAX,
        ),
    }
}

/// The threshold value the setter actually WRITES. A sun→sun relay fires as soon as its
/// garrison is non-empty, so it ignores what was requested and stores the tiered floor to
/// keep the column in range; every other pairing stores the request.
pub(crate) fn relay_stored_threshold(kind: LaunchKind, requested: u32) -> u32 {
    match kind {
        LaunchKind::SunSun => TIERED_ATTACK_AUTOMATION_THRESHOLD_MIN,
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
    cross_galaxy: bool,
    probes: u32,
) -> u32 {
    let cost = unit_cost(kind, near_friendly_sun, conversion_level).max(1);
    apply_cross_galaxy_loss(probes, cross_galaxy) / cost
}
