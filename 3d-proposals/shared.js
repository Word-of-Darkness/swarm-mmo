/*
 * Shared constants and camera math for the 3D proposals.
 *
 * Everything here is either copied from the game (with the source noted) or is the
 * candidate 3D implementation the proposals exist to evaluate. Nothing in this directory
 * is imported by the client build: these are design artifacts, in the style of
 * planet-proposals/ and body-proposals/.
 *
 * The constants are hand-copied, which is the same convention constants.ts:575-582 already
 * documents for the three ported renderers. If one of them moves, it moves here too.
 */
export * as THREE from "./vendor/three.module.min.js";
import * as T from "./vendor/three.module.min.js";

// ── Game palette (client/src/constants.ts:318-384) ────────────────────────────
export const BG_COLOR = "#08080f";
export const GRID_COLOR = "#1a1a30";
export const CYAN = "#00e5ff";
export const PINK = "#ff2d78";
export const NEUTRAL_COLOR = "#33334e";
export const NEUTRAL_RING = "#5c5c8c";
export const NEUTRAL_TEXT = "#7878b8";
export const TEXT_COLOR = "#c0c0d0";
export const METEORITE_COLOR = "#ffb648";
export const FONT_FAMILY = "'Helvetica Neue', Helvetica, Arial, sans-serif";

/** client/src/constants.ts:356 */
export const hueToColor = (hue) => `hsl(${hue}, 80%, 60%)`;

// Planet interior fills (GameCanvas.tsx:2662-2673). These are the ambient floor the lit
// impostor must never go below: that is the acceptance criterion for the shading.
export const FILL_MINE = "#0a1a2a";
export const FILL_OTHER = "#1a0a1a";

// ── Game geometry (client/src/constants.ts) ───────────────────────────────────
export const GRID_UNIT = 120;          // :1
export const PLANET_RADIUS = 38;       // :583
export const SUN_BODY_RADIUS_PX = 48;  // :592
export const SUN_RADIUS = 8;           // influence radius, grid units (balance.json)
export const MAX_LEVEL = 10;
export const GALAXY_RADIUS = 256;      // grid units (balance.json)
export const GALAXY_MIN_SEPARATION = 2048;

// ── LOD ladder (constants.ts:122-153, GameCanvas.tsx:200/208) ─────────────────
export const MAX_ZOOM = 5;
export const COSMETIC_LOD_ZOOM = 0.4;
export const PLANET_GAUGE_LOD_ZOOM = 0.33;
export const ZOOMED_OUT_GRID_THRESHOLD = 0.12;
export const GALAXY_VIEW_ZOOM = 0.03;
export const GALAXY_DISK_ZOOM = 0.002;
export const MIN_ZOOM = 0.0002;

// ── Candidate 3D constants (this is what the proposals are choosing) ──────────
export const DEFAULT_FOV = 22;    // degrees, vertical. See camera.html.
export const DEFAULT_TILT = 35;   // degrees off top-down. See camera.html.

/**
 * The tilt ladder: tilt when you are looking at objects, flat when you are looking at a
 * map, tilt again at the galaxy-disk tier. Returns degrees of tilt away from top-down.
 * Pure, so it is the thing a unit test would pin.
 */
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export function tiltForZoom(zoom, maxTilt = DEFAULT_TILT, diskTilt = 57) {
  if (zoom >= COSMETIC_LOD_ZOOM) return maxTilt;
  if (zoom >= ZOOMED_OUT_GRID_THRESHOLD) {
    // Ease to flat across the band where bodies stop being objects and become a map.
    return maxTilt * smoothstep(ZOOMED_OUT_GRID_THRESHOLD, COSMETIC_LOD_ZOOM, zoom);
  }
  if (zoom >= GALAXY_DISK_ZOOM) return 0;
  // Disk view: tilt back up so a galaxy reads as a disk in a plane.
  return diskTilt * smoothstep(GALAXY_DISK_ZOOM / 6, GALAXY_DISK_ZOOM, zoom);
}

// ── Camera ────────────────────────────────────────────────────────────────────
//
// The play plane is y = 0 in three.js space. Game (gx, gy) maps to (gx, 0, gy), so game
// +y runs "down-screen" exactly as it does in the 2D renderer.
//
// tilt is degrees away from top-down: 0 reproduces the 2D affine transform, 90 would be
// the horizon. yaw rotates about the plane normal.
//
// The contract that makes this swappable with the 2D renderer: at tilt 0 the projected
// scale at the focus point is exactly `zoom`, so one world px is one screen px times zoom,
// which is what GameCanvas.tsx:850-874 computes.

