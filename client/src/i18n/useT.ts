// The React binding. The only file under src/i18n that imports React, so the rest of the
// catalogue can be loaded by client/server.ts in Node.
import { useMemo, useSyncExternalStore } from "react";

import { getLocale, getServerLocale, subscribeLocale, type Locale } from "./locale.js";
import { fmtFor, makeT, type TFunc } from "./t.js";
import type { Fmt } from "./format.js";

/**
 * The translate function for the active language. Every panel is a descendant of <App>,
 * so changing the language re-renders all of them.
 *
 * `t` is memoised per locale inside makeT, so this returns a stable reference and is safe
 * in a dependency array.
 */
export function useT(): TFunc {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getServerLocale);
  return useMemo(() => makeT(locale), [locale]);
}

/** The formatter, for components that format numbers without naming a key. */
export function useFmt(): Fmt {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getServerLocale);
  return useMemo(() => fmtFor(locale), [locale]);
}

/** The active language, for a picker or an aria-label. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getServerLocale);
}
