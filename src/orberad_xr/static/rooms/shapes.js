import { statusOf } from './layout.js';

const TAU = Math.PI * 2;

export const ATLAS_SIZE = 2048;

const IDENTITY = [0, 0, 0, 1];

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function vec3(v) {
  return Array.isArray(v) && v.length >= 3 && isNum(v[0]) && isNum(v[1]) && isNum(v[2])
    ? [v[0], v[1], v[2]]
    : [0, 0, 0];
}

export function qnorm(q) {
  if (!Array.isArray(q) || q.length < 4) return IDENTITY.slice();
  const x = isNum(q[0]) ? q[0] : 0,
    y = isNum(q[1]) ? q[1] : 0;
  const z = isNum(q[2]) ? q[2] : 0,
    w = isNum(q[3]) ? q[3] : 1;
  const n = Math.hypot(x, y, z, w);
  return n > 1e-9 ? [x / n, y / n, z / n, w / n] : IDENTITY.slice();
}

export function qinv(q) {
  return [-q[0], -q[1], -q[2], q[3]];
}

export function qrot(q, v) {
  const x = q[0],
    y = q[1],
    z = q[2],
    w = q[3];
  const vx = v[0],
    vy = v[1],
    vz = v[2];
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ];
}

export function applyT(T, p) {
  const r = qrot(T.q, p);
  return [r[0] + T.t[0], r[1] + T.t[1], r[2] + T.t[2]];
}

export function invApplyT(T, p) {
  return qrot(qinv(T.q), [p[0] - T.t[0], p[1] - T.t[1], p[2] - T.t[2]]);
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v) {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n > 1e-12 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 1, 0];
}

