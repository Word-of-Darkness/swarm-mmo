// The English catalogue. This object is the schema: every other locale is typed against it
// (see types.ts), so a missing key is a compile error rather than an English word turning
// up in the middle of a translated panel.
//
// Deliberately not `as const`. TypeScript widens the property types to `string`, which
// makes Catalog a *shape*; with `as const` every entry would be a literal type and a
// German catalogue would be required to contain the English words.
//
// Entries are either a plain string or a function of (Fmt, ...args). Functions rather than
// "{name} sent {n} probes" templates: no interpolation syntax to parse or escape, the
// argument list is type-checked at every call site, and a translator can reorder a
// sentence freely because they are writing the whole sentence.
//
// No React import, no window access: client/server.ts loads this in Node to render push
// notifications, so it must stay free of both.
import type { Fmt } from "./format.js";

export const en = {
  // ── Nouns ──────────────────────────────────────────────────────────────────────
  // One entry per countable thing, replacing the plural ternaries that were spread
  // across GameCanvas, commandCenter and the Rust module.
  "noun.planet": (f: Fmt, n: number) => f.plural(n, "planet", "planets"),
  "noun.sun": (f: Fmt, n: number) => f.plural(n, "sun", "suns"),
  "noun.blackhole": (f: Fmt, n: number) => f.plural(n, "black hole", "black holes"),
  "noun.probe": (f: Fmt, n: number) => f.plural(n, "probe", "probes"),
  "noun.superProbe": (f: Fmt, n: number) => f.plural(n, "super-probe", "super-probes"),
  "noun.megaprobe": (f: Fmt, n: number) => f.plural(n, "megaprobe", "megaprobes"),
  "noun.credit": (f: Fmt, n: number) => f.plural(n, "credit", "credits"),
  "noun.member": (f: Fmt, n: number) => f.plural(n, "member", "members"),

  // ── Relative time ──────────────────────────────────────────────────────────────
  // The thresholds live in makeFmt and are the same everywhere; only the wording is here.
  "time.justNow": "just now",
  "time.minutesAgo": (f: Fmt, n: number) => `${f.n(n)}m ago`,
  "time.hoursAgo": (f: Fmt, n: number) => `${f.n(n)}h ago`,
  "time.daysAgo": (f: Fmt, n: number) => `${f.n(n)}d ago`,
};
