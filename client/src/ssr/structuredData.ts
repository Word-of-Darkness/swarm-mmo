// JSON-LD for the server-rendered pages. One builder per schema.org type, so a
// page states which structured data it carries instead of pasting a blob of JSON
// into its <head>.
import { CANONICAL_ORIGIN, OG_IMAGE } from "./site.js";
import type { QuestionAnswer } from "./components.js";

/**
 * Wrap an object as a JSON-LD script tag.
 *
 * `</` is escaped because a string inside the JSON containing it would otherwise
 * close the script element early and spill the rest of the document into text.
 */
export function jsonLdScript(data: unknown): string {
  const json = JSON.stringify(data).replace(/<\//g, "<\\/");
  return `<script type="application/ld+json">${json}</script>`;
}

/** The game itself. Carried by the landing page, which is its canonical URL. */
export function videoGameJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: "Swarm MMO",
    url: `${CANONICAL_ORIGIN}/`,
    description:
      "A persistent browser-based space MMO strategy game where players own planets, launch swarms of probes, hold suns for energy, and collapse black holes for permanent prestige.",
    genre: ["Strategy", "MMO", "Real-Time Strategy"],
    gamePlatform: ["Web Browser", "Mobile Browser"],
    applicationCategory: "Game",
    operatingSystem: "Any",
    playMode: "MultiPlayer",
    numberOfPlayers: { "@type": "QuantitativeValue", minValue: 1 },
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
    },
    image: OG_IMAGE,
    screenshot: OG_IMAGE,
    inLanguage: "en",
  };
}

export function webSiteJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Swarm MMO",
    url: `${CANONICAL_ORIGIN}/`,
    inLanguage: "en",
  };
}

/**
 * The FAQ rich result, built from the same array the page renders, so a question
 * shown to a reader and a question shown to a crawler cannot drift apart. Answers
 * may carry <a> tags for the page; those are stripped here.
 */
export function faqPageJsonLd(items: QuestionAnswer[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((qa) => ({
      "@type": "Question",
      name: qa.question,
      acceptedAnswer: { "@type": "Answer", text: stripTags(qa.answer) },
    })),
  };
}

/** Drop tags and collapse whitespace, for text going into JSON-LD. */
function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
