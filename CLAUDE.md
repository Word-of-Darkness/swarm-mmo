# Instructions

See [AGENTS.md](AGENTS.md) for the engineering rules, and [server/AGENTS.md](server/AGENTS.md)
for SpacetimeDB. Everything there applies here too. The rules below are about player-facing
text.

## Keeping the wiki up to date

The wiki (`client/src/ssr/content/<locale>/wiki.ts`, one file per locale, English at
[client/src/ssr/content/en/wiki.ts](client/src/ssr/content/en/wiki.ts)) is part of every change
that a player can observe. Updating it is not a follow-up task, it belongs in the same change as
the code. A balance or copy change lands in every locale file at once, not English only.

Before finishing any change, check whether it affects one of these, and edit the wiki if it does:

- A balance constant, cost formula, rate or timer. The number itself reaches the prose through
  `balance()` in [client/src/ssr/content/numbers.ts](client/src/ssr/content/numbers.ts), so
  retuning a constant in `shared/balance.json` moves every locale at once and there is nothing
  to grep for. What still needs editing is the wording around it: a sentence that describes
  the old behaviour, an example that no longer makes sense at the new value, a page that
  should now mention the mechanic. If a figure turns out to be hand-typed, add it to
  `balance()` rather than retyping it; `numbers.test.ts` fails on the ones it can detect.
- A new mechanic, building, resource, upgrade or game mode. Add it to the page it belongs on, or
  add a new page with its own slug and title.
- A removed or renamed mechanic. Delete the text; do not leave a paragraph describing something
  that no longer exists.
- A keyboard shortcut, mouse binding or UI control. These live on the `controls` page.
- Anything automatable or not automatable, which is on the `automation` page.

When a page changes, also check the landing and store pages for the same claim. If a change
touches none of this, say so instead of silently skipping the wiki.

## Keeping the patch notes up to date

The patch notes (`client/src/ssr/content/patchNotes.ts`) are the dated record of every change
a player can observe: new mechanics, balance changes, fixes, removals. Like the wiki, an entry
belongs in the same change as the code, not a follow-up.

- Prepend a new entry at the top of `PATCH_NOTES`, in all six locales at once, with `at` set
  to the current UTC time. The timestamp is what decides which players have already seen the
  note, so never reuse or backdate one; the page shows only the day.
- Entries are immutable history. Never edit an old entry when a constant is retuned, and never
  route a figure through `balance()` here: a patch note records the number as it was on the day
  it shipped, not the number today. This is also why the file sits outside
  `client/src/ssr/content/<locale>/`, out of reach of `numbers.test.ts`, which exists to catch
  exactly the hand-typed balance figures a patch note is required to have.
- A removed or renamed mechanic gets a bullet here even though the wiki rule above says to
  delete its paragraph. The wiki describes the game as it is; the patch notes describe how it
  got there.
- Skip refactors, tooling, tests and internal cleanups. If a change has nothing a player would
  notice, say so instead of inventing a bullet.
- The house style below applies here too: plain, factual, no em dashes, no marketing.

## Writing player-facing text

This covers the wiki (`client/src/ssr/content/<locale>/wiki.ts`), the landing and store pages,
in-game copy, tooltips, patch notes, and the itch.io/Discord blurbs.

Write it like a human wrote it. The house style is plain, factual and a bit dry: state the
mechanic, state the number, move on. A player reading the wiki wants to know what a level-10
planet produces, not to be sold on the game.

### Write for the player, not from the source

The wiki explains the game a player experiences, not the implementation. Before adding a
sentence, ask whether it's something a player would notice and care about while playing, or
something you only know from reading the code. If it's the latter, cut it.

Leave out:

- **Rendering and layout mechanics.** How a gauge is drawn (tick counts, clockwise fill,
  which zoom level drops which number first), z-order, colours used purely for legibility.
  A player sees "my planet's level is marked on the rim"; they don't need the tick count or
  fill direction to use it. State what information is shown, not how the canvas draws it.
- **Internal names and code structure.** Reducer names, constant names, function names, table
  or field names, "the server does X" where X is an implementation choice rather than a rule
  the player can act on.
- **Exhaustive UI-state enumeration.** Every button state, every menu that "does nothing" for
  an edge case, every place a control is greyed out. Say the one rule that explains all the
  cases ("meteorites can't be upgraded or automated, because they expire within the hour")
  instead of listing each greyed-out button that follows from it.
- **Edge cases a player will not deliberately hit.** Rounding floors, exact minimum payloads,
  and one-unit thresholds are real, but a paragraph is not the place to prove they are
  internally consistent. State the rule and the one number that matters (the price at the
  worst case), not the derivation.
- **Justifications the player didn't ask for.** "This is disabled because doing otherwise
  would let an automation burn the planet's output" reads as an assistant explaining its own
  design. State the rule; trust the player to accept it.

Keep:

- The mechanic, the cost, the number, the outcome. What a planet produces, what a sun costs to
  take, what a collapse pays and destroys, what a control does.
- The one sentence of reasoning that changes what a player does (why upgrading later matters
  less, why a slow swarm favours the defender). Cut the sentence that only explains the game's
  internals to a curious reader.

When editing an existing page, if a paragraph reads like a description of the code rather than
of the game, rewrite it down to the player-relevant fact or delete it, even if the change you're
making is otherwise unrelated to that paragraph.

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

## Agent Selection

- For Wiki edits, use Sonnet

## Tooling

The toolchain is installed but **not on `PATH`**. `which spacetime`, `which npm` and
`which cargo` all come back empty. That is not evidence the tool is missing, and it is not a
reason to skip a step. Use the absolute paths:

- `~/.local/bin/spacetime`
- `~/.nvm/versions/node/v22.23.2/bin` (put on `PATH` for `npm`/`npx`)
- `~/.cargo/bin/cargo`

Never hand-edit anything under `client/src/generated`. After a table or reducer change, run the
generator (see [AGENTS.md](AGENTS.md) for the command). Adding one column touches **two** files,
`<table>_table.ts` and `types.ts`; editing by hand looks right, typechecks, and silently misses
the second one.

Both the Rust tests and the Playwright suite are runnable locally, so "the tool wasn't
available" is never the reason a change shipped unverified.

## Shared Constants

Write shared constants in the `shared/balance.json` file. All shared constants for gameplay must live there.