// Every locale's page content, keyed by locale.
//
// Adding a locale means adding a directory next to en/ and an entry here. The Record makes
// that a compile error rather than a silent fallback, and `LocaleContent` lists exactly
// what the directory has to export.
//
// Not covered by this Record, and needed before a locale is really complete:
//   - public/manifest.json carries "lang": "en" and would need a per-locale variant
//   - public/llms.txt and llms-full.txt are English site copy
//   - the Record<Locale, ...> maps in i18n/locales.ts (html lang, og:locale, Intl tag,
//     the switcher's label)
// Those are listed here rather than discovered later, so "adding a locale is content-only"
// stays an honest claim.
import { LANDING_CONTENT } from "./en/landing.js";
import { LEADERBOARD, NOT_FOUND, WIKI_HUB } from "./en/pages.js";
import { wikiPages } from "./en/wiki.js";
import { balance } from "./numbers.js";
import { LOCALES, type Locale } from "../i18n/locales.js";
import type {
  LandingContent,
  LeaderboardContent,
  NotFoundContent,
  WikiHubContent,
  WikiPage,
} from "../types.js";

export interface LocaleContent {
  landing: LandingContent;
  wikiHub: WikiHubContent;
  wiki: WikiPage[];
  leaderboard: LeaderboardContent;
  notFound: NotFoundContent;
}

/**
 * Built once per locale at module load. The content modules are functions of the balance
 * so their prose can quote the constants the client compiles; the numbers are formatted
 * for the locale, so this cannot be shared between locales.
 */
function build(locale: Locale): LocaleContent {
  const b = balance(locale);
  return {
    landing: LANDING_CONTENT,
    wikiHub: WIKI_HUB,
    wiki: wikiPages(b),
    leaderboard: LEADERBOARD,
    notFound: NOT_FOUND,
  };
}

export const CONTENT: Record<Locale, LocaleContent> = Object.fromEntries(
  LOCALES.map((l) => [l, build(l)]),
) as Record<Locale, LocaleContent>;
