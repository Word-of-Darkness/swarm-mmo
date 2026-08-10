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
import { WIKI_PAGES } from "./en/wiki.js";
import type { Locale } from "../i18n/locales.js";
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

export const CONTENT: Record<Locale, LocaleContent> = {
  en: {
    landing: LANDING_CONTENT,
    wikiHub: WIKI_HUB,
    wiki: WIKI_PAGES,
    leaderboard: LEADERBOARD,
    notFound: NOT_FOUND,
  },
};
