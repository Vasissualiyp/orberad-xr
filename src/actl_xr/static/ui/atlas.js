import { mark } from '../kernel/diag.js';
import { countUpload } from '../kernel/perf.js';
import { font, rr } from './icons.js';
import { FONT, TOK, fitLine, packLabels } from './text.js';
import * as UP from './upload.js';

// ---- the dynamic overlay: a rounded-rect highlight / progress bar quad (one tiny draw, uniforms only) ------------------------
const OV_VERT =
  'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const OV_FRAG = `
uniform vec2 uSize; uniform float uR; uniform vec3 uCol; uniform float uFill; uniform float uEdge; uniform float uLine; uniform float uProg; uniform vec2 uWin; uniform float uArc;
varying vec2 vUv;
float sdr(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec2 p = (vUv - 0.5) * uSize;
  float d = sdr(p, uSize * 0.5 - 4.0, uR);
  float aa = max(fwidth(d), 0.5);
  float inside = 1.0 - smoothstep(-aa, aa, d);
  float edge = 1.0 - smoothstep(uLine * 0.5 - aa, uLine * 0.5 + aa, abs(d + uLine * 0.5));
  float fx = (p.x + uSize.x * 0.5 - 4.0) / max(1.0, uSize.x - 8.0);
  float prog = step(fx, uProg) * step(uWin.x, fx) * step(fx, uWin.y);
  float em = 1.0;
  if (uArc > 0.5) {   // a ring that drains clockwise from the top (the armed control's countdown)
    float ang = atan(p.x, p.y) / 6.2831853;
    if (ang < 0.0) ang += 1.0;
    prog = step(ang, uProg); em = prog;
  }
  float a = inside * uFill * prog + edge * uEdge * em;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uCol, clamp(a, 0.0, 1.0));
}`;

export const rgb = (h) => {
  const s = String(h).replace('#', '');
  const n = parseInt(
    s.length === 3
      ? s
          .split('')
          .map((c) => c + c)
          .join('')
      : s,
    16,
  );
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export function overlayQuad(THREE, geo) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: OV_VERT,
    fragmentShader: OV_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uSize: { value: new THREE.Vector2(100, 60) },
      uR: { value: 22 },
      uCol: { value: new THREE.Vector3(1, 1, 1) },
      uFill: { value: 0 },
      uEdge: { value: 0 },
      uLine: { value: 4 },
      uProg: { value: 1 },
      uWin: { value: new THREE.Vector2(0, 1) },
      uArc: { value: 0 },
    },
  });
  const m = new THREE.Mesh(geo, mat);
  m.visible = false;
  m.renderOrder = 6;
  m.position.z = 0.0012;
  m.raycast = () => {}; // the overlay is never a pick target (the panel underneath is)
  return m;
}

// a 2D canvas whose context the browser has LOST (Chromium drops canvas contexts under GPU memory pressure; a few
// 2560-3584 px chats with their tiles hold hundreds of MB) is blank and drawing on it does nothing. Uploading it replaced the panel's
// texture with transparent pixels, which the panel's alphaTest discards: the whole chat showed nothing until some later repaint after
// the context came back. Now a lost canvas is never uploaded (the GPU texture keeps the last good pixels) and a restored one is
// repainted at once (`onRestore`).
export function canvasLost(c) {
  try {
    const x = c && c.getContext('2d');
    return !!(x && typeof x.isContextLost === 'function' && x.isContextLost());
  } catch {
    return false;
  }
}

export function watchCanvas(c, onRestore) {
  try {
    c.addEventListener('contextrestored', onRestore);
  } catch {
    /* no events: nothing to do */
  }
  return c;
}

// free a replaced canvas's backing store now (not whenever the collector runs: the next allocation may be what tips the GPU over)
export function freeCanvas(c) {
  try {
    if (c) {
      c.width = 0;
      c.height = 0;
    }
  } catch {
    /* gone */
  }
}

// ---- the supersampling panel material -----------------------------------------------------------------------------------
// MeshBasicMaterial whose map lookup is a rotated-grid 4-tap supersample at LOD bias -1: a minified glyph is filtered once, not blended from
// two blurry mip levels. ss 1 (lite mode) is one tap at bias -0.5. The program is cached per ss.
const SHARP4 = `
#ifdef USE_MAP
  vec2 sdx = dFdx(vMapUv), sdy = dFdy(vMapUv);
  vec2 so1 = 0.125 * sdx + 0.375 * sdy, so2 = 0.375 * sdx - 0.125 * sdy;
  vec4 sampledDiffuseColor = 0.25 * (texture2D(map, vMapUv + so1, -1.0) + texture2D(map, vMapUv - so1, -1.0)
                                   + texture2D(map, vMapUv + so2, -1.0) + texture2D(map, vMapUv - so2, -1.0));
  diffuseColor *= sampledDiffuseColor;
