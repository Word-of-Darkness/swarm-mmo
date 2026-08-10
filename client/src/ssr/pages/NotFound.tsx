// Branded 404 page. Served with an HTTP 404 status so crawlers treat unknown paths
// correctly instead of the previous soft-404 (index.html returned with 200 for every path).
import { renderDocument } from "../components/Document.js";
import { PlayLink } from "../components/blocks.js";

export function render404(): string {
  return renderDocument({
    title: "Page not found — Swarm MMO",
    description: "This page does not exist. Play Swarm MMO, a free browser-based space strategy MMO.",
    canonicalPath: "/",
    index: false,
    children: (
      <>
        <h1>Lost in deep space</h1>
        <p class="lead">That page drifted out of range. Nothing here.</p>
        <p>
          <PlayLink label="Back to the galaxy" variant="cta" />
        </p>
        <p class="muted">
          Or head to the <a href="/wiki">Wiki</a> or the <a href="/leaderboard">Leaderboard</a>.
        </p>
      </>
    ),
  });
}
