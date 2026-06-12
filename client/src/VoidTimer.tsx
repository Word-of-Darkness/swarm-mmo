import { useEffect, useState } from "react";
import { DbConnection } from "./generated";
import { useDbChange } from "./useDbChange";
import { FONT_FAMILY, VOID_RING_COLOR, formatCountdown } from "./constants";

/**
 * Center-bottom HUD readout for the void endgame. Counts down to the void onset
 * (pre-void) and to the next circle snap (while active), reading the singleton
 * `void_state` row. Returns null when there is no void state to show.
 */
export default function VoidTimer({ conn }: { conn: DbConnection }) {
  // Re-render when the void row changes…
  useDbChange([conn.db.void_state]);
  // …and tick once a second so the countdown text stays live. Holding the current
  // time in state keeps render pure (no Date.now() in the render body).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const state = [...conn.db.void_state.iter()][0];
  if (!state) return null;

  let label: string;
  if (!state.active) {
    label = `Void in ${formatCountdown(Number(state.beginsAt.toMillis()) - now)}`;
  } else {
    const ms = Number(state.nextStepAt.toMillis()) - now;
    label = state.step === 0
      ? `Void closes in ${formatCountdown(ms)}`
      : `Circle shrinks in ${formatCountdown(ms)}`;
  }

  return (
    <div
      style={{
        position: "absolute",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 1000,
        background: "rgba(10, 10, 20, 0.92)",
        border: `1px solid ${VOID_RING_COLOR}`,
        borderRadius: 10,
        padding: "8px 18px",
        fontFamily: FONT_FAMILY,
        color: VOID_RING_COLOR,
        fontWeight: 700,
        fontSize: "0.9rem",
        letterSpacing: "0.04em",
        whiteSpace: "nowrap",
        textShadow: "0 0 12px rgba(255, 45, 45, 0.5)",
        pointerEvents: "none",
      }}
    >
      {label}
    </div>
  );
}
