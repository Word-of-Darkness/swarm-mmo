# Requirements

## Core Gameplay Mechanics

### Entities & World

- **Map**: A persistent 2D plane divided into a grid. The world is a set of finite spiral **galaxies**, each generated up front; new ones are provisioned as the existing ones fill up.
- **Galaxies**: A galaxy is a disk of planets and suns around a central **black hole**, dense at the core and thinning along spiral arms toward the rim.
- **Planets**: Rendered as circles. Each planet has a **level** (1–10) and a **probe count** (displayed as a number on the circle). Circle radius grows linearly with level. Planets are either neutral (unowned) or owned by a player.
- **Traveling Swarms**: Probes in transit between bodies. They move in straight lines. Within a galaxy there is no travel attrition — the cost of distance is time, not probes. A swarm whose target lies in a **different galaxy** loses most of its size at launch (see Combat & Expansion).
- **Visual Identity**: Each player is assigned a unique color derived from their identity. Neutral planets are grey.

### Spawning

- **Home Planet**: Each new player spawns owning a single level-1 planet in the outer **spawn ring** of a galaxy (the outer half of the disk by area). Everything around it starts neutral.
- **Player Spacing**: A spawn is kept clear of any planet already owned by another player, so a newcomer never lands inside an established empire.
- **Neutral Defenders**: A neutral planet's starting garrison scales with proximity to the core: a handful of probes at the rim, up to a thousand at the centre.

### Production & Growth

- **Production**: An owned planet produces one probe per minute per level: a level-1 planet makes 1/min, a level-10 planet 10/min. A clock-like arc around the planet shows progress toward the next tick.
- **No Capacity**: Probe counts have no ceiling and never decay. A planet left alone accumulates indefinitely.
- **Upgrading**: A planet has 10 levels. Upgrading from level L costs **100 × L² probes**, consumed on upgrade. Levels can also be bought automatically (see Automation).

### Combat & Expansion

- **Launching**: Dragging from an owned planet to a target planet opens a **probe slider** on release. The slider lets the player choose how many probes to send (1 to current count). Confirming launches the swarm.
- **Intergalactic Loss**: If the target lies in a different galaxy than the source, part of the swarm is destroyed at launch, floored, based on the target galaxy's age: fully unreachable for its first 3 days, then the loss falls 10 percentage points per day until it reaches 0% at day 13. The source is debited the full amount regardless. Applies to every tier — probes, super-probes and megaprobes — and to automated relays on every firing. Within a galaxy there is no attrition and every probe arrives.
- **Multiple Swarms**: A player can launch multiple swarms simultaneously. Each resolves independently on arrival.
- **Arrival (Friendly)**: If the target is owned by the same player, surviving probes are added to the planet's probe count.
- **Arrival (Enemy/Neutral)**: Surviving probes are subtracted from the planet's probe count.
- **Capture**: If a planet's probe count drops below 0, ownership transfers to the attacker and the probe count becomes the absolute value of the remainder.

### Player Lifecycle

- Players persist indefinitely. Losing every planet does **not** eliminate a player: they keep their identity, any suns and swarms, and can rebuild or choose to restart.
- Elimination is only ever deliberate: a manual restart, guest inactivity decay, the collapse of a galaxy they were in, or an admin world reset.

### Suns, Black Holes & Prestige

- **Suns**: Rare bodies scattered through a galaxy. A planet swarm sent at a sun converts **100 probes → 1 super-probe** on arrival and fights the sun's garrison. An owned sun pays its owner energy every minute and confers the owner's tech bonuses on their planets within its radius.
- **Energy & Tech**: Energy buys five upgrades (Velocity, Construction, Defense, Toughness, Conversion), each to level 100, priced at 100 × level² energy. Bonuses apply only inside a friendly sun's radius.
- **Black Holes**: One per galaxy, at its core. A sun swarm sent at one converts **100 super-probes → 1 megaprobe** on arrival.
- **Collapse**: Holding a galaxy's black hole with 1,000 megaprobes garrisoned, plus every sun in that galaxy, allows a **collapse**: the whole galaxy is destroyed, including the collapser's own holdings there, in exchange for a permanent prestige level that raises the energy every sun they own produces.

### Automation

- **Upgrade automation**: a planet levels itself as soon as it can afford to.
- **Attack automation**: a planet or sun sends its whole stockpile at a chosen target whenever it reaches a threshold. Tier-up relays (planet→sun, sun→black hole) have a floor high enough that the payload always survives to at least one converted unit.

### Accounts & Persistence

- **Guest Account**: Players start immediately as guests with a temporary SpacetimeDB identity. No sign-up required to play.
- **Email Linking**: To save progress, a player can enter their email. A magic-link code is sent via **Resend**. Confirming the code links the email to their identity, making the account persistent.
- **Login**: Returning players can log in by requesting a new magic link to their email via Resend. This restores their linked identity and all associated planets/probes.
- **Sessions**: Sessions never expire. The SpacetimeDB identity token is persisted in local storage indefinitely. Players should only need to sign in again if they clear browser data or switch devices.

## UI/UX

Design principle: **minimal**. No clutter, no chrome — the game world is the interface.

### Landing Page

- A single large **Play** button in the center. Starts as guest or resumes a saved session if one exists.
- A smaller **Login** link below for returning players (opens magic-link email flow).
- No other navigation, menus, or text.

### In-Game Screen

- The full viewport is the game canvas. No persistent HUD, sidebars, or toolbars.
- Planet probe counts and levels are shown directly on the world (on/near the circles).
- **Probe slider**: Appears after dragging from a planet to a target. Minimal inline slider with a send button. Disappears on cancel (tap away) or confirm.
- Interactions (drag-to-launch, pan, zoom, double-click upgrade) happen directly on the canvas.

## Technical Architecture

- **Backend**: SpacetimeDB (handles persistence, game state, and real-time sync).
- **Frontend**: React (renders the game world on a 2D canvas, handles player input).
- **Networking**: SpacetimeDB's built-in subscription model pushes state updates to connected clients in real time.

### Dynamic Loading

- The world is chunked into spatial cells (8×8 grid units each). Clients subscribe only to chunks overlapping their viewport plus a 1-chunk buffer.
- As the player pans, chunk subscriptions are added/removed dynamically.
- Swarms are visible if their current interpolated position falls within a subscribed chunk.

### Database Schema

| Table      | Columns                                                                      |
| ---------- | ---------------------------------------------------------------------------- |
| **Player** | Identity (PK), Email (nullable), Username, Color                |
| **Planet** | PlanetID (PK), OwnerID, Position(x, y), ProbeCount, Level, LastUpdateTick   |
| **Swarm**  | SwarmID (PK), OwnerID, SourcePosition, TargetPlanetID, ProbeCount, ArrivalTick |
| **PendingVerification** | Identity, Email, Code, ExpiresAt                               |

### Reducers

| Reducer              | Description                                                                        |
| -------------------- | ---------------------------------------------------------------------------------- |
| **launch_swarm**     | Validates ownership; debits the chosen probe count from the source; creates a Swarm row carrying what survives the launch. |
| **on_swarm_arrival** | Triggered by scheduler; resolves combat or merge; updates planet owner/probes.     |
| **request_magic_link** | Generates a code, stores it in PendingVerification, sends email via Resend.      |
| **verify_magic_link**  | Validates code and expiry; links email to player identity.                       |
