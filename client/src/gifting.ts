// Handing a body to a clanmate: the wire discriminant, and the client's copy of the
// server's gate.
//
// Both halves are pure so they can be unit tested without a connection, the same split
// `targeting.ts` uses for the radial menu's Upgrade gate. The server re-runs the real
// check in `gift_eligibility`; this exists so the UI can hide a button rather than offer
// one that fails.
import { GIFT_KIND_BASE, GIFT_KIND_BLACK_HOLE, GIFT_KIND_PLANET, GIFT_KIND_SUN } from "./balance.generated";
import type { BodyKind } from "./targeting";

/**
 * Master switch for the whole mechanic. Server-side, `give_bodies` rejects every call
 * regardless of this constant; this just keeps the client from offering a control that
 * would fail. Flip back to `true` (and the matching `GIFTING_ENABLED` in `command.rs`)
 * to bring gifting back.
 */
export const GIFTING_ENABLED = false;

/**
 * The `kind` byte `give_bodies` takes. Kept beside the gate rather than in
 * `launchSpec.ts`: that file is about (source, target) pairings for a launch, and a gift
 * has no target body.
 */
export function giftKind(kind: BodyKind): number {
  switch (kind) {
    case "planet":
      return GIFT_KIND_PLANET;
    case "sun":
      return GIFT_KIND_SUN;
    case "blackhole":
      return GIFT_KIND_BLACK_HOLE;
    case "base":
      return GIFT_KIND_BASE;
    case "comet":
      // A comet expires within the hour and pays credits to whoever holds it then, so the
      // server has no gift kind for one and `canGive` never offers the control. Reaching
      // here means a caller invented a gift the wire cannot carry.
      throw new Error("a comet cannot be given away");
  }
}

/**
 * Whether the Give control should appear at all for this body.
 *
 * The single gate every Give control goes through, the radial menus and the selection
 * toolbar alike, which is why `GIFTING_ENABLED` is folded in here rather than repeated at
 * each call site.
 *
 * Mirrors the server's `gift_eligibility` for the one fact the client can know before a
 * recipient is picked: you must own the body. Whether the
 * recipient is a live clanmate is decided when one is chosen — `hasClanmates` only says
 * whether there is anybody to choose.
 */
export function canGive({
  isMine,
  hasClanmates,
}: {
  isMine: boolean;
  hasClanmates: boolean;
}): boolean {
  return GIFTING_ENABLED && isMine && hasClanmates;
}
