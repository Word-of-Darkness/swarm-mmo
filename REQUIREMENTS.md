# Requirements

## Core Gameplay Mechanics

### Entities & World

- **Map**: A persistent 2D plane divided into a grid. The world is infinite and generated as players join.
- **Solar Systems**: Planets are grouped into **solar systems** (clusters of planets).
- **Planets**: Rendered as circles. Each planet has a **level** (1–10) and a **probe count** (displayed as a number on the circle). Circle radius grows linearly with level. Planets are either neutral (unowned) or owned by a player.
- **Traveling Swarms**: Probes in transit between planets. They move in straight lines. Within a galaxy there is no travel attrition — the cost of distance is time, not probes. A swarm whose target lies in a **different galaxy** loses **50%** of its size at launch (see Combat & Expansion).
- **Visual Identity**: Each player is assigned a unique color derived from their identity. Neutral planets are grey.

### Spawning

- **Home System**: Each new player spawns with their own solar system. 1 planet is owned at level 1 with full capacity. The rest are neutral.
- **Neighboring Systems**: Additional neutral systems are placed within reach as expansion targets.
- **Player Spacing**: New players spawn with sufficient distance from any existing player's home system.
- **Reachability**: Within a system, all planets can reach each other from L1. Between systems, only upgraded planets can project probes effectively.

### Production & Growth

- **Production**: All owned planets generate **1 probe per minute**, regardless of level. A clock-like arc around the planet fills up to show progress toward the next probe.
- **Overpopulation Decay**: If a planet's probe count exceeds its capacity, the clock arc runs in reverse, removing 1 probe per minute until the count returns to capacity.
- **Upgrading**: Planets can be upgraded in increments of **10** capacity (10 levels total). Upgrade cost = next level's capacity. When a planet's probe count reaches the upgrade cost, an **↑ icon** appears on the planet. The player **double-clicks** the planet to upgrade, consuming the probes. Production rate stays fixed at 1 probe/min.

### Combat & Expansion

- **Launching**: Dragging from an owned planet to a target planet opens a **probe slider** on release. The slider lets the player choose how many probes to send (1 to current count). Confirming launches the swarm.
- **Intergalactic Loss**: If the target lies in a different galaxy than the source, **90%** of the swarm is destroyed at launch (floored, never below 1 probe). The source is debited the full amount, so only a tenth of what is paid ever arrives. Applies to every tier — probes, super-probes and megaprobes — and to automated relays on every firing. Within a galaxy there is no attrition and every probe arrives.
- **Multiple Swarms**: A player can launch multiple swarms simultaneously. Each resolves independently on arrival.
- **Arrival (Friendly)**: If the target is owned by the same player, surviving probes are added to the planet's probe count.
- **Arrival (Enemy/Neutral)**: Surviving probes are subtracted from the planet's probe count.
- **Capture**: If a planet's probe count drops below 0, ownership transfers to the attacker and the probe count becomes the absolute value of the remainder.

### Player Lifecycle

- Players persist indefinitely. There is no inactivity timeout or cleanup.
- If all of a player's planets are captured, they are eliminated. On next visit they start fresh with a new home system.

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
| **launch_swarm**     | Validates ownership; creates a Swarm row; subtracts 50% probes from source planet. |
| **on_swarm_arrival** | Triggered by scheduler; resolves combat or merge; updates planet owner/probes.     |
| **request_magic_link** | Generates a code, stores it in PendingVerification, sends email via Resend.      |
| **verify_magic_link**  | Validates code and expiry; links email to player identity.                       |
