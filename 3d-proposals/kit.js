/*
 * Scene kit for the 3D proposals: the candidate implementations of the things every page
 * needs to show. This is where the actual proposal lives; the pages are thin harnesses
 * around it.
 *
 * Deliberately close to what would ship, so that measuring here means something:
 * everything is instanced, the grid is an analytic shader rather than a line list, and
 * all text goes on a 2D overlay driven by the projection rather than into the GL scene.
 */
import * as THREE from "./vendor/three.module.min.js";
import {
  GRID_UNIT, GRID_COLOR, BG_COLOR, PLANET_RADIUS, MAX_LEVEL,
  FILL_MINE, FILL_OTHER, NEUTRAL_COLOR, NEUTRAL_RING, NEUTRAL_TEXT,
  worldToScreen, DEFAULT_FOV, FONT_FAMILY,
} from "./shared.js";

const c3 = (hex) => new THREE.Color(hex);

// ── Ground grid ───────────────────────────────────────────────────────────────
//
// The 2D renderer draws the grid as a line list and doubles the spacing whenever a cell
// falls under 6 screen px (GameCanvas.tsx:2033-2059). Under tilt that aliases badly at the
// far end, because one line can cover many pixels of depth. This is the same rule written
// as a fragment shader: the octave comes from the screen-space derivative of world
// position, and consecutive octaves cross-fade instead of snapping.
//
// The plane is deliberately finite and faded radially around the focus point. There is no
// horizon: the grid dies into BG_COLOR well before the geometric one, so the map never
// acquires a "down".

export function makeGrid({ fadeStart = 0.55, fadeEnd = 1.0, minPx = 6 } = {}) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uFocus:     { value: new THREE.Vector2(0, 0) },
      uReach:     { value: 40000 },
      uColor:     { value: c3(GRID_COLOR) },
      uMinPx:     { value: minPx },
      uFadeStart: { value: fadeStart },
      uFadeEnd:   { value: fadeEnd },
      uVoidPos:   { value: new THREE.Vector2(1e9, 1e9) },
      uVoidReach: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec2 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vWorld;
      uniform vec2  uFocus;
      uniform float uReach, uMinPx, uFadeStart, uFadeEnd;
      uniform vec3  uColor;
      uniform vec2  uVoidPos;
      uniform float uVoidReach;

      const float GRID_UNIT = ${GRID_UNIT.toFixed(1)};

      // Coverage of the nearest line of a grid of the given cell size, antialiased by the
      // pixel footprint. 1 on a line, 0 between them.
      float lineCoverage(vec2 p, float cell) {
        vec2 q = p / cell;
        vec2 g = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), 1e-8);
        return 1.0 - min(min(g.x, g.y), 1.0);
      }

      void main() {
        // World units per pixel here. Under perspective this grows with depth, which is
        // exactly what picks a coarser octave toward the far edge.
        float upp = max(length(dFdx(vWorld)), length(dFdy(vWorld)));

        // The continuous form of "double the spacing until a cell clears uMinPx".
        float lod = max(0.0, log2(upp * uMinPx / GRID_UNIT));
        float l0 = floor(lod);
        float f  = lod - l0;
        float c0 = GRID_UNIT * exp2(l0);

        float g = mix(lineCoverage(vWorld, c0), lineCoverage(vWorld, c0 * 2.0), f);

        // Radial fade around the focus, not linear depth fog: panning must not swing the
        // fade edge around the screen.
        float d = distance(vWorld, uFocus) / uReach;
        float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, d);

        // A black hole darkens the grid as a term here rather than as a translucent disc
        // drawn over it, which would leave a visible circular seam against the octave
        // crossfade (GameCanvas.tsx:2244-2255 is the 2D version).
        float voidT = uVoidReach > 0.0
          ? 1.0 - smoothstep(0.0, uVoidReach, distance(vWorld, uVoidPos))
          : 0.0;

        float a = g * fade * (1.0 - voidT);
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.rotation.x = -Math.PI / 2;   // into the y = 0 play plane
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;

  /** Keep the plane covering the visible ground and centred on the focus. */
  mesh.sync = (focusX, focusY, reach) => {
    mesh.position.set(focusX, 0, focusY);
    mesh.scale.set(reach * 2.2, reach * 2.2, 1);
    mat.uniforms.uFocus.value.set(focusX, focusY);
    mat.uniforms.uReach.value = reach;
  };
  mesh.setVoid = (x, y, reach) => {
    mat.uniforms.uVoidPos.value.set(x, y);
    mat.uniforms.uVoidReach.value = reach;
  };
  return mesh;
}

