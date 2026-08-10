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

export interface WikiPage {
  /** URL slug after /wiki/. */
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
