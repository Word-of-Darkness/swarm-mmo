import type { CSSProperties } from "react";

/**
 * Horizontal placement for the toast, the rate-limit notice, and the connection notice.
 *
 * On a wide screen they are centred and capped, which keeps them clear of the map controls
 * in the bottom-right corner. That cap cannot be widened on a phone: centred, anything wide
 * enough to be worth reading runs under the controls column. So a phone anchors them to
 * both margins instead, ending short of the column, which is wider than the centred version
 * could ever be. `bottom` is the caller's, since the notices stack.
 */
export function bottomNoticeSlot(phone: boolean): CSSProperties {
  if (!phone) {
    return { left: "50%", transform: "translateX(-50%)", maxWidth: "calc(100vw - 160px)" };
  }
  return {
    left: "calc(16px + env(safe-area-inset-left))",
    // 52px control button + its 16px margin + a 16px gap.
    right: "calc(84px + env(safe-area-inset-right))",
    textAlign: "center",
  };
}