// ── Bodies: camera-facing lit impostors ───────────────────────────────────────
//
// A sphere's silhouette is a circle from every angle, so a camera-facing quad with a
// lit-sphere fragment shader is geometrically exact, not an approximation. It differs from
// real geometry only in self-shadowing onto neighbours, which coplanar bodies never do.
// Two triangles per body instead of a few hundred.
//
// The shading rule that matters: the ambient floor equals today's flat fill, so the
// darkest a planet can get is exactly what the 2D renderer draws. The change is strictly
// additive and nothing ends up less legible than it is now.

const BODY_VERT = /* glsl */`
  attribute vec3  iPos;      // world position (y is the plane, always 0 for bodies)
  attribute float iRadius;   // world-space radius
  attribute vec3  iColor;    // owner colour
  attribute vec3  iFill;     // ambient floor: today's flat fill
  attribute float iEmissive; // 0 = lit body (planet), 1 = emissive (sun)
  varying vec2  vUv;
  varying vec3  vColor;
  varying vec3  vFill;
  varying float vEmissive;
  void main() {
    vUv = position.xy * 2.0;
    vColor = iColor;
    vFill = iFill;
    vEmissive = iEmissive;
    // Billboard: offset in view space so the quad always faces the camera.
    vec4 centre = viewMatrix * vec4(iPos, 1.0);
    centre.xy += position.xy * 2.0 * iRadius;
    gl_Position = projectionMatrix * centre;
  }
`;