#endif`;

const SHARP1 = `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, vMapUv, -0.5);
  diffuseColor *= sampledDiffuseColor;
#endif`;

export function sharpMaterial(
  THREE,
  { map, transparent = true, alphaTest = 0, depthWrite = true, side, ss = 4, ...rest } = {},
) {
  const params = { map, transparent, alphaTest, depthWrite, ...rest };
  if (side !== undefined) params.side = side;
  const mat = new THREE.MeshBasicMaterial(params);
  mat.userData.ss = ss;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      mat.userData.ss > 1 ? SHARP4 : SHARP1,
    );
  };
  mat.customProgramCacheKey = () => 'sharp' + mat.userData.ss;
  return mat;
}

export function setSharp(mat, ss) {
  const v = ss > 1 ? 4 : 1;
  if (!mat || mat.userData.ss === v) return false;
  mat.userData.ss = v;
  mat.needsUpdate = true;
  return true;
}

// ---- measuring (one scratch canvas: the panel's own context is swapped while a layer paints) ---------------------------------------
let scratch = null;

export function measureFn(text, size, weight = FONT.weight, family = 'sans') {
  if (!scratch) {
    try {
      scratch = document.createElement('canvas').getContext('2d');
    } catch {
      scratch = null;
    }
  }
  if (!scratch) return String(text ?? '').length * size * 0.55;
  scratch.font = font(size, weight, family === 'mono' ? FONT.mono : FONT.family);
  return scratch.measureText(String(text ?? '')).width;
}

