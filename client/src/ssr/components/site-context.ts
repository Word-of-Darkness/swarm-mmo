// The locale a page is being rendered in, and its chrome strings.
//
// Provided once by <Document> and read by the leaf components (the play button, the nav,
// the wiki cross-links) so a page does not have to drill `locale` into every one of them.
//
// There is no default value on purpose: useSite() throws rather than quietly falling back
// to English, so a component rendered outside the provider fails loudly during a test run
// instead of shipping an untranslated string to a reader.
import { createContext } from "preact";
import { useContext } from "preact/hooks";

import type { Messages } from "../i18n/messages.js";
import type { Locale } from "../i18n/locales.js";

export interface SiteContext {
  locale: Locale;
  t: Messages;
}

const Ctx = createContext<SiteContext | null>(null);

export const SiteProvider = Ctx.Provider;

export function useSite(): SiteContext {
  const value = useContext(Ctx);
  if (!value) {
    throw new Error(
      "useSite() outside <Document>: the component tree has no locale, so any string it " +
        "renders would silently be the wrong language.",
    );
  }
  return value;
}
