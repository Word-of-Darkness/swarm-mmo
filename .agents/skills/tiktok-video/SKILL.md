---
name: tiktok-video
description: Generate vertical (9:16) MP4 clips of Swarm MMO's decorative scene animation for TikTok/Reels/Shorts source footage, using the same renderer as the landing page. Use when asked for TikTok videos, short-form vertical game clips, or "satisfying" gameplay footage for social/ads.
---

# TikTok / short-form vertical video generation

Renders `client/public/scene.js` — the same hand-ported clone of the game's renderer that
drives the landing page's hero and wiki-card animations — in a headless browser at
1080x1920, records it, and re-encodes it to an H.264 MP4 with `ffmpeg-static`. No
SpacetimeDB server, no dev server, no real game session involved: the scene is a
self-contained simulation with synthetic starting layouts ("presets").

## Quick start

```
cd client
node scripts/generate-tiktok-video.mjs --preset sun --seconds 10 --out out/sun.mp4
node scripts/generate-tiktok-video.mjs --all --seconds 10 --out-dir out/tiktok
```

`--seconds` is capped at 10 (TikTok/Reels/Shorts source-clip length) and is measured
*before* speed-up: it's how much real motion gets captured, not the output length.
`--speed` (default 2) plays that motion back faster and shortens the output to match —
`--seconds 10` at the default speed captures 10s of motion and outputs a 5s clip. Pass
`--speed 1` for real-time playback. Output is silent (no audio track) — add trending
audio in TikTok's own editor at upload time, this tool does not synthesize sound.

Every clip already burns in a "SWARM MMO" header and a "Play for free at swarm-mmo.com"
CTA (see `OVERLAY_CSS`/`harnessHtml` in the script) — plain DOM on top of the canvas, with
a gradient scrim behind each so it stays legible over every preset, including the busier
ones like `frontline`. To change the copy or styling, edit the two `<div>`s and
`OVERLAY_CSS` directly; there's no CLI flag for it today since there's been only one
version of this text so far.

## Presets and what each one is "about"

These are the same keys `PRESETS` in `client/public/scene.js` defines. Pick based on what
the clip should demonstrate:

| preset | what it shows | good for |
|---|---|---|
| `frontline` | A four-faction galaxy-scale border, lots of planets changing hands | "look how alive the galaxy is" wide shots |
| `expand` | One player eating a cluster of neutral planets | The core loop, simplest to read at a glance |
| `sun` | Two players contesting a sun, swarms crossing back and forth | Combat/contest tension |
| `blackhole` | Two suns feeding a black hole toward its 1000-megaprobe collapse threshold | The escalation-to-payoff "satisfying" moment — this is usually the strongest pick |
| `clan` | Two allied players reinforcing across a shared front | Clan/alliance mechanic |
| `meteorite` | A meteorite decaying while probes race to grab it before it's gone | Urgency/timer mechanic |

When asked for "a satisfying video" with no further direction, default to `blackhole` or
`expand` — see "What makes a game clip read as satisfying" below for why.

## Why this needs a zoom override (read before touching scene.js again)

Every preset's `span` (the world-space rectangle the camera should cover) and `zoom`
bounds are tuned for the landing page's wide hero/tile canvases. Naively loading a preset
into a 1080x1920 canvas either leaves it tiny in the middle of a mostly-empty frame (zoom
clamped too low) or crops down to a single object (naive "cover" zoom, which picks
whichever axis needs more zoom — for a short, wide preset in a tall frame that's always
the height axis, and it overshoots badly).

`scene.js`'s `measure()` has a `data-zoom-override="min,max"` escape hatch on the canvas
element for exactly this (search for `zoomOverride` in `client/public/scene.js`) — it's a
no-op unless the attribute is present, so the landing page's own canvases are unaffected.
`generate-tiktok-video.mjs` computes a per-preset zoom automatically by reading each
preset's `span` out of `scene.js`'s source (`zoomForPreset()`): cover-the-width zoom,
boosted 40% so the vertical frame isn't mostly empty, capped at cover-the-height zoom so
it never crops down to one object. This is a heuristic verified by eye (see the frame
samples pulled during development), not a formula derived from first principles — if a
future preset looks off, the fix is almost always to sanity-check the computed zoom
against a rendered frame (see "Verifying a render" below), not to assume the formula is
wrong.

## Verifying a render

Don't just trust that the script exited 0 — sample a few frames and look at them, since a
bad zoom/crop is a silent failure (valid video, wrong framing):

```
node_modules/ffmpeg-static/ffmpeg -y -i out/tiktok/sun.mp4 \
  -vf "select=eq(n\,60)" -update 1 -vframes 1 /tmp/frame-check.png
```

Then read `/tmp/frame-check.png` to look at it. Check a few timestamps (`n\,0`, `n\,60`,
`n\,120`, ...) across the clip, not just one frame — the world keeps evolving (planets
change hands, probe counts change, a black hole fills up), so a single frame can look
static-looking even when the clip has motion.

## What makes a game clip read as "satisfying" (research notes)

- One clear, legible action beats a busy multi-step sequence — a viewer should read what
  happened in under a second, not puzzle it out.
- Escalation to a payoff reads better than a steady state: start small, build to something
  visually large (a capture, a collapse, a bar filling up and popping).
- Immediate visual feedback per action (a flash, a number changing, a line drawn) signals
  "that worked" without requiring the viewer to understand the mechanic.
- High-contrast saturated colour on near-black reads clearly at small size and low
  bitrate, which is most of what a phone screen actually is.
- A loopable clip (the last frame reads into the first) helps with TikTok's autoplay
  repeat, though none of the presets here are hand-tuned to loop seamlessly today.

## Extending this

- New preset: add it to `PRESETS` in `client/public/scene.js` as usual (it's a normal
  landing-page preset too, nothing TikTok-specific about that file), then add its name to
  `ALL_PRESETS` in `scripts/generate-tiktok-video.mjs`.
- Different resolution/aspect ratio: change `WIDTH`/`HEIGHT` at the top of
  `generate-tiktok-video.mjs`. The zoom heuristic is resolution-agnostic (it's driven by
  the width/height ratio, not hardcoded pixels).
- Different header/CTA text: edit the two `<div>`s in `harnessHtml()` directly.
- Per-clip or A/B-varied copy: not supported today (same text burned into every preset) —
  would need a `--header`/`--cta` flag threaded through `harnessHtml()`.
- Output lands in `client/out/` by default (gitignored) — these are generated marketing
  assets, not something to commit.
