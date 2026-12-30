// the agent hemisphere (layout from the graph, containment, boundary ring), flick, workspace slots. Pure; tests/js/space.test.mjs.
export const SPACE = {
  eye: 1.6,
  rMin: 2.0,
  rMax: 3.0,
  azDeg: 72,
  elLoDeg: -18,
  elHiDeg: 46,
  marginDeg: 4,
  gap: 0.08,
  floor: 0.05,
  ceiling: 3.3,
  wsDist: 0.85,
  wsDrop: 0.3,
  wsRowUp: 0.42,
  wsMaxR: 0.2,
  wsOpenR: 0.42,
  wsAgentR: 0.065,
  wsArcDeg: 130,
  wsMax: 8,
};

// once a group has been moved by hand it is free of the hemisphere: anywhere 0.4-8 m from the eye (never inside the
// head: its shell keeps 0.1 m from the eye), off the floor. Only new groups and a reset layout use the hemisphere.
export const FREE = { minDist: 0.4, maxDist: 8, headGap: 0.1, floorR: 1 };

export function clampFree(pos, r, eye, { inside = false } = {}) {
  const e = eyeOf(eye),
    rr = Math.max(0, Number(r) || 0);
  let v = sub(Array.isArray(pos) ? pos : [0, SPACE.eye, -2], e);
  let d = len(v);
  // a sphere the user scaled up (`inside`: its place has a scale > 1) may hold the user: neither the head gap nor the
  // floor rule pushes it (that was the "snaps back" of a sphere scaled around the user); only the 8 m cap stays
  if (inside && d > 1e-6)
    return (
      d > FREE.maxDist ? e.map((x, i) => x + (v[i] / d) * FREE.maxDist) : pos.slice(0, 3)
    ).map(r4);
  if (d < 1e-6) {
    v = [0, 0, -1];
    d = 1;
  }
  const want = clamp(d, Math.max(FREE.minDist, rr + FREE.headGap), FREE.maxDist);
  const out = [e[0] + (v[0] / d) * want, e[1] + (v[1] / d) * want, e[2] + (v[2] / d) * want];
  out[1] = Math.max(out[1], Math.min(rr, FREE.floorR) + SPACE.floor);
  return out.map(r4);
}

export const FLICK = { speed: 1.5, windowMs: 150, minSamples: 3, along: 0.55, cooldownMs: 450 };

export const SIDE_PRESETS = {
  front: { yaw: 0, pitch: 0 },
  left: { yaw: Math.PI / 2, pitch: 0 },
  right: { yaw: -Math.PI / 2, pitch: 0 },
  behind: { yaw: Math.PI, pitch: 0 },
  up: { yaw: 0, pitch: Math.PI / 2 },
};

const D2R = Math.PI / 180;

const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const len = (a) => Math.hypot(a[0], a[1], a[2]);

const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

export function normSide(side) {
  const s = side && typeof side === 'object' ? side : {};
  const yaw = fin(s.yaw) ? s.yaw : 0;
  const pitch = fin(s.pitch) ? clamp(s.pitch, -0.35, Math.PI / 2) : 0;
  return { yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), pitch };
}

export function sideFrame(side) {
  const { yaw, pitch } = normSide(side);
  const f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const u = cross(r, f);
  return { f, r, u };
}

export function sideFromDir(dir) {
  const d = norm(Array.isArray(dir) ? dir : [0, 0, -1]);
  const pitch = clamp(Math.asin(clamp(d[1], -1, 1)), -0.35, Math.PI / 2);
  const h = Math.hypot(d[0], d[2]);
  const yaw = h < 1e-6 ? 0 : Math.atan2(-d[0], -d[2]);
  return { yaw: r4(yaw), pitch: r4(pitch) };
}

const eyeOf = (eye) => (Array.isArray(eye) && eye.length === 3 ? eye : [0, SPACE.eye, 0]);

const horizontal = (side) => Math.abs(normSide(side).pitch) < 0.79;

export function capAngle(pos, r, side, eye) {
  const e = eyeOf(eye),
    v = sub(pos, e),
    d = len(v);
  if (d < 1e-9) return 0;
  const a = Math.acos(clamp(dot(v, sideFrame(side).f) / d, -1, 1));
  return a + Math.asin(clamp((Number(r) || 0) / d, 0, 1));
}

