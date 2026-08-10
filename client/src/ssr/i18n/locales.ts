// The locales the site is published in.
//
// Adding an entry to LOCALES is the switch that turns on a locale's routes, its hreflang
// alternates and its sitemap entries. It is also the only edit that is not mechanical:
// every Record<Locale, ...> below stops compiling until the new locale has an entry, and
// that compiler output is the list of what a translation has to supply.
//
// JSX-free, and free of DOM and Node globals: vite.config.ts imports this to build its dev
// proxy table, and the Playwright specs import it too.

export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];

/** English is served at the root and always has been, so its URLs carry no prefix. */
export const DEFAULT_LOCALE: Locale = "en";

/** <html lang> and the hreflang attribute. */
const HTML_LANG: Record<Locale, string> = { en: "en", de: "de" };

/** og:locale wants a territory, unlike hreflang. */
const OG_LOCALE: Record<Locale, string> = { en: "en_US", de: "de_DE" };

/**
 * The tag Intl formatting uses.
 *
 * German maps to de-CH, not de-DE: Swiss German groups thousands with an apostrophe
 * (1'000) where German German uses a dot (1.000). This is a Swiss project and that is the
 * convention it writes numbers in. Changing it is this one line, on both sides - the game
 * has the same map in src/i18n/locale.ts, and a test holds the two in step.
 */
const BCP47: Record<Locale, string> = { en: "en-US", de: "de-CH" };

/** Shown in the language switcher, in its own language. */
export const LOCALE_NAME: Record<Locale, string> = { en: "English", de: "Deutsch" };

export const htmlLang = (l: Locale): string => HTML_LANG[l];
export const ogLocale = (l: Locale): string => OG_LOCALE[l];
export const bcp47 = (l: Locale): string => BCP47[l];

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** The Express mount prefix for a locale's routers ("" for the default locale). */
export const mountPrefix = (l: Locale): string => (l === DEFAULT_LOCALE ? "" : `/${l}`);

/**
 * `path` as served in `locale`. The default locale owns the bare path, so English URLs are
 * exactly what they were before locales existed and nothing needs redirecting.
 */
export function localePath(locale: Locale, path: string): string {
  if (locale === DEFAULT_LOCALE) return path;
  return path === "/" ? `/${locale}/` : `/${locale}${path}`;
}
