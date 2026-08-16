#!/usr/bin/env node
// Renders a vertical (9:16) video of the landing page's decorative scene animation
// (client/public/scene.js, the same hand-ported clone of the game's renderer used in the
// hero and wiki cards) for use as TikTok/Reels/Shorts source footage.
//
// It loads scene.js completely unmodified in a headless browser, sized to a 1080x1920
// canvas, lets Playwright record the page, then re-encodes the recording to an
// H.264 MP4 with ffmpeg-static (bundled binary, no system ffmpeg required).
//
// Usage:
//   node scripts/generate-tiktok-video.mjs --preset expand --seconds 10 --out out/expand.mp4
//   node scripts/generate-tiktok-video.mjs --all --seconds 10 --out-dir out/
//
// --speed (default 2) plays the captured motion back faster and shortens the output to
// match: --seconds 10 --speed 2 captures 10s of real motion and outputs a 5s clip at 2x.
// Pass --speed 1 for real-time playback.
//
// Presets are the same keys scene.js already ships (see PRESETS in client/public/scene.js):
// frontline, expand, sun, blackhole, clan, meteorite.
import { chromium } from "@playwright/test";
import { readFileSync, mkdirSync, existsSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import ffmpegPath from "ffmpeg-static";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_ROOT = resolve(__dirname, "..");
const SCENE_JS_PATH = join(CLIENT_ROOT, "public", "scene.js");

const WIDTH = 1080;
const HEIGHT = 1920;
const WARMUP_MS = 1500; // let the world simulation settle before the recording matters

const ALL_PRESETS = ["frontline", "expand", "sun", "blackhole", "clan", "meteorite"];

function parseArgs(argv) {
  const args = { seconds: 10, outDir: "out", preset: null, all: false, speed: 2 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--preset") args.preset = argv[++i];
    else if (a === "--seconds") args.seconds = Number(argv[++i]);
    else if (a === "--speed") args.speed = Number(argv[++i]);
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--out-dir") args.outDir = argv[++i];
    else if (a === "--all") args.all = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (args.seconds <= 0 || args.seconds > 10) {
    throw new Error(
      "--seconds must be between 0 and 10 (TikTok-length source clips only, measured before --speed is applied)",
    );
  }
  if (args.speed <= 0) {
    throw new Error("--speed must be greater than 0");
  }
  if (!args.all && !args.preset) {
    throw new Error("Pass --preset <name> or --all");
  }
  if (args.preset && !ALL_PRESETS.includes(args.preset)) {
    throw new Error(`Unknown preset "${args.preset}". Known presets: ${ALL_PRESETS.join(", ")}`);
  }
  return args;
}

/**
 * Every preset's `span`/`zoom` in scene.js is tuned for the wide hero/tile canvases the
 * landing page uses. A 9:16 canvas needs a different zoom to actually fill the frame
 * instead of leaving the preset's world stranded in a small box in the middle (see the
 * data-zoom-override hook in scene.js's measure()). Rather than hand-tuning and
 * duplicating a zoom number per preset here, pull each preset's own `span` out of
 * scene.js's source and derive one: the zoom that would cover the frame's width, boosted
 * by 40% so the vertical frame isn't mostly empty above/below, capped at whatever zoom
 * would cover the full height (so it never crops down to a single object).
 */
function zoomForPreset(sceneJs, preset, gridUnit) {
  const body = sceneJs.slice(sceneJs.indexOf(`${preset}: function`));
  const match = body.match(/span:\s*\{\s*x:\s*([\d.]+)\s*,\s*y:\s*([\d.]+)/);
  if (!match) throw new Error(`Could not find span for preset "${preset}" in scene.js`);
  const spanX = Number(match[1]);
  const spanY = Number(match[2]);
  const coverWidth = WIDTH / (spanX * gridUnit);
  const coverHeight = HEIGHT / (spanY * gridUnit);
  return Math.min(coverWidth * 1.4, coverHeight);
}

function gridUnitOf(sceneJs) {
  const match = sceneJs.match(/var GRID_UNIT\s*=\s*(\d+)/);
  if (!match) throw new Error("Could not find GRID_UNIT in scene.js");
  return Number(match[1]);
}

// Header/CTA text burned into the frame, not added as a separate ffmpeg pass: it's plain
// DOM on top of the canvas, so Playwright's video recording captures it with the same
// compositing the browser would use for any other page. Scrims behind both sit under the
// text regardless of preset, since some presets (frontline in particular) leave much less
// empty canvas at the top/bottom than others.
const OVERLAY_CSS = `
  .scrim { position: absolute; left: 0; right: 0; pointer-events: none; z-index: 1; }
  .scrim.top { top: 0; height: 420px; background: linear-gradient(to bottom, rgba(5,7,15,0.92), rgba(5,7,15,0)); }
  .scrim.bottom { bottom: 0; height: 360px; background: linear-gradient(to top, rgba(5,7,15,0.92), rgba(5,7,15,0)); }
  .header { position: absolute; top: 96px; left: 0; right: 0; z-index: 2; text-align: center;
    font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; font-weight: 700;
    font-size: 64px; letter-spacing: 2px; color: #eafcff; }
  .cta { position: absolute; bottom: 120px; left: 0; right: 0; z-index: 2; text-align: center;
    font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; font-size: 40px; color: #c0c0d0; }
  .cta b { color: #4dd8e8; font-weight: 700; }
`;

function harnessHtml(sceneJs, preset, zoom) {
  // scene.js is inlined rather than referenced by <script src>, so this works from a
  // file:// URL with no dev server and no relative-path guessing.
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; background: #05070f; overflow: hidden; }
  canvas { display: block; width: ${WIDTH}px; height: ${HEIGHT}px; }
  ${OVERLAY_CSS}
</style>
</head>
<body>
<canvas data-scene="${preset}" data-zoom-override="${zoom},${zoom}" width="${WIDTH}" height="${HEIGHT}"></canvas>
<div class="scrim top"></div>
<div class="scrim bottom"></div>
<div class="header">SWARM MMO</div>
<div class="cta">Play for free at <b>swarm-mmo.com</b></div>
<script>${sceneJs}</script>
</body>
</html>`;
}

async function recordPreset(browser, preset, seconds, speed, outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  const recordDir = outPath + ".recording";
  mkdirSync(recordDir, { recursive: true });

  const sceneJs = readFileSync(SCENE_JS_PATH, "utf8");
  const zoom = zoomForPreset(sceneJs, preset, gridUnitOf(sceneJs));
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    recordVideo: { dir: recordDir, size: { width: WIDTH, height: HEIGHT } },
  });
  const page = await context.newPage();
  await page.setContent(harnessHtml(sceneJs, preset, zoom), { waitUntil: "load" });

  // Let the preset's launch/reseed rules run for a bit so the recording starts mid-action
  // instead of on the static opening layout.
  await page.waitForTimeout(WARMUP_MS);
  await page.waitForTimeout(seconds * 1000);

  const video = page.video();
  await page.close();
  await context.close();

  const rawPath = await video.path();
  const webmPath = outPath.replace(/\.mp4$/, ".webm");
  renameSync(rawPath, webmPath);
  rmSync(recordDir, { recursive: true, force: true });

  // Re-encode: H.264 + yuv420p is what TikTok's upload pipeline expects; +faststart moves
  // the moov atom to the front so the file is playable while still uploading. Trimmed to
  // exactly `seconds` because the warmup wait means the raw capture starts from page load,
  // not from the point recording should "count". `setpts` runs after that trim, so `speed`
  // scales real recorded time rather than the pre-trim warmup: speed 2 turns `seconds`
  // seconds of captured motion into `seconds / 2` seconds of output.
  const ffmpegResult = spawnSync(
    ffmpegPath,
    [
      "-y",
      "-i",
      webmPath,
      "-ss",
      String(WARMUP_MS / 1000),
      "-t",
      String(seconds),
      "-vf",
      `scale=${WIDTH}:${HEIGHT}:flags=lanczos,setpts=PTS/${speed}`,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      "medium",
      "-crf",
      "18",
      "-movflags",
      "+faststart",
      "-an",
      outPath,
    ],
    { stdio: "inherit" },
  );
  if (ffmpegResult.status !== 0) {
    throw new Error(`ffmpeg failed for preset "${preset}" (exit ${ffmpegResult.status})`);
  }
  rmSync(webmPath, { force: true });
  return outPath;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(SCENE_JS_PATH)) {
    throw new Error(`scene.js not found at ${SCENE_JS_PATH}`);
  }

  const presets = args.all ? ALL_PRESETS : [args.preset];
  const browser = await chromium.launch();
  try {
    for (const preset of presets) {
      const outPath = args.all
        ? join(CLIENT_ROOT, args.outDir, `${preset}.mp4`)
        : resolve(CLIENT_ROOT, args.out ?? join(args.outDir, `${preset}.mp4`));
      const outSeconds = args.seconds / args.speed;
      console.log(
        `[${preset}] recording ${args.seconds}s at ${WIDTH}x${HEIGHT}, ${args.speed}x speed (${outSeconds}s output)...`,
      );
      await recordPreset(browser, preset, args.seconds, args.speed, outPath);
      console.log(`[${preset}] wrote ${outPath}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