const BODY_FRAG = /* glsl */`
  precision highp float;
  varying vec2  vUv;
  varying vec3  vColor;
  varying vec3  vFill;
  varying float vEmissive;
  uniform vec3  uLightDir;   // world space, fixed. Not camera-relative: see lighting.html
  uniform float uAmbient;
  uniform float uRim;
  uniform float uLit;        // 0 = flat fill (the 2D look), 1 = full shading

  void main() {
    float d2 = dot(vUv, vUv);
    if (d2 > 1.0) discard;                       // outside the disc
    // Reconstruct the sphere normal from the quad UV. This is what makes it exact.
    vec3 n = vec3(vUv, sqrt(max(0.0, 1.0 - d2)));

    if (vEmissive > 0.5) {
      // Suns are unlit and full-strength, with a slight limb brightening.
      float limb = 0.85 + 0.15 * n.z;
      gl_FragColor = vec4(vColor * limb, 1.0);
      return;
    }

    float lambert = max(0.0, dot(normalize(n), normalize(uLightDir)));
    // Fresnel rim so an unowned dark planet does not vanish against #08080f.
    float rim = pow(1.0 - n.z, 3.0) * uRim;

    vec3 lit = vFill + vColor * (uAmbient + lambert * (1.0 - uAmbient)) * 0.55;
    vec3 col = mix(vFill, lit, uLit) + vColor * rim * uLit;
    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * An instanced pool of bodies. `capacity` is fixed; `set(i, ...)` fills it and `commit(n)`
 * uploads. One draw call for every planet on screen.
 */
export function makeBodies(capacity, { lightDir = [-0.45, 0.70, -0.55], ambient = 0.25, rim = 0.35 } = {}) {
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.attributes.position = quad.attributes.position;
  geo.attributes.uv = quad.attributes.uv;

  const pos = new Float32Array(capacity * 3);
  const rad = new Float32Array(capacity);
  const col = new Float32Array(capacity * 3);
  const fil = new Float32Array(capacity * 3);
  const emi = new Float32Array(capacity);

  const aPos = new THREE.InstancedBufferAttribute(pos, 3);
  const aRad = new THREE.InstancedBufferAttribute(rad, 1);
  const aCol = new THREE.InstancedBufferAttribute(col, 3);
  const aFil = new THREE.InstancedBufferAttribute(fil, 3);
  const aEmi = new THREE.InstancedBufferAttribute(emi, 1);
  [aPos, aRad, aCol, aFil, aEmi].forEach((a) => (a.setUsage(THREE.DynamicDrawUsage)));
  geo.setAttribute("iPos", aPos);
  geo.setAttribute("iRadius", aRad);
  geo.setAttribute("iColor", aCol);
  geo.setAttribute("iFill", aFil);
  geo.setAttribute("iEmissive", aEmi);

  const mat = new THREE.ShaderMaterial({
    vertexShader: BODY_VERT,
    fragmentShader: BODY_FRAG,
    uniforms: {
      uLightDir: { value: new THREE.Vector3(...lightDir) },
      uAmbient:  { value: ambient },
      uRim:      { value: rim },
      uLit:      { value: 1 },
    },
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const tmp = new THREE.Color();
  mesh.set = (i, gx, gy, radius, colorCss, fillCss, emissive = 0) => {
    pos[i * 3] = gx; pos[i * 3 + 1] = 0; pos[i * 3 + 2] = gy;
    rad[i] = radius;
    tmp.set(colorCss); col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    tmp.set(fillCss);  fil[i * 3] = tmp.r; fil[i * 3 + 1] = tmp.g; fil[i * 3 + 2] = tmp.b;
    emi[i] = emissive;
  };
  mesh.commit = (n) => {
    geo.instanceCount = n;
    [aPos, aRad, aCol, aFil, aEmi].forEach((a) => (a.needsUpdate = true));
  };
  mesh.uniforms = mat.uniforms;
  return mesh;
}

// ── Rings: one instanced arc program for every ring in the game ───────────────
//
// The level gauge tick, the production clock, the affordability pulse, the automation
// ring, the meteorite countdown, the selection ring, the sun halo and the black-hole
// accretion arcs are all "an arc of a circle around a body, at radius k, with a colour, a
// width, a start angle and a span". One program, one buffer, one draw call, instead of the
// six separate passes the 2D renderer needs.
//
// `inPlane` decides whether the ring is billboarded (stays a perfect circle on screen, so
// the gauge is still countable) or lies flat in the play plane (so it foreshortens into an
// ellipse, which is what sells the accretion disc and the sun's influence radius).

export function makeRings(capacity) {
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.attributes.position = quad.attributes.position;

  const pos = new Float32Array(capacity * 3);
  const spec = new Float32Array(capacity * 4);  // radius, width, startAngle, span
  const col = new Float32Array(capacity * 4);   // rgb + alpha
  const flag = new Float32Array(capacity);      // 0 billboard, 1 in-plane

  const aPos = new THREE.InstancedBufferAttribute(pos, 3);
  const aSpec = new THREE.InstancedBufferAttribute(spec, 4);
  const aCol = new THREE.InstancedBufferAttribute(col, 4);
  const aFlag = new THREE.InstancedBufferAttribute(flag, 1);
  [aPos, aSpec, aCol, aFlag].forEach((a) => a.setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("iPos", aPos);
  geo.setAttribute("iSpec", aSpec);
  geo.setAttribute("iColor", aCol);
  geo.setAttribute("iFlag", aFlag);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // In-plane rings remap the quad's local XY onto world XZ, which reverses the winding
    // and would otherwise be culled as back-facing when seen from above.
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec3 iPos;
      attribute vec4 iSpec;
      attribute vec4 iColor;
      attribute float iFlag;
      varying vec2  vLocal;
      varying vec4  vSpec;
      varying vec4  vColor;
      void main() {
        vSpec = iSpec; vColor = iColor;
        float outer = iSpec.x + iSpec.y;
        vLocal = position.xy * 2.0 * outer;
        if (iFlag > 0.5) {
          // Lying in the play plane: foreshortens under tilt into a true ellipse.
          vec3 wp = iPos + vec3(position.x * 2.0 * outer, 0.0, position.y * 2.0 * outer);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        } else {
          // Billboarded: stays a perfect circle on screen, so ticks stay countable.
          vec4 centre = viewMatrix * vec4(iPos, 1.0);
          centre.xy += position.xy * 2.0 * outer;
          gl_Position = projectionMatrix * centre;
        }
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vLocal;
      varying vec4 vSpec;
      varying vec4 vColor;
      void main() {
        float r = length(vLocal);
        // Signed distance to the ring band, antialiased by the pixel footprint.
        float band = abs(r - vSpec.x) - vSpec.y * 0.5;
        float aa = fwidth(band) + 1e-6;
        float cov = 1.0 - smoothstep(-aa, aa, band);
        if (cov <= 0.002) discard;
        // Angular span: 0..TAU measured clockwise from the top, matching the 2D gauge.
        if (vSpec.w < 6.2831) {
          float a = atan(vLocal.x, -vLocal.y);
          if (a < 0.0) a += 6.28318530718;
          float rel = a - vSpec.z;
          if (rel < 0.0) rel += 6.28318530718;
          if (rel > vSpec.w) discard;
        }
        gl_FragColor = vec4(vColor.rgb, vColor.a * cov);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;

  const tmp = new THREE.Color();
  mesh.set = (i, gx, gy, radius, width, colorCss, alpha, startAngle = 0, span = Math.PI * 2, inPlane = false) => {
    pos[i * 3] = gx; pos[i * 3 + 1] = 0; pos[i * 3 + 2] = gy;
    spec[i * 4] = radius; spec[i * 4 + 1] = width; spec[i * 4 + 2] = startAngle; spec[i * 4 + 3] = span;
    tmp.set(colorCss);
    col[i * 4] = tmp.r; col[i * 4 + 1] = tmp.g; col[i * 4 + 2] = tmp.b; col[i * 4 + 3] = alpha;
    flag[i] = inPlane ? 1 : 0;
  };
  mesh.commit = (n) => {
    geo.instanceCount = n;
    [aPos, aSpec, aCol, aFlag].forEach((a) => (a.needsUpdate = true));
  };
  return mesh;
}

// ── Lines: instanced segments expanded to a screen-space width ────────────────
//
// three.js (like WebGL generally) ignores lineWidth, so every line in the game has to be
// real geometry. Rather than build ribbons in world space, each segment is one instanced
// quad whose two ends are projected and then offset perpendicular *in screen space*. That
// gives a constant pixel width at every zoom and tilt, exactly as Canvas2D's lineWidth
// does, and it sidesteps the winding problem that catches anything lying flat in the plane.
//
// Serves swarm paths, automation dashes, the strategic and logistics map lines, and the
// drag line. Endpoints carry a y, so a swarm can arc above the plane while its ground line
// stays on it.

export function makeLines(capacity) {
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.attributes.position = quad.attributes.position;

  const from = new Float32Array(capacity * 3);
  const to = new Float32Array(capacity * 3);
  const col = new Float32Array(capacity * 4);
  const wid = new Float32Array(capacity);

  const aFrom = new THREE.InstancedBufferAttribute(from, 3);
  const aTo = new THREE.InstancedBufferAttribute(to, 3);
  const aCol = new THREE.InstancedBufferAttribute(col, 4);
  const aWid = new THREE.InstancedBufferAttribute(wid, 1);
  [aFrom, aTo, aCol, aWid].forEach((a) => a.setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("iFrom", aFrom);
  geo.setAttribute("iTo", aTo);
  geo.setAttribute("iColor", aCol);
  geo.setAttribute("iWidth", aWid);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uHalf: { value: new THREE.Vector2(1, 1) } },
    vertexShader: /* glsl */`
      attribute vec3 iFrom;
      attribute vec3 iTo;
      attribute vec4 iColor;
      attribute float iWidth;
      varying vec4 vC;
      uniform vec2 uHalf;                       // half the viewport, in CSS pixels
      void main() {
        vC = iColor;
        mat4 vp = projectionMatrix * viewMatrix;
        vec4 c0 = vp * vec4(iFrom, 1.0);
        vec4 c1 = vp * vec4(iTo, 1.0);
        // Screen positions of the two ends, guarding against a division by zero when an
        // endpoint sits on the eye plane.
        vec2 s0 = c0.xy / max(abs(c0.w), 1e-5) * sign(c0.w) * uHalf;
        vec2 s1 = c1.xy / max(abs(c1.w), 1e-5) * sign(c1.w) * uHalf;
        vec2 d = s1 - s0;
        float len = max(length(d), 1e-5);
        vec2 nrm = vec2(-d.y, d.x) / len;
        float t = position.x + 0.5;             // 0 at iFrom, 1 at iTo
        vec4 c = mix(c0, c1, t);
        vec2 offPx = nrm * (position.y * iWidth);
        c.xy += offPx / uHalf * c.w;
        gl_Position = c;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec4 vC;
      void main() { gl_FragColor = vC; }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  const tmp = new THREE.Color();
  /** Endpoints are (x, height, y) in game coordinates; height 0 is the play plane. */
  mesh.set = (i, x0, h0, y0, x1, h1, y1, colorCss, alpha, widthPx) => {
    from[i * 3] = x0; from[i * 3 + 1] = h0; from[i * 3 + 2] = y0;
    to[i * 3] = x1; to[i * 3 + 1] = h1; to[i * 3 + 2] = y1;
    tmp.set(colorCss);
    col[i * 4] = tmp.r; col[i * 4 + 1] = tmp.g; col[i * 4 + 2] = tmp.b; col[i * 4 + 3] = alpha;
    wid[i] = widthPx;
  };
  mesh.commit = (n, viewW, viewH) => {
    geo.instanceCount = n;
    mat.uniforms.uHalf.value.set(viewW / 2, viewH / 2);
    [aFrom, aTo, aCol, aWid].forEach((a) => (a.needsUpdate = true));
  };
  return mesh;
}

