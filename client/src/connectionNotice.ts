// The rule behind the in-game connection banner, split out from `useConnectionNotice.ts` so
// it has no runtime dependency on `db.ts` — that module pulls in FingerprintJS and the
// generated bindings at module scope, and this file's tests run in plain Node (no jsdom).
import type { ConnectPhase } from "./db.js";

export type ConnectionNotice = "ok" | "reconnecting" | "offline";

/**
 * What the banner should say, given how long the phase has been off `ready`.
 *
 * `notReadyForMs < delayMs` is the blip rule: a socket flap that resolves within the delay
 * never shows anything, so a 300ms hiccup does not flash a banner at the player. Once past
 * the delay, `online` (a `navigator.onLine` fact, not a second connection-state channel)
 * only picks the wording — both cases already mean "nothing you send is landing".
 */
export function connectionNotice(
  phase: ConnectPhase,
  online: boolean,
  notReadyForMs: number,
  delayMs: number,
): ConnectionNotice {
  if (phase === "ready") return "ok";
  if (notReadyForMs < delayMs) return "ok";
  return online ? "reconnecting" : "offline";
}