export const gameToWorld = (gx, gy) => new T.Vector3(gx, 0, gy);

/** Distance that puts the focus plane at exactly `zoom` pixels per world unit. */
export function eyeDistance(zoom, viewH, fovDeg) {
  return (viewH / 2) / (zoom * Math.tan((fovDeg * Math.PI / 180) / 2));
}

/**
 * Place a three.js PerspectiveCamera for the given game camera.
 * cam = { x, y, zoom, yaw, tilt } with yaw/tilt in degrees.
 */
export function placeCamera(camera, cam, viewW, viewH, fovDeg = DEFAULT_FOV) {
  const tilt = (cam.tilt ?? 0) * Math.PI / 180;
  const yaw = (cam.yaw ?? 0) * Math.PI / 180;
  const d = eyeDistance(cam.zoom, viewH, fovDeg);
  const target = new T.Vector3(cam.x, 0, cam.y);

  // Tilt pulls the eye toward +z (down-screen) and lowers it, so the far ground runs
  // up-screen and no horizon is ever framed. cos(tilt) is the height term.
  const st = Math.sin(tilt), ct = Math.cos(tilt);
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const dir = new T.Vector3(st * sy, ct, st * cy);      // target -> eye, unit
  const up = new T.Vector3(-ct * sy, st, -ct * cy);     // orthogonal to dir by construction

  camera.fov = fovDeg;
  camera.aspect = viewW / viewH;
  camera.near = Math.max(0.01, d * 0.001);
  camera.far = d * 40;
  camera.position.copy(target).addScaledVector(dir, d);
  camera.up.copy(up);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

/**
 * Project a game point to CSS pixels. Returns null when the point is behind the camera.
 * `scale` is the local pixels-per-world-unit there, which is what every screen-space
 * counter-scale in the 2D renderer must switch to (GameCanvas.tsx:2468-2470 uses the
 * global zoom today, which is only correct with no tilt).
 */
export function worldToScreen(camera, gx, gy, viewW, viewH, fovDeg = DEFAULT_FOV) {
  const p = new T.Vector3(gx, 0, gy);
  const inView = p.clone().applyMatrix4(camera.matrixWorldInverse);
  if (inView.z > -1e-6) return null;                  // at or behind the eye
  const ndc = p.clone().project(camera);
  const scale = (viewH / 2) / (Math.tan((fovDeg * Math.PI / 180) / 2) * -inView.z);
  return {
    sx: (ndc.x * 0.5 + 0.5) * viewW,
    sy: (-ndc.y * 0.5 + 0.5) * viewH,
    scale,
    depth: -inView.z,
  };
}

/**
 * Screen pixels to the point on the play plane, or null past the horizon. This is the
 * closed-form ray/plane intersection that replaces screenToWorld — no raycaster, because
 * every body sits at y = 0.
 */
export function screenToGround(camera, sx, sy, viewW, viewH) {
  const ndc = new T.Vector3((sx / viewW) * 2 - 1, -(sy / viewH) * 2 + 1, 0.5);
  ndc.unproject(camera);
  const origin = camera.position;
  const dir = ndc.sub(origin).normalize();
  if (Math.abs(dir.y) < 1e-9) return null;            // parallel to the plane
  const t = -origin.y / dir.y;
  if (t <= 0) return null;                            // plane is behind the camera
  return { x: origin.x + dir.x * t, y: origin.z + dir.z * t, t };
}

/**
 * The ground footprint of the frustum, as the four screen corners cast onto the plane
 * plus their AABB. A corner that misses the plane is clamped to `maxDist` world units
 * from the focus — that clamp is not cosmetic: without it the far corners diverge as tilt
 * rises and the client would ask the server to stream an unbounded region.
 */
export function groundFootprint(camera, cam, viewW, viewH, maxDist) {
  const limit = maxDist ?? (viewH / cam.zoom) * 2;
  const corners = [[0, 0], [viewW, 0], [viewW, viewH], [0, viewH]].map(([sx, sy]) => {
    const g = screenToGround(camera, sx, sy, viewW, viewH);
    if (!g) {
      // Missed the plane: fall back to the clamp radius along the screen direction.
      const ang = Math.atan2(sy - viewH / 2, sx - viewW / 2);
      return { x: cam.x + Math.cos(ang) * limit, y: cam.y + Math.sin(ang) * limit, clamped: true };
    }
    const dx = g.x - cam.x, dy = g.y - cam.y;
    const dist = Math.hypot(dx, dy);
    if (dist > limit) {
      return { x: cam.x + (dx / dist) * limit, y: cam.y + (dy / dist) * limit, clamped: true };
    }
    return { x: g.x, y: g.y, clamped: false };
  });
  const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  return {
    corners,
    minX, maxX, minY, maxY,
    width: maxX - minX,
    height: maxY - minY,
    area: (maxX - minX) * (maxY - minY),
    anyClamped: corners.some((c) => c.clamped),
  };
}

// ── The galaxy density field ──────────────────────────────────────────────────
//
// A direct port of galaxy_density (server/spacetimedb/src/lib.rs:1767-1798) and its
// constants (lib.rs:179-195). This is the JS reference implementation; galaxy-disk.html
// checks the GLSL against it.
//
// One deliberate deviation, and it is the only one: the server's clumping term runs the
// world seed through a u64 splitmix hash into a Perlin field (lib.rs:1727-1736). GLSL ES
// has no u64, and the term only modulates density by 0.6..1.0, so the shader uses a value
// noise of the same frequency instead. The spiral structure — which is what these pages
// are judging — is exact.

export const MAX_SPAWN_PROBABILITY = 0.5;
export const GALAXY_RADIAL_SCALE_FRAC = 0.4;
export const GALAXY_ARMS_MIN = 3;
export const GALAXY_ARMS_MAX = 7;
export const GALAXY_ARM_PITCH_TAN = 0.30;
export const GALAXY_ARM_INNER_RADIUS = 40.0;
export const GALAXY_ARM_WINDING_N = 2;
export const GALAXY_ARM_FLOOR = 0.05;
export const GALAXY_BULGE_SCALE_FRAC = 0.14;
export const GALAXY_MIN_DENSITY = 0.02;
export const NOISE_FREQUENCY = 0.1;

/** lib.rs:1756 — arm count in [MIN, MAX], from the galaxy's own seed. */
export function galaxyArms(seed) {
  // The Rust is a u64 splitmix step; BigInt keeps it faithful for the reference port.
  let h = (BigInt(seed) * 0x9E3779B97F4A7C15n) & 0xFFFFFFFFFFFFFFFFn;
  h ^= h >> 29n;
  const span = BigInt(GALAXY_ARMS_MAX - GALAXY_ARMS_MIN + 1);
  return GALAXY_ARMS_MIN + Number(h % span);
}

/**
 * lib.rs:1767, without the Perlin clumping term (see the note above). Returns the spawn
 * probability in [0, MAX_SPAWN_PROBABILITY], or 0 outside the disk / below the floor.
 * `r` and the coordinates are in grid units.
 */
export function galaxyDensityStructure(x, y, arms) {
  const r = Math.hypot(x, y);
  if (r > GALAXY_RADIUS) return 0;
  const radial = Math.exp(-r / (GALAXY_RADIAL_SCALE_FRAC * GALAXY_RADIUS));
  let arm = 1;
  if (arms !== 0) {
    const theta = Math.atan2(y, x);
    const logSpiral = Math.log(Math.max(r, 1) / GALAXY_ARM_INNER_RADIUS) / GALAXY_ARM_PITCH_TAN;
    const s = 0.5 * arms * (logSpiral - theta) + Math.PI / 4;
    const ridge = Math.pow(Math.sin(s), 2 * GALAXY_ARM_WINDING_N);
    arm = GALAXY_ARM_FLOOR + (1 - GALAXY_ARM_FLOOR) * ridge;
  }
  const bulge = Math.exp(-r / (GALAXY_BULGE_SCALE_FRAC * GALAXY_RADIUS));
  const structure = Math.max(arm, bulge);
  const density = MAX_SPAWN_PROBABILITY * radial * structure;
  return density < GALAXY_MIN_DENSITY ? 0 : density;
}

/** The same field as a GLSL chunk, for the pages that evaluate it per pixel. */
export const GALAXY_DENSITY_GLSL = /* glsl */ `
const float GALAXY_RADIUS            = ${GALAXY_RADIUS.toFixed(1)};
const float RADIAL_SCALE_FRAC        = ${GALAXY_RADIAL_SCALE_FRAC.toFixed(4)};
const float ARM_PITCH_TAN            = ${GALAXY_ARM_PITCH_TAN.toFixed(4)};
const float ARM_INNER_RADIUS         = ${GALAXY_ARM_INNER_RADIUS.toFixed(1)};
const int   ARM_WINDING_N            = ${GALAXY_ARM_WINDING_N};
const float ARM_FLOOR                = ${GALAXY_ARM_FLOOR.toFixed(4)};
const float BULGE_SCALE_FRAC         = ${GALAXY_BULGE_SCALE_FRAC.toFixed(4)};
const float MAX_SPAWN_PROBABILITY    = ${MAX_SPAWN_PROBABILITY.toFixed(4)};
const float MIN_DENSITY              = ${GALAXY_MIN_DENSITY.toFixed(4)};
const float NOISE_FREQUENCY          = ${NOISE_FREQUENCY.toFixed(4)};

// Value noise standing in for the server's seeded Perlin field. Same frequency, same
// 0.6..1.0 amplitude; see the note in shared.js for why it is not the identical hash.
float vhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(vhash(i), vhash(i + vec2(1, 0)), u.x),
             mix(vhash(i + vec2(0, 1)), vhash(i + vec2(1, 1)), u.x), u.y);
}

// p is in grid units, relative to the galaxy centre.
float galaxyDensity(vec2 p, float arms, float seed) {
  float r = length(p);
  if (r > GALAXY_RADIUS) return 0.0;
  float radial = exp(-r / (RADIAL_SCALE_FRAC * GALAXY_RADIUS));
  float arm = 1.0;
  if (arms > 0.5) {
    float theta = atan(p.y, p.x);
    float logSpiral = log(max(r, 1.0) / ARM_INNER_RADIUS) / ARM_PITCH_TAN;
    float s = 0.5 * arms * (logSpiral - theta) + 0.7853981634;
    // sin^(2N). Written as pow(sin^2, N) because GLSL's pow() is undefined for a
    // negative base, and sin(s) is negative half the time — the direct transliteration
    // of Rust's .powi(2 * N) yields NaN and the whole disc vanishes.
    float sn = sin(s);
    float ridge = pow(sn * sn, float(ARM_WINDING_N));
    arm = ARM_FLOOR + (1.0 - ARM_FLOOR) * ridge;
  }
  float bulge = exp(-r / (BULGE_SCALE_FRAC * GALAXY_RADIUS));
  float structure = max(arm, bulge);
  float texture = 0.6 + 0.4 * vnoise((p + vec2(seed)) * NOISE_FREQUENCY);
  float density = MAX_SPAWN_PROBABILITY * radial * structure * texture;
  return density < MIN_DENSITY ? 0.0 : density;
}
`;

// ── Small helpers the pages share ─────────────────────────────────────────────

/** Device-pixel-ratio-aware canvas sizing, capped at 2 as the game does. */
export function sizeCanvas(canvas, cssW, cssH) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = cssW + "px";
  canvas.style.height = cssH + "px";
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  return dpr;
}

/** Wire a range input to a label and a callback. */
export function slider(id, onChange, format = (v) => v) {
  const el = document.getElementById(id);
  const out = document.getElementById(id + "-val");
  const fire = () => {
    const v = parseFloat(el.value);
    if (out) out.textContent = format(v);
    onChange(v);
  };
  el.addEventListener("input", fire);
  fire();
  return el;
}

/** A deterministic PRNG, so a page looks the same every reload. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * A plausible galaxy of planets, sampled from the real density field by rejection, so the
 * scenes on these pages have the clustering the game actually produces.
 */
export function samplePlanets(count, arms, seed, radius = GALAXY_RADIUS) {
  const rand = rng(seed);
  const out = [];
  let guard = 0;
  while (out.length < count && guard < count * 400) {
    guard++;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * radius;
    const x = Math.round(Math.cos(a) * r);
    const y = Math.round(Math.sin(a) * r);
    const d = galaxyDensityStructure(x, y, arms);
    if (d <= 0) continue;
    if (rand() > d / MAX_SPAWN_PROBABILITY) continue;
    out.push({ x, y, level: 1 + Math.floor(rand() * MAX_LEVEL), probes: Math.floor(rand() * 900) + 1 });
  }
  return out;
}