export function inHemisphere(pos, r, side, eye, slackDeg = 0) {
  return capAngle(pos, r, side, eye) <= Math.PI / 2 + slackDeg * D2R + 1e-9;
}

export function clampToHemisphere(pos, r, side, eye, opts = {}) {
  const e = eyeOf(eye),
    fr = sideFrame(side);
  const rr = Math.max(0, Number(r) || 0);
  let v = sub(Array.isArray(pos) ? pos : [0, SPACE.eye, -2], e);
  let d = len(v);
  if (d < 1e-6) {
    v = fr.f.slice();
    d = 1;
  }
  if (opts.minDist) d = Math.max(d, opts.minDist);
  if (opts.maxDist) d = Math.min(d, opts.maxDist);
  let dir = norm(v);
  const limit = Math.PI / 2 - SPACE.marginDeg * D2R - Math.asin(clamp(rr / d, 0, 0.95));
  const a = Math.acos(clamp(dot(dir, fr.f), -1, 1));
  if (a > limit) {
    let w = sub(
      dir,
      fr.f.map((x) => x * dot(dir, fr.f)),
    );
    if (len(w) < 1e-9) w = fr.u.slice();
    w = norm(w);
    dir = [
      fr.f[0] * Math.cos(limit) + w[0] * Math.sin(limit),
      fr.f[1] * Math.cos(limit) + w[1] * Math.sin(limit),
      fr.f[2] * Math.cos(limit) + w[2] * Math.sin(limit),
    ];
  }
  const out = [e[0] + dir[0] * d, e[1] + dir[1] * d, e[2] + dir[2] * d];
  out[1] = Math.max(out[1], rr + SPACE.floor);
  if (horizontal(side)) out[1] = Math.min(out[1], Math.max(rr + SPACE.floor, SPACE.ceiling - rr));
  const v2 = sub(out, e),
    d2 = len(v2);
  if (
    d2 > 1e-9 &&
    Math.acos(clamp(dot(v2, fr.f) / d2, -1, 1)) + Math.asin(clamp(rr / d2, 0, 0.95)) >
      Math.PI / 2 - 1e-6
  ) {
    const s = dot(v2, fr.f) - d2 * Math.cos(limit);
    if (s < 0) for (let i = 0; i < 3; i++) out[i] -= fr.f[i] * s;
  }
  return out.map(r4);
}

function ranks(xs) {
  const idx = xs.map((x, i) => i).sort((a, b) => xs[a] - xs[b] || a - b);
  const out = new Array(xs.length);
  idx.forEach((i, k) => {
    out[i] = xs.length > 1 ? (k / (xs.length - 1)) * 2 - 1 : 0;
  });
  return out;
}

const hashUnit = (id) => {
  let h = 0x811c9dc5;
  const s = String(id == null ? '' : id);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 10007) / 10007;
};

