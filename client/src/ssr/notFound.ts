// Branded 404 page. Served with an HTTP 404 status so crawlers treat unknown paths
// correctly instead of the previous soft-404 (index.html returned with 200 for every
// path). Imported only by the Express server.
import { renderPage } from "./layout.js";
import { playLink } from "./components.js";

export function render404(): string {
  const body = `
<h1>Lost in deep space</h1>
<p class="lead">That page drifted out of range. Nothing here.</p>
<p>${playLink({ label: "Back to the galaxy", variant: "cta" })}</p>
<p class="muted">Or head to the <a href="/wiki">Wiki</a> or the <a href="/leaderboard">Leaderboard</a>.</p>`;
  return renderPage({
    title: "Page not found — Swarm MMO",
    description: "This page does not exist. Play Swarm MMO, a free browser-based space strategy MMO.",
    canonicalPath: "/",
    bodyHtml: body,
    index: false,
  });
}
