// The public surface. Components import from here; the modules behind it are split so
// that the catalogue and the resolver stay free of React and of window, which is what lets
// client/server.ts render push notifications from the same strings the panel does.
export { en } from "./en.js";
export type { Catalog, Key } from "./types.js";
export type { Fmt } from "./format.js";
export { hasKey, makeT, fmtFor, tDefault, isRenderableLocale, loadCatalog, registerCatalog, type Args, type TFunc } from "./t.js";
export { useT, useFmt, useLocale } from "./useT.js";
export {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_NAME,
  bcp47,
  getLocale,
  initLocale,
  isLocale,
  registerRenderableLocales,
  setLocale,
  sitePath,
  subscribeLocale,
  type Locale,
} from "./locale.js";
export { RIM_MAX_CHARS, LENGTH_LIMITS } from "./limits.js";