export function createLabelAtlas({ THREE, size = 2048 }) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  const entries = new Map();
  let dirty = true,
    paints = 0;

  let tick = 0;
  function repack() {
    const keys = Array.from(entries.keys());
    const rects = packLabels(
      keys.map((k) => entries.get(k).size),
      size,
      size,
    );
    keys.forEach((k, i) => {
      entries.get(k).rect = rects[i];
    });
  }
  const fontOf = (px, weight = 650, italic = false) => (italic ? 'italic ' : '') + font(px, weight);

  // `plate` draws the label on a rounded dark plate (a web .bdg) with an optional colour pip on its left. `maxW` (px, default 900): a wider
  // label shrinks to 0.8 of its size, then is cut with "…". A full atlas evicts the least recently set labels (one `atlas full` mark) instead
  // of silently dropping the new one; the caller sets an evicted id again on its next layout pass.
  function set(
    id,
    text,
    {
      colour = '#e6e9ef',
      px = 40,
      plate = false,
      pip = null,
      bg = null,
      sub = null,
      alpha = 1,
      ring = false,
      maxW = 900,
    } = {},
  ) {
    const old = entries.get(id);
    if (
      old &&
      old.text === text &&
      old.colour === colour &&
      old.px === px &&
      old.plate === plate &&
      old.pip === pip &&
      old.bg === bg &&
      old.sub === sub &&
      old.alpha === alpha &&
      old.ring === ring &&
      old.maxW === maxW
    ) {
      old.used = ++tick;
      return old.rect;
    }
    const pad = plate ? Math.round(px * 0.5) : ring ? Math.round(px * 0.45) : 2;
    const pipW = plate && pip ? Math.round(px * 0.62) : 0;
    let subW = 0;
    ctx.font = fontOf(Math.round(px * 0.85), 500, true);
    if (sub) subW = Math.ceil(ctx.measureText(' · ' + sub).width);
    const raw = String(text ?? '');
    let epx = px,
      shown = raw;
    if (!ring) {
      const meas = (t, sz, wt) => {
        ctx.font = fontOf(sz, wt);
        return ctx.measureText(t).width;
      };
      const fit = fitLine(raw, {
        maxW: Math.max(px, maxW - 2 * pad - pipW - subW),
        size: px,
        min: Math.max(8, Math.round(px * 0.8)),
        weight: 650,
        measure: meas,
      });
      epx = fit.size;
      shown = fit.text;
    }
    ctx.font = fontOf(epx, 650);
    let tw = Math.ceil(ctx.measureText(shown).width);
    if (ring) tw = Math.max(tw, Math.ceil(px * 0.9));
    const w = Math.max(4, tw + subW + pad * 2 + pipW);
    const h = Math.ceil(px * (plate ? 1.55 : ring ? 1.8 : 1.3));
    const entry = {
      text: raw,
      shown,
      colour,
      px,
      epx,
      plate,
      pip,
      bg,
      pad,
      pipW,
      sub,
      subW,
      tw,
      alpha,
      ring,
      maxW,
      used: ++tick,
      size: { w: ring ? Math.max(w, h) : w, h },
      rect: old ? old.rect : null,
    };
    entries.set(id, entry);
    repack();
    if (!entry.rect) {
      // full: evict the least recently set labels (never this one) until it fits
      let evicted = 0;
      const order = Array.from(entries.entries())
        .filter(([k]) => k !== id)
        .sort((a, b) => a[1].used - b[1].used);
      for (const [k] of order) {
        entries.delete(k);
        evicted++;
        repack();
        if (entry.rect) break;
      }
      if (evicted)
        mark(
          'atlas full: evicted ' +
            evicted +
            ' label' +
            (evicted === 1 ? '' : 's') +
            (entry.rect ? '' : ', "' + id + '" still does not fit'),
        );
    }
    dirty = true;
    return entry.rect;
  }

  let pending = false;
  function flush() {
    if (pending && !dirty) {
      if (UP.request(canvas.width * canvas.height)) {
        texture.needsUpdate = true;
        pending = false;
        countUpload(canvas.width * canvas.height);
        return true;
      }
      return false;
    }
    if (!dirty) return false;
    ctx.clearRect(0, 0, size, size);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const e of entries.values()) {
      if (!e.rect) continue;
      const { x, y, w, h } = e.rect;
      ctx.globalAlpha = e.alpha == null ? 1 : e.alpha;
      if (e.ring) {
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, h / 2 - 3, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = e.colour;
        ctx.stroke();
        ctx.font = font(e.px, 700);
        ctx.fillStyle = e.colour;
        ctx.textAlign = 'center';
        ctx.fillText(e.shown, x + w / 2, y + h / 2 + 2);
        ctx.textAlign = 'left';
        ctx.globalAlpha = 1;
        continue;
      }
      if (e.plate) {
        rr(ctx, x + 1, y + 1, w - 2, h - 2, (h - 2) / 2);
        ctx.fillStyle = e.bg || 'rgba(17, 20, 28, .9)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = e.bg ? 'rgba(255, 255, 255, .35)' : TOK.line2;
        ctx.stroke();
        if (e.pip) {
          ctx.beginPath();
          ctx.arc(x + e.pad + e.pipW * 0.3, y + h / 2, e.px * 0.2, 0, Math.PI * 2);
          ctx.fillStyle = e.pip;
          ctx.fill();
        }
      }
      ctx.font = font(e.epx, 650);
      ctx.fillStyle = e.colour || '#e6e9ef';
      ctx.fillText(e.shown, x + e.pad + e.pipW, y + h / 2 + 1);
      if (e.sub) {
        ctx.font = 'italic ' + font(Math.round(e.px * 0.85), 500);
        ctx.fillStyle = TOK.muted;
        ctx.fillText(' · ' + e.sub, x + e.pad + e.pipW + e.tw, y + h / 2 + 1);
      }
      ctx.globalAlpha = 1;
    }
    // the atlas goes through the same per-frame upload gate; a refused upload keeps the paint and flush() retries it first next time
    dirty = false;
    paints++;
    pending = true;
    if (UP.request(canvas.width * canvas.height)) {
      texture.needsUpdate = true;
      pending = false;
      countUpload(canvas.width * canvas.height);
    }
    return true;
  }

  function remove(id) {
    if (!entries.delete(id)) return;
    repack();
    dirty = true;
  }

  return {
    set,
    rectOf: (id) => entries.get(id)?.rect || null,
    remove,
    texture,
    setAniso: (n) => {
      texture.anisotropy = Math.max(1, Number(n) || 1);
    },
    flush,
    paints: () => paints,
    dispose() {
      texture.dispose();
      canvas.width = canvas.height = 0;
      entries.clear();
    },
  };
}