export function hemiLayout(groups, side, opts = {}) {
  const list = (Array.isArray(groups) ? groups : []).filter((g) => g && g.id != null);
  const out = new Map();
  const n = list.length;
  if (!n) return out;
  const e = eyeOf(opts.eye),
    fr = sideFrame(side),
    hz = horizontal(side);
  const has = list.every((g) => fin(g.gx) && fin(g.gy));
  let us, vs;
  if (has && n > 1) {
    const xs = list.map((g) => g.gx),
      ys = list.map((g) => -g.gy);
    const lo = (a) => Math.min(...a),
      hi = (a) => Math.max(...a);
    const nx = xs.map((x) =>
      hi(xs) - lo(xs) > 1e-9 ? ((x - lo(xs)) / (hi(xs) - lo(xs))) * 2 - 1 : 0,
    );
    const ny = ys.map((y) =>
      hi(ys) - lo(ys) > 1e-9 ? ((y - lo(ys)) / (hi(ys) - lo(ys))) * 2 - 1 : 0,
    );
    const rx = ranks(xs),
      ry = ranks(ys);
    us = nx.map((x, i) => 0.5 * x + 0.5 * rx[i]);
    vs = ny.map((y, i) => 0.5 * y + 0.5 * ry[i]);
  } else {
    us = [];
    vs = [];
    for (let i = 0; i < n; i++) {
      if (n === 1) {
        us.push(0);
        vs.push(0);
        continue;
      }
      const t = Math.sqrt((i + 0.5) / n),
        a = i * 2.399963229728653;
      us.push(t * Math.cos(a));
      vs.push(t * Math.sin(a));
    }
  }
  // a few groups gather in front; the full band opens up as their number grows (12+ groups use all of it)
  const grow = Math.min(1, (6 + 19 * Math.sqrt(Math.max(0, n - 1))) / SPACE.azDeg);
  const elMid = hz ? (SPACE.elLoDeg + SPACE.elHiDeg) / 2 : 0,
    elHalf = (hz ? (SPACE.elHiDeg - SPACE.elLoDeg) / 2 : 55) * Math.max(0.45, grow);
  const az = SPACE.azDeg * D2R * grow;
  const pts = list.map((g, i) => {
    const r = Math.max(0.02, Number(g.r) || 0.2);
    const a = us[i] * az,
      el = (elMid + vs[i] * elHalf) * D2R;
    const dir = norm([
      fr.f[0] * Math.cos(el) * Math.cos(a) +
        fr.r[0] * Math.cos(el) * Math.sin(a) +
        fr.u[0] * Math.sin(el),
      fr.f[1] * Math.cos(el) * Math.cos(a) +
        fr.r[1] * Math.cos(el) * Math.sin(a) +
        fr.u[1] * Math.sin(el),
      fr.f[2] * Math.cos(el) * Math.cos(a) +
        fr.r[2] * Math.cos(el) * Math.sin(a) +
        fr.u[2] * Math.sin(el),
    ]);
    const R = clamp(
      SPACE.rMin +
        (SPACE.rMax - SPACE.rMin) * clamp((r - 0.09) / 0.6, 0, 1) +
        (hashUnit(g.id) - 0.5) * 0.2,
      SPACE.rMin,
      SPACE.rMax,
    );
    return { id: g.id, r, p: [e[0] + dir[0] * R, e[1] + dir[1] * R, e[2] + dir[2] * R] };
  });
  const keep = (p) => {
    const c = clampToHemisphere(p.p, p.r, side, e, {
      minDist: SPACE.rMin - 0.2,
      maxDist: SPACE.rMax + 0.4,
    });
    p.p[0] = c[0];
    p.p[1] = c[1];
    p.p[2] = c[2];
  };
  pts.forEach(keep);
  for (let pass = 0; pass < 240; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const A = pts[i],
          B = pts[j];
        let d = sub(B.p, A.p),
          l = len(d);
        const need = A.r + B.r + SPACE.gap;
        if (l >= need - 1e-6) continue;
        if (l < 1e-9) {
          const t = hashUnit(A.id + '|' + B.id) * Math.PI * 2;
          d = [
            fr.r[0] * Math.cos(t) + fr.u[0] * Math.sin(t),
            fr.u[1] * Math.sin(t),
            fr.r[2] * Math.cos(t) + fr.u[2] * Math.sin(t),
          ];
          l = len(d) || 1;
        }
        const push = (need - l) * 0.5 * 1.02,
          ux = d[0] / l,
          uy = d[1] / l,
          uz = d[2] / l;
        A.p[0] -= ux * push;
        A.p[1] -= uy * push;
        A.p[2] -= uz * push;
        B.p[0] += ux * push;
        B.p[1] += uy * push;
        B.p[2] += uz * push;
        moved = true;
      }
    pts.forEach(keep);
    if (!moved) break;
  }
  for (const p of pts) out.set(p.id, p.p.map(r4));
  return out;
}

export function boundaryRing(side, eye, { radius = 3.4, steps = 96 } = {}) {
  const e = eyeOf(eye),
    fr = sideFrame(side);
  const a = fr.r,
    b = fr.u;
  const arc = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const p = [
      e[0] + (a[0] * Math.cos(t) + b[0] * Math.sin(t)) * radius,
      e[1] + (a[1] * Math.cos(t) + b[1] * Math.sin(t)) * radius,
      e[2] + (a[2] * Math.cos(t) + b[2] * Math.sin(t)) * radius,
    ];
    arc.push(p[1] >= 0.01 ? p.map(r4) : null);
  }
  const segs = [];
  for (let i = 0; i < steps; i++) if (arc[i] && arc[i + 1]) segs.push([arc[i], arc[i + 1]]);
  if (Math.abs(fr.f[1]) < 0.999) {
    const h = norm([fr.f[0], 0, fr.f[2]]),
      along = [-h[2], 0, h[0]];
    const k = ((0.01 - e[1]) * fr.f[1]) / (h[0] * fr.f[0] + h[2] * fr.f[2] || 1);
    const c = [e[0] - h[0] * k, 0.01, e[2] - h[2] * k];
    segs.push([
      [c[0] - along[0] * radius, 0.01, c[2] - along[2] * radius].map(r4),
      [c[0] + along[0] * radius, 0.01, c[2] + along[2] * radius].map(r4),
    ]);
  }
  return segs;
}

