// Cloudflare Turnstile, driving the browser check the module enforces via
// `require_attested`. Deliberately free of React: the game connects and spawns from
// `db.ts`/`App.tsx` long before any component tree exists, and the refresh timer has to
// outlive whatever is on screen.
//
// The widget is invisible in the common case. It is rendered once, off-screen, and
// executed on demand; a player only ever sees a challenge if Cloudflare decides this
// browser needs one.

const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const CONTAINER_ID = "turnstile-container";

/** Re-solve this long before the pass runs out, so a slow challenge never races expiry. */
const REFRESH_LEAD_MS = 5 * 60 * 1000;
/** Backoff bounds for a failed solve, mirroring the connect backoff in db.ts. */
const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 30_000;

/**
 * Test hooks are a scripting API, so they fold away in a production build exactly as the
 * ones in db.ts do. `window.__testTurnstile` lets Playwright drive the gate without
 * reaching Cloudflare at all: "off" resolves every solve without loading the script,
 * and any other string is posted as the token for a local siteverify stub to accept.
 */
const TEST_HOOKS = import.meta.env.DEV || import.meta.env.VITE_E2E === "1";

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  execute(id: string): void;
  reset(id: string): void;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    onloadTurnstileCallback?: () => void;
  }
}

/** Null until `/api/attest/config` answers; false when the feature is switched off. */
let config: { siteKey: string; ttlMs: number } | null = null;
let configFetched = false;
let widgetId: string | null = null;
let scriptPromise: Promise<void> | null = null;
let inFlight: Promise<boolean> | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let consecutiveFailures = 0;
let currentIdentity = "";
/** Which identity the live widget's `cData` was rendered with. See `solve`. */
let renderedForIdentity = "";

function testOverride(): string | null {
  if (!TEST_HOOKS || typeof window === "undefined") return null;
  const v = (window as unknown as { __testTurnstile?: string }).__testTurnstile;
  return typeof v === "string" ? v : null;
}

/**
 * When to re-solve, given when the current pass runs out.
 *
 * Pure and exported for tests. Clamped at both ends: never negative (an already-expired
 * pass re-solves now), and never further out than the TTL itself, so a server clock ahead
 * of ours cannot park the timer days away.
 */
export function nextRefreshDelay(expiresAtMs: number, nowMs: number, ttlMs: number): number {
  const target = expiresAtMs - REFRESH_LEAD_MS - nowMs;
  return Math.max(0, Math.min(target, ttlMs));
}

/** Backoff for a failed solve. Pure and exported for tests. */
export function retryDelay(failures: number): number {
  return Math.min(RETRY_BASE_MS * 2 ** Math.max(0, failures - 1), RETRY_MAX_MS);
}

async function loadConfig(): Promise<{ siteKey: string; ttlMs: number } | null> {
  if (configFetched) return config;
  configFetched = true;
  try {
    const res = await fetch("/api/attest/config");
    if (!res.ok) return null;
    const body = await res.json();
    // `enabled: false` is the ordinary answer from a deployment with no secret configured,
    // and from local dev. Nothing to render and nothing to retry.
    if (!body?.enabled || !body?.siteKey) return null;
    config = { siteKey: body.siteKey, ttlMs: Number(body.ttlMs) || 30 * 60 * 1000 };
    return config;
  } catch {
    return null;
  }
}

function loadScript(): Promise<void> {
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    if (window.turnstile) {
      resolve();
      return;
    }
    const s = document.createElement("script");
    s.src = TURNSTILE_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Turnstile script failed to load"));
    document.head.appendChild(s);
  });
  return scriptPromise;
}

function container(): HTMLElement {
  let el = document.getElementById(CONTAINER_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = CONTAINER_ID;
    // Off-screen rather than display:none — Turnstile refuses to run in a container it
    // considers hidden, and the page itself never scrolls (index.html pins overflow).
    el.style.position = "fixed";
    el.style.bottom = "0";
    el.style.left = "-9999px";
    el.style.width = "300px";
    el.style.height = "65px";
    document.body.appendChild(el);
  }
  return el;
}

/**
 * Solve once and record the result against `identity`.
 *
 * Single-flight: concurrent callers join the same solve rather than racing two challenges
 * through one widget. Resolves false when the check is switched off or could not be
 * completed; callers decide whether that is fatal.
 */
export function attest(identity?: string): Promise<boolean> {
  if (identity) currentIdentity = identity;
  if (inFlight) return inFlight;
  inFlight = runAttest().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function runAttest(): Promise<boolean> {
  const cfg = await loadConfig();
  if (!cfg) return false;
  if (!currentIdentity) return false;

  const override = testOverride();
  if (override === "off") return true;

  let token: string;
  if (override !== null) {
    token = override;
  } else {
    try {
      token = await solve(cfg.siteKey);
    } catch (err) {
      console.error("Turnstile challenge failed:", err);
      return false;
    }
  }

  try {
    const res = await fetch("/api/attest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: currentIdentity, token }),
    });
    if (!res.ok) {
      // Say why. The server returns a machine-readable `reason` naming which check failed,
      // and without printing it a rejected attestation is a silent 403 in the network tab.
      const detail = await res.json().catch(() => null);
      console.error(
        `Browser check rejected (${res.status})${detail?.reason ? `: ${detail.reason}` : ""}`,
      );
      return false;
    }
    const body = await res.json();
    if (body?.expiresAt) scheduleRefresh(Number(body.expiresAt), cfg.ttlMs);
    return true;
  } catch (err) {
    console.error("Attestation request failed:", err);
    return false;
  }
}

