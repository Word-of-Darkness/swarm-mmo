import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

/**
 * The `window.__*` hooks in db.ts must not reach a production bundle.
 *
 * `__spacetimeDbConn` is a reducer handle authenticated as the player, so an unguarded
 * assignment turns a line pasted into DevTools into a working bot; `__testFingerprint`
 * overrides the value the one-guest-per-device cap keys on. Both shipped to players until
 * the TEST_HOOKS guard was added.
 *
 * Guarded here as source text rather than behaviour, for the same reason deploy.test.ts
 * reads the Dockerfile: nothing else catches a regression. The e2e suite runs against the
 * vite dev server, where the hooks are supposed to exist, so it passes either way; `tsc -b`
 * and `vite build` pass either way; and the bundle only differs in a file nobody diffs. A
 * hook added later without the guard would therefore ship silently.
 *
 * If db.ts stops installing hooks from module scope, delete this file rather than working
 * around it. It asserts a property of the current shape, not a law.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const DB_TS = readFileSync(resolve(HERE, "db.ts"), "utf-8");

/** The hook names this module owns. Scoped so an unrelated `__proto__` cannot fail a test. */
const OWNED = /__(testIdentity|testRawIdentity|testFingerprint|spacetimeDbConn|cleanupSpacetimeDb|pinnedSignature|hiddenDisconnectMs|hiddenViewportReleaseMs|connectionNoticeMs)\b/;

/**
 * Every `typeof window` check that gates a hook, paired with whether it also tests
 * TEST_HOOKS. A hook is "gated by" a check when it appears within the next few lines, which
 * is the shape all three sites have: the guard, then the hook.
 */
function windowGuards(): Array<{ line: string; guarded: boolean }> {
  const lines = DB_TS.split("\n");
  return lines
    .map((line, i) => ({
      line,
      gatesHook: lines.slice(i + 1, i + 4).some((next) => OWNED.test(next)),
      guarded: line.includes("TEST_HOOKS"),
    }))
    .filter((entry) => entry.line.includes("typeof window") && entry.gatesHook)
    .map(({ line, guarded }) => ({ line, guarded }));
}

describe("db.ts test hooks are development-only", () => {
  it("derives the flag from a build-time constant Vite can fold away", () => {
    // `import.meta.env.DEV` is replaced with a literal at build time, so the guarded
    // branches are eliminated rather than merely skipped at runtime.
    expect(DB_TS).toMatch(/const TEST_HOOKS = import\.meta\.env\.DEV \|\| import\.meta\.env\.VITE_E2E === "1";/);
  });

  it("guards every site that installs or honours a hook", () => {
    // The three known sites: exposeIdentitiesForTests(), the __testFingerprint override in
    // getFingerprint(), and the module-scope __cleanupSpacetimeDb assignment.
    expect(DB_TS).toMatch(/function exposeIdentitiesForTests\(\) \{\s*\n\s*if \(!TEST_HOOKS \|\| typeof window === "undefined"\) return;/);
    expect(DB_TS).toMatch(/if \(TEST_HOOKS && typeof window !== "undefined"\) \{\s*\n\s*const override = \(window as unknown as \{ __testFingerprint\?: string \}\)/);
    expect(DB_TS).toMatch(/if \(TEST_HOOKS && typeof window !== "undefined"\) \{\s*\n\s*\(window as unknown as \{ __cleanupSpacetimeDb\?: \(\) => void \}\)/);
  });

  it("tests TEST_HOOKS in every window guard that reaches a hook", () => {
    // The general form of the three assertions above, so a NEW hook block added later fails
    // here even though it matches none of those patterns. Reported as the offending source
    // lines rather than a count, so a failure says what to fix.
    const guards = windowGuards();
    expect(guards.map((g) => g.line.trim()).filter((_, i) => !guards[i].guarded)).toEqual([]);
    // Sanity check on the scan itself: if a refactor moves the hooks away from `typeof
    // window` checks, this finds nothing and would pass vacuously.
    expect(guards.length).toBeGreaterThanOrEqual(3);
  });
});