export function detectFlick(samples, head, opts = {}) {
  const P = { ...FLICK, ...opts };
  const list = (Array.isArray(samples) ? samples : []).filter(
    (s) => s && fin(s.t) && Array.isArray(s.p) && s.p.every(fin),
  );
  if (list.length < P.minSamples) return { kind: null, speed: 0, v: [0, 0, 0] };
  const tEnd = list[list.length - 1].t;
  const win = list.filter((s) => tEnd - s.t <= P.windowMs);
  if (win.length < P.minSamples || tEnd - win[0].t < 20)
    return { kind: null, speed: 0, v: [0, 0, 0] };
  let st = 0;
  for (const s of win) st += s.t;
  const tm = st / win.length;
  let den = 0;
  const num = [0, 0, 0],
    pm = [0, 0, 0];
  for (const s of win) for (let k = 0; k < 3; k++) pm[k] += s.p[k] / win.length;
  for (const s of win) {
    const dt = (s.t - tm) / 1000;
    den += dt * dt;
    for (let k = 0; k < 3; k++) num[k] += dt * (s.p[k] - pm[k]);
  }
  if (den < 1e-9) return { kind: null, speed: 0, v: [0, 0, 0] };
  const v = num.map((x) => x / den);
  const hand = win[win.length - 1].p;
  const h = Array.isArray(head) && head.length === 3 ? head : [0, SPACE.eye, 0];
  const toward = norm(sub(h, hand));
  const s = dot(v, toward),
    mag = len(v) || 1;
  const speed = r4(s);
  if (Math.abs(s) / mag < P.along) return { kind: null, speed, v: v.map(r4) };
  if (s > P.speed) return { kind: 'pull', speed, v: v.map(r4) };
  if (s < -P.speed) return { kind: 'push', speed, v: v.map(r4) };
  return { kind: null, speed, v: v.map(r4) };
}

export function wsScale(kind, r, open = false) {
  const rr = Math.max(0.01, Number(r) || 0.05);
  if (kind === 'agent') return r4(SPACE.wsAgentR / rr);
  return r4(Math.min(1, (open ? SPACE.wsOpenR : SPACE.wsMaxR) / rr));
}

export function workspaceSlots(head, side, count) {
  const h = head && Array.isArray(head.pos) ? head : { pos: [0, SPACE.eye, 0], yaw: 0 };
  const s = normSide(side);
  const yaw = Math.abs(s.pitch) > 0.79 ? Number(h.yaw) || 0 : s.yaw;
  const out = [];
  const perRow = 5,
    span = SPACE.wsArcDeg * D2R;
  for (let i = 0; i < Math.max(0, Math.min(SPACE.wsMax, count | 0)); i++) {
    const row = Math.floor(i / perRow),
      k = i % perRow;
    const order = [0, 1, -1, 2, -2][k];
    const a = yaw + (order * span) / (perRow - 1);
    const d = SPACE.wsDist + row * 0.1;
    out.push([
      r4(h.pos[0] - Math.sin(a) * d),
      r4(h.pos[1] - SPACE.wsDrop + row * SPACE.wsRowUp),
      r4(h.pos[2] - Math.cos(a) * d),
    ]);
  }
  return out;
}

export function freeWorkspaceSlot(head, side, occupied, r = SPACE.wsMaxR) {
  const occ = (Array.isArray(occupied) ? occupied : []).filter((o) => o && Array.isArray(o.pos));
  const slots = workspaceSlots(head, side, SPACE.wsMax);
  for (const s of slots)
    if (!occ.some((o) => len(sub(o.pos, s)) < (Number(o.r) || SPACE.wsMaxR) + r + 0.02)) return s;
  return slots[occ.length % slots.length];
}

