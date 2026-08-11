// Which drops and clicks actually do something. The canvas decides this twice — once
// when it draws the preview under the cursor, once when the pointer is released — so
// both paths read the rules from here. A preview that disagrees with the release is
// worse than no preview at all.
import { ATTACK, type AttackDescriptor, type SourceKind } from "./attackControls";
import { MAX_LEVEL, upgradeCost } from "./constants";

export type BodyKind = "planet" | "sun" | "blackhole";

export interface DropVerdict {
  /** Whether releasing here launches (or opens the attack menu). */
  ok: boolean;
  /** Why nothing happens, for the notice drawn at the release point. Empty when the
   *  drop is fine, and empty for a release over empty space or back onto the source:
   *  those are how a player cancels, and a cancel needs no explanation. */
  reason: string;
}

const OK: DropVerdict = { ok: true, reason: "" };
const CANCEL: DropVerdict = { ok: false, reason: "" };

/**
 * The outcome of dropping a drag-launch from one body onto another. `isSource` marks a
 * release back on the body the drag started from.
 */
export function dropVerdict(
  sourceKind: SourceKind,
  target: { kind: BodyKind; isSource: boolean } | null,
): DropVerdict {
  if (!target || target.isSource) return CANCEL;
  if (sourceKind === "planet") {
    if (target.kind === "blackhole") {
      return { ok: false, reason: "Planets cannot reach a black hole. Send from a sun." };
    }
    return OK;
  }
  if (target.kind === "planet") {
    return { ok: false, reason: "Sun swarms only reach suns and black holes." };
  }
  return OK;
}

/**
 * Whether clicking a body sends the whole multi-selection at it.
 *
 * The rules mirror what the click handlers actually do, quirks included: a body of your
 * own opens its own radial menu instead (that menu is how the selection is extended),
 * and a neutral sun is not a click target at all, because only owned suns are recorded
 * for click detection. Both are still reachable by drag.
 */
export function groupTargetAllowed(
  selectionKind: SourceKind,
  target: { kind: BodyKind; owned: boolean; ownedByMe: boolean },
): boolean {
  if (target.ownedByMe && target.kind === "sun") return false;
  if (selectionKind === "sun") {
    if (target.kind === "blackhole") return true;
    return target.kind === "sun" && target.owned;
  }
  if (target.kind === "planet") return true;
  return target.kind === "sun" && target.owned;
}

/** The attack descriptor for a source/target pair, or null when there is no such attack. */
export function attackDescriptorFor(
  sourceKind: SourceKind,
  targetKind: BodyKind,
): AttackDescriptor | null {
  if (sourceKind === "planet") {
    if (targetKind === "planet") return ATTACK.planetPlanet;
    if (targetKind === "sun") return ATTACK.planetSun;
    return null;
  }
  if (targetKind === "sun") return ATTACK.sunSun;
  if (targetKind === "blackhole") return ATTACK.sunBlackHole;
  return null;
}

/**
 * Which upgrade controls a click on your own planet offers, and whether Upgrade is live.
 *
 * A meteorite gets neither control. The server refuses both `upgrade_planet` and
 * `set_upgrade_automation` on one, so the ring closes up around Close and Select instead of
 * carrying two dead buttons and a line explaining them. Every other planet gets both, with
 * Upgrade dead at max level or while the probes are short.
 */
export function planetMenuControls(opts: {
  meteorite: boolean;
  level: number;
  probes: number;
}): { showUpgrade: boolean; canUpgrade: boolean } {
  const isMax = opts.level >= MAX_LEVEL;
  return {
    showUpgrade: !opts.meteorite,
    canUpgrade: !opts.meteorite && !isMax && opts.probes >= upgradeCost(opts.level),
  };
}
