// The /wiki landing page: what the game is, and the grid of guides.
import { renderDocument } from "../components/Document.js";
import { CardGrid, PlayLink } from "../components/blocks.js";
import { DISCORD_URL } from "../site.js";
import type { Card } from "../types.js";

export function renderWikiHub(cards: Card[]): string {
  return renderDocument({
    title: "Swarm MMO Wiki — Guides, Mechanics & Controls",
    description:
      "The official Swarm MMO wiki: how to play, planets and production, combat, suns, black holes, energy and tech, clans, automation, and controls.",
    canonicalPath: "/wiki",
    children: (
      <>
        <h1>Swarm MMO Wiki</h1>
        <p class="lead">
          Guides to the mechanics, controls and endgame of Swarm MMO, a free real-time space
          strategy MMO.
        </p>
        <p>
          Swarm MMO is a persistent, browser-based space strategy game. You own planets that
          produce probes, launch swarms to capture enemy and neutral worlds, hold suns for
          energy, and work toward conquering a whole galaxy so you can collapse its black hole
          for permanent prestige. The universe keeps running while you are offline.
        </p>
        <p>
          <PlayLink label="Play now" variant="cta" />
        </p>
        <h2>Guides</h2>
        <CardGrid cards={cards} />
        <p class="muted">
          Questions or want to team up?{" "}
          <a href={DISCORD_URL} rel="noopener">
            Join the Discord
          </a>
          .
        </p>
      </>
    ),
  });
}