function parseHex(hex) {
  const s = String(hex || '').replace('#', '');
  const f =
    s.length === 3
      ? s
          .split('')
          .map((c) => c + c)
          .join('')
      : s.slice(0, 6);
  const n = parseInt(f, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [200, 205, 215];
}

export function mixHex(a, b, t) {
  const x = parseHex(a),
    y = parseHex(b),
    k = Math.max(0, Math.min(1, Number(t) || 0));
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(v * k + y[i] * (1 - k))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

// -- geometry builders (plain arrays) ------------------------------------------------------------------------------------
function pushTri(out, a, b, c) {
  out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

function pushQuad(out, a, b, c, d) {
  pushTri(out, a, b, c);
  pushTri(out, a, c, d);
}

function appendBox(out, min, max) {
  const x0 = min[0],
    y0 = min[1],
    z0 = min[2],
    x1 = max[0],
    y1 = max[1],
    z1 = max[2];
  const p000 = [x0, y0, z0],
    p001 = [x0, y0, z1],
    p010 = [x0, y1, z0],
    p011 = [x0, y1, z1];
  const p100 = [x1, y0, z0],
    p101 = [x1, y0, z1],
    p110 = [x1, y1, z0],
    p111 = [x1, y1, z1];
  pushQuad(out, p000, p100, p110, p010); // -z
  pushQuad(out, p001, p011, p111, p101); // +z
  pushQuad(out, p000, p010, p011, p001); // -x
  pushQuad(out, p100, p101, p111, p110); // +x
  pushQuad(out, p000, p001, p101, p100); // -y
  pushQuad(out, p010, p110, p111, p011); // +y
}

function boxEdges(out, min, max) {
  const x0 = min[0],
    y0 = min[1],
    z0 = min[2],
    x1 = max[0],
    y1 = max[1],
    z1 = max[2];
  const seg = (a, b) => out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  for (const y of [y0, y1]) for (const z of [z0, z1]) seg([x0, y, z], [x1, y, z]);
  for (const x of [x0, x1]) for (const z of [z0, z1]) seg([x, y0, z], [x, y1, z]);
  for (const x of [x0, x1]) for (const y of [y0, y1]) seg([x, y, z0], [x, y, z1]);
}

export function appendSphere(out, cx, cy, cz, r, seg = 10, rings = 6) {
  for (let iy = 0; iy < rings; iy++) {
    const y0 = cy - r + (2 * r * iy) / rings;
    const y1 = cy - r + (2 * r * (iy + 1)) / rings;
    const r0 = Math.sqrt(Math.max(0, r * r - (y0 - cy) * (y0 - cy)));
    const r1 = Math.sqrt(Math.max(0, r * r - (y1 - cy) * (y1 - cy)));
    for (let ix = 0; ix < seg; ix++) {
      const a0 = (TAU * ix) / seg,
        a1 = (TAU * (ix + 1)) / seg;
      const p00 = [cx + r0 * Math.cos(a0), y0, cz + r0 * Math.sin(a0)];
      const p01 = [cx + r0 * Math.cos(a1), y0, cz + r0 * Math.sin(a1)];
      const p10 = [cx + r1 * Math.cos(a0), y1, cz + r1 * Math.sin(a0)];
      const p11 = [cx + r1 * Math.cos(a1), y1, cz + r1 * Math.sin(a1)];
      pushTri(out, p00, p11, p10);
      pushTri(out, p00, p01, p11);
    }
  }
}

export function appendCylinder(out, a, b, radius, sides = 6, caps = false) {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-9) return;
  const dn = [v[0] / len, v[1] / len, v[2] / len];
  const ref = Math.abs(dn[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = normalize(cross(dn, ref));
  const w = normalize(cross(dn, u));
  const ring = (p, ang) => {
    const c = Math.cos(ang) * radius,
      s = Math.sin(ang) * radius;
    return [p[0] + u[0] * c + w[0] * s, p[1] + u[1] * c + w[1] * s, p[2] + u[2] * c + w[2] * s];
  };
  for (let i = 0; i < sides; i++) {
    const a0 = (TAU * i) / sides,
      a1 = (TAU * (i + 1)) / sides;
    const aA = ring(a, a0),
      bA = ring(b, a0),
      aB = ring(a, a1),
      bB = ring(b, a1);
    pushTri(out, aA, bA, bB);
    pushTri(out, aA, bB, aB);
    if (caps) {
      pushTri(out, a, aB, aA);
      pushTri(out, b, bA, bB);
    }
  }
}

function appendCone(out, base, dir, height, radius, sides = 8) {
  const dn = normalize(dir);
  const ref = Math.abs(dn[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = normalize(cross(dn, ref));
  const w = normalize(cross(dn, u));
  const apex = [base[0] + dn[0] * height, base[1] + dn[1] * height, base[2] + dn[2] * height];
  const ring = (ang) => {
    const c = Math.cos(ang) * radius,
      s = Math.sin(ang) * radius;
    return [
      base[0] + u[0] * c + w[0] * s,
      base[1] + u[1] * c + w[1] * s,
      base[2] + u[2] * c + w[2] * s,
    ];
  };
  for (let i = 0; i < sides; i++) {
    const p0 = ring((TAU * i) / sides),
      p1 = ring((TAU * (i + 1)) / sides);
    pushTri(out, p0, p1, apex);
    pushTri(out, base, p1, p0);
  }
}

function cube() {
  const L = 0.1;
  const positions = [];
  appendBox(positions, [0, 0, 0], [L, L, L]);
  const lines = [];
  boxEdges(lines, [0, 0, 0], [L, L, L]);
  for (let axis = 0; axis < 3; axis++) {
    const others = [0, 1, 2].filter((a) => a !== axis);
    for (const s0 of [0, L])
      for (const s1 of [0, L]) {
        for (let k = 1; k <= 9; k++) {
          const d = k * 0.01;
          const len = k % 5 === 0 ? 0.01 : 0.005;
          const p = [0, 0, 0];
          p[axis] = d;
          p[others[0]] = s0;
          p[others[1]] = s1;
          const q = p.slice();
          q[others[0]] += (s0 === 0 ? 1 : -1) * len;
          lines.push(p[0], p[1], p[2], q[0], q[1], q[2]);
        }
      }
  }
  return { positions, lines };
}

function axes() {
  const positions = [];
  appendSphere(positions, 0, 0, 0, 0.01, 8, 4);
  for (const d of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]) {
    appendCylinder(positions, [0, 0, 0], [d[0] * 0.26, d[1] * 0.26, d[2] * 0.26], 0.003, 6);
    appendCone(positions, [d[0] * 0.26, d[1] * 0.26, d[2] * 0.26], d, 0.04, 0.012, 8);
  }
  return { positions, lines: [] };
}

function ruler() {
  const positions = [];
  appendBox(positions, [0, 0, -0.015], [1.0, 0.005, 0.015]);
  const lines = [];
  for (let k = 1; k < 100; k++) {
    const x = k * 0.01;
    const len = k % 5 === 0 ? 0.01 : 0.005;
    lines.push(x, 0.005, 0.015, x, 0.005, 0.015 - len);
  }
  return { positions, lines };
}

function grid() {
  const lines = [];
  const R = 1.0;
  for (let i = -9; i <= 9; i++) {
    const c = i * 0.1;
    const half = Math.sqrt(Math.max(0, R * R - c * c));
    if (half <= 1e-9) continue;
    lines.push(c, 0, -half, c, 0, half);
    lines.push(-half, 0, c, half, 0, c);
  }
  const N = 64;
  for (let i = 0; i < N; i++) {
    const a0 = (TAU * i) / N,
      a1 = (TAU * (i + 1)) / N;
    lines.push(R * Math.cos(a0), 0, R * Math.sin(a0), R * Math.cos(a1), 0, R * Math.sin(a1));
  }
  return { positions: [], lines };
}

function pillar() {
  const positions = [];
  for (let k = 0; k < 20; k++) {
    appendBox(positions, [-0.02, k * 0.1, -0.02], [0.02, (k + 1) * 0.1, 0.02]);
  }
  return { positions, lines: [] };
}

function pin() {
  const positions = [];
  appendCylinder(positions, [0, 0, 0], [0, 0.15, 0], 0.002, 6);
  appendSphere(positions, 0, 0.15, 0, 0.01, 12, 6);
  return { positions, lines: [] };
}

export const BUILD = { cube, axes, ruler, grid, pillar, pin };

// -- label shaders ---------------------------------------------------------------------------------------------------------
export const LABEL_VERT = `
attribute vec4 aRect; attribute vec2 aSize;
varying vec2 vUv;
void main() {
  vUv = aRect.xy + uv * aRect.zw;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  mv.xy += (uv - vec2(0.5)) * aSize;
  gl_Position = projectionMatrix * mv;
}`;

export const LABEL_FRAG = `
uniform sampler2D uAtlas;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  if (t.a < 0.02) discard;
  gl_FragColor = vec4(t.rgb * t.a, t.a);
}`;

export const MARKER_COLOUR = { captured: '#4aa3ff', ghost: '#ffb020', check: '#3ecf6e' };

export const ANCHOR_COLOUR = { persistent: '#3ecf6e', session: '#4aa3ff' };

export const AXIS_COLOUR = ['#ff6b7a', '#3ecf6e', '#4aa3ff'];

export function fmtCreated(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(s == null ? '' : s));
  return m ? `${m[4]}:${m[5]} ${m[3]}.${m[2]}` : '';
}

export function resolveStatus(s) {
  if (s && typeof s === 'object' && typeof s.colour === 'string') {
    return { code: String(s.code || ''), colour: s.colour, text: String(s.text || '') };
  }
  try {
    const d = statusOf(null, null);
    if (d && typeof d.colour === 'string')
      return { code: String(d.code || 'unaligned'), colour: d.colour, text: String(d.text || '') };
  } catch {
    /* the caller did not pass a status */
  }
  return { code: 'unaligned', colour: '#8b93a3', text: '○ not aligned' };
}

export const BOUNDS = {
  cube: { min: [0, 0, 0], max: [0.1, 0.1, 0.1] },
  axes: { min: [-0.013, -0.013, -0.013], max: [0.301, 0.301, 0.301] },
  ruler: { min: [0, 0, -0.015], max: [1.0, 0.006, 0.015] },
  grid: { min: [-1.0, -0.005, -1.0], max: [1.0, 0.005, 1.0] },
  pillar: { min: [-0.02, 0, -0.02], max: [0.02, 2.0, 0.02] },
  pin: { min: [-0.01, 0, -0.01], max: [0.01, 0.16, 0.01] },
};

// the local box of a debug shape (null for any other kind): the grab tests use its full extent, never the origin
export function boundsOfKind(kind) {
  return Object.prototype.hasOwnProperty.call(BOUNDS, kind) ? BOUNDS[kind] : null;
}

export function rayBox(ro, rd, box) {
  let tmin = -Infinity,
    tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    const o = ro[i],
      d = rd[i],
      lo = box.min[i],
      hi = box.max[i];
    if (Math.abs(d) < 1e-12) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d,
      t2 = (hi - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmax < 0) return null;
  return Math.max(0, tmin);
}
