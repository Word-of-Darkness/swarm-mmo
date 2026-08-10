// Resolving a catalogue key to a string.
//
// No React import and no window access: client/server.ts loads this in Node to render push
// notifications from the same catalogue the panel renders them from.
import { en } from "./en.js";
import { makeFmt, type AgoWords, type Fmt } from "./format.js";
import { DEFAULT_LOCALE, type Locale } from "./locale.js";
import type { Catalog, Key } from "./types.js";

/**
 * Vite defines import.meta.env in the browser bundle; Node, which loads this module to
 * render push notifications, does not. Read defensively rather than declared, so this file
 * type-checks under both the app and the server tsconfig.
 */
const IS_DEV = (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;

/** Every published locale's catalogue. A new locale is added here and to LOCALES. */
const CATALOGS: Record<Locale, Catalog> = { en };

/**
 * The arguments a key takes, read off the English entry. A plain-string entry takes none,
 * and a function entry takes everything after the Fmt.
 *
 * This is what makes `t("log.incoming", name)` fail to compile when the entry wants a
 * count as well.
 */
export type Args<K extends Key> = (typeof en)[K] extends (f: Fmt, ...args: infer A) => string
  ? A
  : [];

export type TFunc = <K extends Key>(key: K, ...args: Args<K>) => string;

/** Whether a string names a catalogue entry. For keys arriving over the wire. */
export function hasKey(key: string): key is Key {
  return Object.prototype.hasOwnProperty.call(en, key);
}

const cache = new Map<Locale, TFunc>();

export function makeT(locale: Locale): TFunc {
  const cached = cache.get(locale);
  // Memoised so `t` is referentially stable and safe in a dependency array.
  if (cached) return cached;

  const catalog = CATALOGS[locale] ?? en;
  const words: AgoWords = {
    justNow: catalog["time.justNow"],
    minutes: catalog["time.minutesAgo"],
    hours: catalog["time.hoursAgo"],
    days: catalog["time.daysAgo"],
  };
  const fmt = makeFmt(locale, words);

  const t = (<K extends Key>(key: K, ...args: Args<K>): string => {
    const entry = catalog[key] ?? en[key];
    if (entry === undefined) {
      // Unreachable through the type system, but reachable from data: an event-log row
      // written by a newer server module can name a key this bundle does not have. Echo
      // the key rather than throwing - this runs inside a list render and inside the draw
      // loop, and a throw there takes the frame with it.
      if (IS_DEV) console.error(`[i18n] missing key: ${String(key)}`);
      return String(key);
    }
    if (typeof entry === "string") return entry;
    return (entry as (f: Fmt, ...a: unknown[]) => string)(fmt, ...args);
  }) as TFunc;

  cache.set(locale, t);
  return t;
}

/** The formatter for a locale, for callers that need it without a key. */
export function fmtFor(locale: Locale): Fmt {
  const catalog = CATALOGS[locale] ?? en;
  return makeFmt(locale, {
    justNow: catalog["time.justNow"],
    minutes: catalog["time.minutesAgo"],
    hours: catalog["time.hoursAgo"],
    days: catalog["time.daysAgo"],
  });
}

/** The default-locale `t`, for modules with no access to the store. */
export const tDefault: TFunc = makeT(DEFAULT_LOCALE);

/** Test seam: makeT memoises per locale. */
export function clearTCache(): void {
  cache.clear();
}
