// Shape of the data the shared blocks render. Kept in a JSX-free module so that content
// modules, routing helpers and Playwright specs can import these types without pulling a
// .tsx file into their compilation — the specs are transpiled by Playwright's own
// toolchain, which never reads src/ssr/tsconfig.json and so does not know about Preact.

export interface Fact {
  label: string;
  value: string;
}

export interface SceneTile {
  preset: string;
  /** Alt text for the canvas. */
  label: string;
  title: string;
  description: string;
}

export interface Card {
  href: string;
  title: string;
  description: string;
}

export interface QuestionAnswer {
  question: string;
  /** Plain text, optionally with <a> links. Tags are stripped for the JSON-LD. */
  answer: string;
}

/*
 * Page copy is split by how a translator has to handle it.
 *
 * Chrome - nav labels, button text, table headings - is single words and phrases with no
 * internal structure, and lives in the message catalogue (content/<locale>/messages.ts).
 *
 * Prose is whole sentences, often with a link inside them. It lives here as trusted HTML
 * and is injected raw, exactly like the wiki bodies. That is deliberate: a sentence built
 * out of JSX fragments hard-codes English word order, and a translator cannot move the
 * link to where their language needs it. One HTML string per paragraph, they can.
 */

export interface LandingContent {
  title: string;
  description: string;
  /** Sub-heading under the wordmark. Trusted HTML: it carries <b>. */
  heroLeadHtml: string;
  /** Note under the play button. Trusted HTML: it carries the log-in link. */
  playNoteHtml: string;
  aboutHeading: string;
  /** The "About the game" paragraphs. Trusted HTML. */
  aboutHtml: string;
  questionsHeading: string;
  guidesHeading: string;
  /** One line above the guide cards. Trusted HTML. */
  guidesLeadHtml: string;
  closerHeading: string;
  /** Trusted HTML: it carries the leaderboard link. */
  closerHtml: string;
  facts: Fact[];
  tiles: SceneTile[];
  faq: QuestionAnswer[];
}

export interface WikiHubContent {
  title: string;
  description: string;
  heading: string;
  lead: string;
  /** Trusted HTML. */
  introHtml: string;
  guidesHeading: string;
  /** Trusted HTML: it carries the Discord link. */
  outroHtml: string;
}

export interface LeaderboardContent {
  title: string;
  description: string;
  heading: string;
  lead: string;
  /** Trusted HTML: it ends with the play button, which the page appends. */
  introHtml: string;
  playersHeading: string;
  clansHeading: string;
  /** Trusted HTML: it carries the wiki link. */
  outroHtml: string;
}

export interface PatchNotesContent {
  title: string;
  description: string;
  heading: string;
  lead: string;
}

export interface NotFoundContent {
  title: string;
  description: string;
  heading: string;
  lead: string;
  back: string;
  /** Trusted HTML: it carries the wiki and leaderboard links. */
  outroHtml: string;
}

/**
 * The genre pages: the category hub and the comparisons under it.
 *
 * They exist to answer a search ("games like ogame", "idle space game") rather than to
 * document a mechanic, which is why they carry their own FAQ and why, unlike the wiki,
 * their slugs are translated. A reader reaches a wiki page from inside the site and its URL
 * does no work; a reader reaches one of these from a search box.
 */
export interface GenreHubContent {
  /**
   * First path segment, per locale: "space-strategy-games", "weltraum-strategiespiele". The
   * hub lives at /<segment> and its articles at /<segment>/<slug>.
   */
  segment: string;
  title: string;
  description: string;
  heading: string;
  lead: string;
  /** Trusted HTML. */
  introHtml: string;
  comparisonsHeading: string;
  questionsHeading: string;
  guidesHeading: string;
  /** One line above the wiki cards. Trusted HTML. */
  guidesLeadHtml: string;
  faq: QuestionAnswer[];
}

export interface GenrePage {
  /** Stable identity, never translated. hreflang alternates pair on this. */
  page: string;
  /** URL slug after the hub segment, translated per locale. */
  slug: string;
  /** Short nav/label used in card grids and sibling link lists. */
  nav: string;
  /** <title> text. */
  title: string;
  /** Meta description. */
  description: string;
  /** <h1> heading. */
  heading: string;
  /** Lead paragraph under the heading. */
  lead: string;
  /** Trusted body HTML. */
  body: string;
  questionsHeading: string;
  /** Its own questions, so no two genre pages carry the same rich result. */
  faq: QuestionAnswer[];
  /** Wiki page ids to link into, under a "read more" list. */
  wikiLinks: string[];
}

export interface WikiPage {
  /**
   * Stable identity, never translated. hreflang alternates pair on this, and `related`
   * refers to it, so a locale that translates its slugs still links to the right pages.
   */
  page: string;
  /** URL slug after /wiki/ in this locale. Equal to `page` in every locale today. */
  slug: string;
  /** Short nav/label used in sibling link lists. */
  nav: string;
  /** <title> text (the wiki suffix is appended automatically). */
  title: string;
  /** Meta description. */
  description: string;
  /** <h1> heading. */
  heading: string;
  /** Optional lead paragraph shown under the heading. */
  lead?: string;
  /** Trusted body HTML. */
  body: string;
  /** Slugs of related sub-pages to cross-link (hub excluded). */
  related?: string[];
}