function solve(siteKey: string): Promise<string> {
  return loadScript().then(
    () =>
      new Promise<string>((resolve, reject) => {
        const api = window.turnstile;
        if (!api) {
          reject(new Error("Turnstile unavailable"));
          return;
        }
        let settled = false;
        const done = (fn: () => void) => {
          if (settled) return;
          settled = true;
          fn();
        };

        // `cData` is fixed at render time, but the identity is not: db.ts reconnects to
        // resolve a device alias onto its account's primary identity, and `startAttestation`
        // then runs again with a different one. Reusing the widget across that change would
        // send the server a token bound to the OLD identity while claiming the new one,
        // which the cdata check refuses — correctly, and permanently, until the page is
        // reloaded. So a changed identity means a new widget.
        if (widgetId !== null && renderedForIdentity !== currentIdentity) {
          try {
            api.remove(widgetId);
          } catch {
            /* already gone */
          }
          widgetId = null;
        }

        if (widgetId === null) {
          renderedForIdentity = currentIdentity;
          widgetId = api.render(container(), {
            sitekey: siteKey,
            // Invisible until Cloudflare decides otherwise, and only executed when we ask.
            execution: "execute",
            appearance: "interaction-only",
            // Both are verified server-side. `cData` binds this solve to one account.
            action: "play",
            cData: currentIdentity,
            callback: (t: string) => done(() => resolve(t)),
            "error-callback": () => done(() => reject(new Error("Turnstile error"))),
            "timeout-callback": () => done(() => reject(new Error("Turnstile timeout"))),
          });
        } else {
          // A token is single-use, so the widget must be reset before it will mint another.
          api.reset(widgetId);
        }
        api.execute(widgetId);
      }),
  );
}

function scheduleRefresh(expiresAtMs: number, ttlMs: number): void {
  if (refreshTimer) clearTimeout(refreshTimer);
  consecutiveFailures = 0;
  refreshTimer = setTimeout(() => {
    void refreshLoop(ttlMs);
  }, nextRefreshDelay(expiresAtMs, Date.now(), ttlMs));
}

async function refreshLoop(ttlMs: number): Promise<void> {
  const ok = await attest();
  if (ok) return;
  // `attest` only schedules the next refresh on success, so a failure re-arms here.
  consecutiveFailures += 1;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    void refreshLoop(ttlMs);
  }, retryDelay(consecutiveFailures));
}

/**
 * Begin attesting for `identity` and keep the pass fresh.
 *
 * Called once the connection has resolved which account this device acts as. Re-solves on
 * an expiry-aware timer and when the tab becomes visible again — never on a fixed interval,
 * which browsers throttle in hidden tabs and which would wake phones for nothing.
 */
export function startAttestation(identity: string): void {
  currentIdentity = identity;
  void attest(identity);
  if (typeof document !== "undefined" && !visibilityBound) {
    visibilityBound = true;
    document.addEventListener("visibilitychange", onVisible);
  }
}

let visibilityBound = false;

function onVisible(): void {
  // A hidden tab's timer may have been throttled past expiry, so re-solve on return.
  if (document.visibilityState === "visible" && currentIdentity) void attest();
}

/** Tear down the widget and its timer. Used by the e2e cleanup hook in db.ts. */
export function stopAttestation(): void {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  if (widgetId !== null && window.turnstile) {
    try {
      window.turnstile.remove(widgetId);
    } catch {
      /* widget already gone */
    }
  }
  widgetId = null;
  currentIdentity = "";
  consecutiveFailures = 0;
}

/** The refusal code the module returns; the client re-solves and retries once on it. */
export const HUMAN_CHECK_ERROR = "human_check_required";

/** Fired when a re-solve could not rescue a refused action, so the UI can say so. */
export const HUMAN_CHECK_EVENT = "swarm:human-check-failed";

/** Whether a rejected reducer promise was refused for a missing browser check. */
export function isHumanCheckError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes(HUMAN_CHECK_ERROR);
}

/**
 * Catch gated reducer refusals globally.
 *
 * Every gameplay reducer call in the client is fire-and-forget — around twenty-five sites
 * across GameCanvas, attackControls, ChatPanel, ClanPanel and the panels — and none of them
 * has a `.catch`. Before this, a refusal was swallowed and the action simply appeared not
 * to happen. Handling it here rather than at each call site covers all of them at once and
 * cannot be missed by a reducer added later.
 *
 * The recovery is a re-solve, not a replay: we do not know what the caller was trying to
 * do, and silently repeating a launch would be worse than not. A successful re-solve means
 * the player's next attempt lands; a failed one raises `HUMAN_CHECK_EVENT` so the UI can
 * explain why nothing is working, which is the case that actually needs saying (a script
 * blocker or a Cloudflare outage, not a lapsed timer).
 */
export function installHumanCheckHandler(): void {
  if (typeof window === "undefined" || rejectionBound) return;
  rejectionBound = true;
  window.addEventListener("unhandledrejection", (ev) => {
    if (!isHumanCheckError(ev.reason)) return;
    // Ours to deal with; keep it out of the console as an uncaught error.
    ev.preventDefault();
    void attest().then((ok) => {
      if (!ok) window.dispatchEvent(new CustomEvent(HUMAN_CHECK_EVENT));
    });
  });
}

let rejectionBound = false;
