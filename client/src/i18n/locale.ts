// The language the game is displayed in.
//
// An external store rather than a React context: the catalogue is also read from modules
// that are not components - logDetail.ts renders event-log rows, and client/server.ts
// reads the same catalogue in Node to build push notifications - and a context cannot
// reach those. It is also the pattern already used by installPrompt.ts.
//
// No React import here, and no window access at module scope: this module is loaded by
// the Express server as well as the browser.

/**
 * The languages the game is shipped in. Kept in step with the website's list in
 * src/ssr/i18n/locales.ts by a test rather than by an import, because that module reaches
 * into the content directory and the SPA has no business bundling the wiki.
 */
export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** The tag Intl formatting uses. See the note in src/ssr/i18n/locales.ts for why German
 *  is de-CH rather than de-DE; a test holds the two maps in step. */
const BCP47: Record<Locale, string> = { en: "en-US", de: "de-CH" };
export const bcp47 = (locale: Locale): string => BCP47[locale];

/** Shown in a language picker, in its own language. */
export const LOCALE_NAME: Record<Locale, string> = { en: "English", de: "Deutsch" };

const STORAGE_KEY = "swarm_lang";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

let current: Locale = DEFAULT_LOCALE;
const listeners = new Set<() => void>();

/**
 * A tag the running build can render: a published locale, or the pseudo-locale when this
 * is not a production build. Injected by t.ts rather than imported, because the catalogue
 * registry lives there and importing it here would be a cycle.
 */
let renderable: (tag: string) => boolean = isLocale;

export function registerRenderableLocales(check: (tag: string) => boolean): void {
  renderable = check;
}

/**
 * Where the language comes from, in order: an explicit ?lang= on the URL, then whatever
 * was stored last, then the browser's preference, then English.
 *
 * The URL wins and is written through to storage, so following a link from the German
 * site sets the language for later direct visits too. Anything that is not a published
 * locale is ignored rather than trusted: ?lang= is attacker-controlled.
 */
function detect(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;

  const fromUrl = new URLSearchParams(window.location.search).get("lang");
  if (fromUrl && renderable(fromUrl)) {
    try {
      localStorage.setItem(STORAGE_KEY, fromUrl);
    } catch {
      // Private browsing, or storage disabled. The URL still applies for this visit.
    }
    return fromUrl as Locale;
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && renderable(stored)) return stored as Locale;
  } catch {
    // As above.
  }

  const preferences = navigator.languages ?? [navigator.language];
  for (const tag of preferences) {
    const base = tag.split("-")[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

/** Called once at start-up, before the first render. */
export function initLocale(): void {
  current = detect();
  document.documentElement.lang = current;
}

export const getLocale = (): Locale => current;

/** For useSyncExternalStore's server snapshot, and for any non-browser caller. */
export const getServerLocale = (): Locale => DEFAULT_LOCALE;

export function setLocale(next: Locale): void {
  if (next === current) return;
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Not worth failing a language switch over.
  }
  if (typeof document !== "undefined") document.documentElement.lang = next;
  for (const listener of listeners) listener();
}

export function subscribeLocale(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}
