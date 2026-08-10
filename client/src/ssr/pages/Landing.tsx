// Server-rendered landing page at "/". The game moved to PLAY_PATH so this URL can be
// crawlable HTML: the SPA rendered nothing a crawler could read, which left the site's
// most-linked page with no content on it.
//
// It is a pitch, not a reference. The mechanics live on the wiki.
import { renderDocument } from "../components/Document.js";
import { JsonLd } from "../components/JsonLd.js";
import {
  CardGrid,
  FactStrip,
  FaqList,
  PlayLink,
  SceneCanvas,
  SceneScript,
  SceneTiles,
} from "../components/blocks.js";
import { LANDING_STYLE } from "../styles.js";
import { PLAY_PATH } from "../site.js";
import { faqPageJsonLd, videoGameJsonLd, webSiteJsonLd } from "../structuredData.js";
import type { Card, Fact, QuestionAnswer, SceneTile } from "../types.js";

export interface LandingContent {
  title: string;
  description: string;
  facts: Fact[];
  tiles: SceneTile[];
  faq: QuestionAnswer[];
}

export function renderLanding(
  content: LandingContent,
  wikiCards: Card[],
  query: string,
): string {
  const { title, description, facts, tiles, faq } = content;
  return renderDocument({
    title,
    description,
    canonicalPath: "/",
    style: LANDING_STYLE,
    head: (
      <>
        <JsonLd data={videoGameJsonLd()} />
        <JsonLd data={webSiteJsonLd()} />
        <JsonLd data={faqPageJsonLd(faq)} />
      </>
    ),
    bodyEnd: <SceneScript />,
    aboveMain: (
      <>
        <div class="hero">
          <SceneCanvas preset="frontline" />
          <div class="vignette"></div>
          <div class="scrim"></div>
          <div class="inner">
            <h1>
              SWARM
              <span class="sub">
                <b>Free online space strategy game.</b> Own planets, launch swarms of probes,
                and fight other players for a galaxy that keeps running while you are offline.
              </span>
            </h1>
            <p>
              <PlayLink query={query} />
            </p>
            <p class="play-note">
              No download, no sign-up. You spawn as a guest.{" "}
              <a href={`${PLAY_PATH}?login=1`}>Log in instead</a>
            </p>
          </div>
        </div>
        <FactStrip facts={facts} />
      </>
    ),
    children: (
      <>
        <h2>About the game</h2>
        <p>
          Swarm MMO is a browser-based space strategy game with one resource and one gesture.
          Planets you own produce probes, and you drag probes at whatever you want to take.
          There is no build queue and no capacity limit: a planet can sit on a stockpile
          indefinitely, and nothing decays.
        </p>
        <p>
          You spawn on a home planet surrounded by neutral ones, in a galaxy that also holds
          suns and a black hole at its core. Suns pay energy, energy pays for tech, and the
          black hole is the only win condition. Collapsing one destroys the whole galaxy, your
          own holdings included, and pays a permanent bonus in return.
        </p>
        <SceneTiles tiles={tiles} />
        <h2>Questions</h2>
        <FaqList items={faq} />
        <h2>Guides</h2>
        <p>The wiki documents every mechanic with the numbers the code uses.</p>
        <CardGrid cards={wikiCards} />
        <div class="closer">
          <h2>Somebody is taking planets right now</h2>
          <p>
            <PlayLink query={query} />
          </p>
          <p class="muted">
            Free, in your browser, no sign-up. Or see who is ahead on the{" "}
            <a href="/leaderboard">leaderboard</a>.
          </p>
        </div>
      </>
    ),
  });
}
