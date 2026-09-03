// Which drops and clicks actually do something. The canvas decides this twice — once
// when it draws the preview under the cursor, once when the pointer is released — so
// both paths read the rules from here. A preview that disagrees with the release is
// worse than no preview at all.
import { ATTACK, type AttackDescriptor, type SourceKind } from "./attackControls";
import { MAX_LEVEL } from "./constants";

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
 * The rules mirror `dropVerdict`: a planet selection reaches any planet or sun (never a
 * black hole), a sun selection reaches any sun or a black hole (never a planet). This
 * includes your own bodies and neutral suns — the same click that opens a lone sun's or
 * planet's radial menu becomes its reinforce target once a selection is live, mirrored by
 * the click handler skipping self-targeting when the clicked body is the only one selected.
 */
export function groupTargetAllowed(selectionKind: SourceKind, target: { kind: BodyKind }): boolean {
  if (selectionKind === "sun") {
    return target.kind === "sun" || target.kind === "blackhole";
  }
  return target.kind === "planet" || target.kind === "sun";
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
  /** What the next level costs on THIS planet, Terraforming included. */
  upgradeCost: number;
}): { showUpgrade: boolean; canUpgrade: boolean } {
  const isMax = opts.level >= MAX_LEVEL;
  return {
    showUpgrade: !opts.meteorite,
    canUpgrade: !opts.meteorite && !isMax && opts.probes >= opts.upgradeCost,
  };
}

/** The drag fields `groupPreviewAnchor` needs. A structural subset of GameCanvas's
 *  internal `DragState`, kept local so this file stays free of a React-side import. */
export interface PreviewDrag {
  type: "pan" | "launch" | "selectRect";
  /** Undefined while the gesture could still turn out to be a click/tap — see DragState. */
  movedAt?: number;
  currentScreenX: number;
  currentScreenY: number;
}

/**
 * Where the group-launch preview should aim, or null to draw nothing.
 *
 * A mouse hovers a point with no drag live, so the hover position anchors it. A touch has
 * no hover — `endTouchGesture` nulls it on lift — so while a press is still a tap
 * candidate (`movedAt` undefined: the gesture has not yet crossed the click/tap slop) the
 * press point stands in for it, which is also how the preview disappears the instant a
 * touch turns into a real drag or a marquee: neither case reaches this branch.
 */
export function groupPreviewAnchor(
  hover: { x: number; y: number } | null,
  drag: PreviewDrag | null,
): { x: number; y: number } | null {
  if (!drag) return hover;
  if (drag.type !== "selectRect" && drag.movedAt === undefined) {
    return { x: drag.currentScreenX, y: drag.currentScreenY };
  }
  return null;
}
