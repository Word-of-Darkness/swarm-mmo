# Instructions

See [AGENTS.md](AGENTS.md) for the engineering rules, and [server/AGENTS.md](server/AGENTS.md)
for SpacetimeDB. Everything there applies here too. The rules below are about player-facing
text.

## Keeping the wiki up to date

The wiki ([client/src/ssr/wiki.ts](client/src/ssr/wiki.ts)) is part of every change that a
player can observe. Updating it is not a follow-up task, it belongs in the same change as the
code.

Before finishing any change, check whether it affects one of these, and edit the wiki if it does:

- A balance constant, cost formula, rate or timer. Grep the wiki for the old number and replace
  every occurrence.
- A new mechanic, building, resource, upgrade or game mode. Add it to the page it belongs on, or
  add a new page with its own slug and title.
- A removed or renamed mechanic. Delete the text; do not leave a paragraph describing something
  that no longer exists.
- A keyboard shortcut, mouse binding or UI control. These live on the `controls` page.
- Anything automatable or not automatable, which is on the `automation` page.

When a page changes, also check the landing and store pages for the same claim. If a change
touches none of this, say so instead of silently skipping the wiki.

## Writing player-facing text

This covers the wiki ([client/src/ssr/wiki.ts](client/src/ssr/wiki.ts)), the landing and store
pages, in-game copy, tooltips, patch notes, and the itch.io/Discord blurbs.

Write it like a human wrote it. The house style is plain, factual and a bit dry: state the
mechanic, state the number, move on. A player reading the wiki wants to know what a level-10
planet produces, not to be sold on the game.

Do not:

- **Use em dashes for dramatic pauses.** No "Collapsing is the endgame — and it costs you the
  galaxy." Use a comma, a semicolon, a colon or two sentences. Em dashes are fine in code
  comments and as separators in page titles.
- **Set up a contrast just to knock it down.** No "it's not a race to the core, it's what you do
  once the galaxy is yours", "not just X, but Y", "X isn't about A; it's about B". Say the true
  thing directly.
- **Address the reader about the text.** No "Be clear about the trade:", "Here's the thing:",
  "Let's break it down", "In short". No rhetorical questions as headings.
- **Inflate.** No "the backbone of your empire", "the entire game", "everything you need to
  conquer the galaxy", "perfectly safe", "game-changing". Cut the adjective and the sentence
  usually improves.
- **Pad with trailing clauses.** "…and blinks planets under attack, so threats are easy to spot"
  — the reader already knows why. Same for "which helps you…", "allowing you to…",
  "ensuring that…".
- **Force triples.** Three parallel items because three sounds good, when there are only two
  facts to state.
- **Write balanced antitheses.** "Rim fleets strike quickly; core fleets crawl." Real prose is
  lopsided.
- **Use emojis.** Not in code, not in the game, not in the wiki.

Do:

- Prefer the concrete number to the qualitative claim: "100 &times; level&sup2; probes", not
  "upgrades get expensive fast".
- Let sentence length vary. Some short. Some longer, with a subordinate clause where the fact
  needs one.
- Keep the numbers in sync with the code. When a balance constant changes, grep the wiki and the
  store pages for the old value.
- Use Swiss/British spelling where it already appears ("colour"), and keep it consistent within
  a page.

If a sentence sounds like marketing or like an assistant explaining itself, delete it and write
the fact instead.
