import { useEffect, useRef, useState } from "react";
import { connectionNoticeDelay, type ConnectPhase } from "./db";
import { connectionNotice, type ConnectionNotice } from "./connectionNotice";

/**
 * What the in-game connection banner should say, if anything.
 *
 * Sibling to `useActionLockout`, and the same idea: a hook whose only job is to explain why
 * the player's actions stopped landing, recomputed from external state rather than mirroring
 * a prop — `useActionLockout` recomputes off a DB row and a clock; this recomputes off the
 * connect phase, `navigator.onLine`, and a clock. `useActionLockout` is the right *pattern*
 * but the wrong *place* for the state itself: it keys off a DB row, and connection state
 * cannot be a DB row because the DB is exactly what is unreachable.
 *
 * One effect, one `recompute`, so the four things that can change the notice — the phase,
 * `online`/`offline`, the delay elapsing, and a hidden tab becoming visible again — all
 * funnel through the same read of `notReadySinceRef` and `onlineRef` instead of four
 * versions of the same rule.
 */
export function useConnectionNotice(phase: ConnectPhase): ConnectionNotice {
  const [notice, setNotice] = useState<ConnectionNotice>("ok");
  // When the phase left `ready`, or null while it hasn't. A ref, not state: it must
  // survive intermediate phase changes during one outage (`connecting` -> `offline` ->
  // `connecting` -> ...) without resetting the clock, which re-running this effect on
  // every `phase` change would otherwise do.
  const notReadySinceRef = useRef<number | null>(null);
  const onlineRef = useRef(typeof navigator === "undefined" ? true : navigator.onLine);

  useEffect(() => {
    const recompute = () => {
      const since = notReadySinceRef.current;
      const elapsed = since === null ? 0 : Date.now() - since;
      setNotice(connectionNotice(phase, onlineRef.current, elapsed, connectionNoticeDelay()));
    };

    if (phase === "ready") {
      notReadySinceRef.current = null;
    } else if (notReadySinceRef.current === null) {
      notReadySinceRef.current = Date.now();
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    const armTimer = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const since = notReadySinceRef.current;
      if (since === null) return;
      const delay = connectionNoticeDelay();
      const elapsed = Date.now() - since;
      if (elapsed >= delay) return;
      timer = setTimeout(recompute, delay - elapsed);
    };

    const onOnline = () => {
      onlineRef.current = true;
      recompute();
    };
    const onOffline = () => {
      onlineRef.current = false;
      recompute();
    };
    // Restart the grace period on becoming visible, rather than judging a phase that has
    // been `offline` the whole time the tab was hidden by however long that hide lasted.
    // Background `setTimeout` is throttled, and a socket the OS killed while nobody was
    // looking deserves the same hysteresis as any other flap.
    const onVisible = () => {
      if (document.hidden || phase === "ready") return;
      notReadySinceRef.current = Date.now();
      recompute();
      armTimer();
    };

    recompute();
    armTimer();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [phase]);

  return notice;
}