// ── Starfield ─────────────────────────────────────────────────────────────────
//
// Three parallax layers well behind the play plane. Monochrome, always: colour is
// ownership, and a coloured star would read as a body. This is most of the "3D space"
// feeling for almost nothing, and it is the piece both the game and scene.js lack.

export function makeStarfield(counts = [700, 500, 300], factors = [0.02, 0.06, 0.14], seedFn) {
  const group = new THREE.Object3D();
  const layers = [];
  counts.forEach((n, li) => {
    const p = new Float32Array(n * 3);
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      p[i * 3] = (seedFn() - 0.5) * 2;
      p[i * 3 + 1] = (seedFn() - 0.5) * 2;
      p[i * 3 + 2] = 0;
      a[i] = 0.15 + seedFn() * 0.25 + li * 0.03;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute("aAlpha", new THREE.Float32BufferAttribute(a, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uSize: { value: 1.6 }, uOpacity: { value: 1 } },
      vertexShader: /* glsl */`
        attribute float aAlpha;
        varying float vA;
        uniform float uSize;
        void main() {
          vA = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = uSize;
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        varying float vA;
        uniform float uOpacity;
        void main() { gl_FragColor = vec4(vec3(0.85, 0.87, 1.0), vA * uOpacity); }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = -20;
    group.add(pts);
    layers.push({ pts, mat, factor: factors[li] });
  });

  /** Park each layer behind the focus, offset by its parallax factor. */
  group.sync = (cam, camera, spread) => {
    layers.forEach(({ pts, factor }) => {
      pts.position.set(cam.x * (1 - factor), -spread * 0.9, cam.y * (1 - factor));
      pts.scale.set(spread * 3, spread * 3, 1);
      pts.quaternion.copy(camera.quaternion);
    });
  };
  group.setOpacity = (o) => layers.forEach(({ mat }) => (mat.uniforms.uOpacity.value = o));
  return group;
}

// ── Label overlay ─────────────────────────────────────────────────────────────
//
// Every piece of text in the game stays on a 2D canvas above the GL one, positioned by the
// projection. This is the single biggest de-risking decision in the port: the existing
// text and readout code survives nearly verbatim, and it avoids an MSDF atlas while
// keeping i18n and font fallback working.
//
// The one thing that must change: font size comes from the body's *projected* radius, not
// from a constant, because under perspective that varies with depth.

export class LabelLayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.drawn = 0;
  }
  begin(dpr) {
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(dpr, dpr);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    this.drawn = 0;
  }
  /**
   * A body's probe count and level, sized from its projected radius. Returns false when
   * the body is off-screen or too small to be worth a glyph.
   */
  body(camera, gx, gy, worldRadius, probes, level, color, viewW, viewH, fov, opts = {}) {
    const p = worldToScreen(camera, gx, gy, viewW, viewH, fov);
    if (!p) return false;
    if (p.sx < -60 || p.sy < -60 || p.sx > viewW + 60 || p.sy > viewH + 60) return false;
    const rPx = worldRadius * p.scale;
    // The digit's legibility floor. Below this the 2D renderer still draws text nobody can
    // read; see the note on tier 3 in the plan.
    if (rPx < (opts.minRadiusPx ?? 12)) return false;
    const ctx = this.ctx;
    const probePx = Math.max(9, rPx * 0.55);
    ctx.font = `${probePx.toFixed(1)}px ${FONT_FAMILY}`;
    ctx.fillStyle = color;
    ctx.fillText(String(probes), p.sx, p.sy);
    if (level != null && rPx >= (opts.levelRadiusPx ?? 16)) {
      const levelPx = Math.max(7, rPx * 0.26);
      ctx.font = `${levelPx.toFixed(1)}px ${FONT_FAMILY}`;
      ctx.globalAlpha = 0.65;
      ctx.fillText(String(level), p.sx, p.sy + probePx / 2 + levelPx / 3);
      ctx.globalAlpha = 1;
    }
    this.drawn++;
    return true;
  }
  text(str, sx, sy, color, px = 13) {
    const ctx = this.ctx;
    ctx.font = `${px}px ${FONT_FAMILY}`;
    ctx.fillStyle = color;
    ctx.fillText(str, sx, sy);
    this.drawn++;
  }
}

// ── Renderer boilerplate ──────────────────────────────────────────────────────

export function makeRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!gl) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(new THREE.Color(BG_COLOR), 1);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  return renderer;
}

/** Owner colours for a planet: [ring/label colour, interior fill]. */
export function planetColors(owner, myColor, otherColor) {
  if (owner === "mine") return [myColor, FILL_MINE];
  if (owner === "other") return [otherColor, FILL_OTHER];
  return [NEUTRAL_RING, NEUTRAL_COLOR];
}
export { NEUTRAL_TEXT };