export function chatNear(pos, r, head) {
  const h = head && Array.isArray(head.pos) ? head.pos : [0, SPACE.eye, 0];
  const to = sub(h, pos);
  const fl = norm([to[0], 0, to[2]]);
  const right = [-fl[2], 0, fl[0]];
  const side =
    dot(sub(pos, h), [Math.cos((head && head.yaw) || 0), 0, -Math.sin((head && head.yaw) || 0)]) >=
    0
      ? 1
      : -1;
  const off = (Number(r) || 0.1) + 0.5;
  return [
    r4(pos[0] + right[0] * off * side + fl[0] * 0.1),
    r4(Math.max(pos[1] + 0.12, h[1] - 0.1)),
    r4(pos[2] + right[2] * off * side + fl[2] * 0.1),
  ];
}

// both controllers raised (their forward axis within upDeg of straight up) and both grips pressed together, on nothing:
// the world of groups turns about the vertical through the user by the turn of the horizontal line between the hands (hands turned
// 180 degrees: every sphere is behind the user). Distances and heights stay; nothing else moves (panels, rooms).
export const WORLDROT = { upDeg: 35, minLen: 0.1 };

export function pointingUp(dir, P = WORLDROT) {
  if (!Array.isArray(dir)) return false;
  const l = len(dir);
  return l > 1e-9 && dir[1] / l >= Math.cos(P.upDeg * D2R);
}

const hLineYaw = (a, b, minLen) => {
  const dx = b[0] - a[0],
    dz = b[2] - a[2];
  return Math.hypot(dx, dz) < minLen ? null : Math.atan2(-dz, dx);
};

export function worldRotBegin(a, b, P = WORLDROT) {
  const y0 = hLineYaw(a, b, P.minLen);
  return y0 == null ? null : { y0, yaw: 0 };
}

// the yaw (radians, about +y) since the grab; the last defined one while the hands are one above the other
export function worldRotNow(st, a, b, P = WORLDROT) {
  const y = hLineYaw(a, b, P.minLen);
  if (y != null) st.yaw = Math.atan2(Math.sin(y - st.y0), Math.cos(y - st.y0));
  return st.yaw;
}

// a point turned by `yaw` about the vertical through `centre` (its height and its horizontal distance from the centre are kept)
export function yawAbout(p, centre, yaw) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    x = p[0] - centre[0],
    z = p[2] - centre[2];
  return [r4(centre[0] + x * c + z * s), r4(p[1]), r4(centre[2] - x * s + z * c)];
}

// a saved place turned the same way (its rotation too)
export function yawPlace(place, centre, yaw) {
  if (!place || !Array.isArray(place.pos)) return place;
  const q = Array.isArray(place.rot) ? place.rot : [0, 0, 0, 1],
    h = yaw / 2,
    a = [0, Math.sin(h), 0, Math.cos(h)];
  const rot = [
    a[3] * q[0] + a[0] * q[3] + a[1] * q[2] - a[2] * q[1],
    a[3] * q[1] - a[0] * q[2] + a[1] * q[3] + a[2] * q[0],
    a[3] * q[2] + a[0] * q[1] - a[1] * q[0] + a[2] * q[3],
    a[3] * q[3] - a[0] * q[0] - a[1] * q[1] - a[2] * q[2],
  ].map(r4);
  return { ...place, pos: yawAbout(place.pos, centre, yaw), rot };
}

// the floor level correction (a Tuning slider, -3..+3 m, applied at the next session start). The user's rule: if
// everything of ours is N m too HIGH, enter N. So a positive value moves our whole scene DOWN by that much: the session's reference
// space is replaced by an offset space whose origin is `offset` BELOW the runtime's floor (XRRigidTransform y = -offset), so the
// camera, the controllers, the rays, the room/stage poses and every recorded place stay in one frame (nothing is offset twice). The
// local fallback (no local-floor: the origin is at the head) keeps its world shift of -eye on top. Pure.
export const FLOOR = { offset: 0 };

export function floorPlan(refType, offset = FLOOR.offset, { eye = SPACE.eye } = {}) {
  const off = fin(offset) ? clamp(offset, -3, 3) : 0;
  const worldY = refType === 'local' ? -eye : 0;
  // a point at scene height y is drawn at runtime height y + worldY + spaceY
  return { spaceY: r4(-off), worldY, total: r4(worldY - off), offset: r4(off) };
}
