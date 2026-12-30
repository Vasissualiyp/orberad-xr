// two-hand pinch-zoom of a sphere (exact, no inertia), touching / faint neighbours, level of detail. Pure; tests/js/scale.test.mjs.
export const SCALE = {
  min: 0.25,
  max: 150,
  minHands: 0.04,
  fadeHyst: 0.1,
  lodNear: 200,
  minYawLen: 0.05,
};

// max 12 -> 150, the same range as fleet/layout.js clampScale and layouts.py SCALE_MAX (a sphere may be made far bigger than the user)

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const r4 = (v) => Math.round(v * 1e4) / 1e4;

// The hands' horizontal direction (radians about +y, so a yaw rotation of the world adds to it), or null when they are one above
// the other (the yaw is not defined: it is kept).
export function lineYaw(a, b, minLen = SCALE.minYawLen) {
  const dx = b[0] - a[0],
    dz = b[2] - a[2];
  return Math.hypot(dx, dz) < minLen ? null : Math.atan2(-dz, dx);
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const ry = (v, t) => [
  v[0] * Math.cos(t) + v[2] * Math.sin(t),
  v[1],
  -v[0] * Math.sin(t) + v[2] * Math.cos(t),
];

// the yaw the hands turned since the grab (the last defined one while they are one above the other)
function turned(st, a, b) {
  const y = lineYaw(a, b);
  if (y != null && st.y0 != null) st.yawNow = wrap(y - st.y0);
  return st.yawNow || 0;
}

// The one two-hand solve, shared by spheres, chats and the menu: a similarity transform about a PIVOT. The pivot is
// the midpoint of the grabbed points (where the hands, or their rays on a panel, were at the grab); it translates with the hands'
// midpoint (P(t) = P0 + (handMid(t) - handMid(0))), the scale is the ratio of the hand distances and the yaw the turn of the line
// between the hands. A point X0 of the object goes to P(t) + yaw(X0 - P0) * k. At the grab k = 1, yaw = 0, P = P0: nothing moves,
// whatever the hands' place relative to the object (an earlier solve put the grabbed points AT the hands and jumped).
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

export function pivotBegin(left, right, grabA = null, grabB = null) {
  const m0 = mid(left, right);
  const p0 = Array.isArray(grabA) && Array.isArray(grabB) ? mid(grabA, grabB) : m0.slice();
  return {
    m0,
    p0,
    d0: Math.max(SCALE.minHands, dist(left, right)),
    y0: lineYaw(left, right),
    yawNow: 0,
  };
}

// {k (raw ratio), yaw, pivot (now)}
export function pivotNow(st, left, right) {
  const m = mid(left, right);
  return {
    k: Math.max(SCALE.minHands, dist(left, right)) / st.d0,
    yaw: turned(st, left, right),
    pivot: [0, 1, 2].map((i) => st.p0[i] + m[i] - st.m0[i]),
  };
}

// where the start point X0 is now under (pivot, yaw, k)
export function pivotMap(st, now, X0, k = now.k) {
  const v = ry([X0[0] - st.p0[0], X0[1] - st.p0[1], X0[2] - st.p0[2]], now.yaw);
  return [0, 1, 2].map((i) => now.pivot[i] + v[i] * k);
}

// Two hands scale a sphere: the pivot solve with the hands as the grabbed points. The scale is the start
// scale x the ratio of the hand distances, the sphere turns about the vertical with the line between the hands, and the sphere point
// under the hands' midpoint stays under it, so both grabbed points stay at their hands when the hands move rigidly.
export function begin(scale, centre, left, right) {
  return { ...pivotBegin(left, right), s0: Number(scale) || 1, c0: centre.slice(0, 3) };
}

export function twoHandScale(st, left, right) {
  const now = pivotNow(st, left, right);
  const raw = st.s0 * now.k;
  const s = clamp(raw, SCALE.min, SCALE.max);
  const c = pivotMap(st, now, st.c0, s / st.s0);
  return {
    scale: r4(s),
    centre: c.map(r4),
    yaw: r4(now.yaw),
    limit: raw > SCALE.max ? 'max' : raw < SCALE.min ? 'min' : null,
  };
}

// two hands turn a sphere freely in 3D as well as scaling it. The rotation is the shortest arc that takes the line
// between the hands at the grab to the line now, then a roll about the current line by the mean twist of the two controllers about it
// (`rollW` of it; 0 = no roll). The scale is the distance ratio as before (a turn at a constant distance never changes the size); the
// centre maps by the same similarity about the pivot, so the grabbed points stay with the hands. Panels keep the upright yaw solve.
// Pure, exact (no viscosity, no history but the last defined line while the hands nearly touch); tests/js/scale.test.mjs.
export const ROT3 = { rollW: 1, minLen: 0.04 };

const unit3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : null;
};

const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];

const qnorm = (q) => {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return q.map((x) => x / n);
};

// the shortest-arc quaternion taking unit a to unit b
export function arc(a, b) {
  const d = dot3(a, b);
  if (d > 1 - 1e-12) return [0, 0, 0, 1];
  if (d < -1 + 1e-9) {
    // a half turn: the axis is the vertical for a horizontal line (the hands swing round the user), else any perpendicular
    let p = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [-a[1], a[0], 0];
    const pd = dot3(p, a);
    p = [p[0] - a[0] * pd, p[1] - a[1] * pd, p[2] - a[2] * pd];
    if (Math.hypot(p[0], p[1], p[2]) < 1e-6) p = [0, -a[2], a[1]];
    const u = unit3(p);
    return [u[0], u[1], u[2], 0];
  }
  return qnorm([
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
    1 + d,
  ]);
}

// the twist angle of q about the unit axis n (swing-twist decomposition)
export function twistAbout(q, n) {
  const p = q[0] * n[0] + q[1] * n[1] + q[2] * n[2];
  return wrap(2 * Math.atan2(p, q[3]));
}

// how much a hand's twist reading can be trusted, 0..1. The twist of a residual rotation is undefined when that
// residual is a half turn about an axis across the line (hands crossed: the line swung round while the controller did not turn with
// it), and there it flips with the noise; its weight fades out from a residual swing of 90 degrees (1) to 180 (0).
function twistTrust(q, q0, A, n) {
  const r = qmul(qmul(q, qinv(q0)), qinv(A));
  const m = Math.hypot(r[3], r[0] * n[0] + r[1] * n[1] + r[2] * n[2]); // cos(half the swing)
  return clamp((m - 0.05) / 0.65, 0, 1);
}

export function beginRot(scale, centre, left, right, rotL = null, rotR = null) {
  const d0 = unit3(sub3(right, left)) || [1, 0, 0];
  return {
    ...pivotBegin(left, right),
    s0: Number(scale) || 1,
    c0: centre.slice(0, 3),
    u0: d0,
    uNow: d0,
    uPrev: d0,
    Ra: [0, 0, 0, 1],
    r0: Array.isArray(rotL) && Array.isArray(rotR) ? [rotL.slice(0, 4), rotR.slice(0, 4)] : null,
  };
}

// {scale, centre, q (the rotation since the grab), angle (deg), limit}
export function twoHandRotScale(st, left, right, rotL = null, rotR = null, P = ROT3) {
  const line = sub3(right, left);
  if (Math.hypot(line[0], line[1], line[2]) >= P.minLen) st.uNow = unit3(line);
  const u = st.uNow;
  // the swing is ACCUMULATED from frame-to-frame shortest arcs (never the one arc from the grab line, which has no
  // continuous choice when the hands cross and the line turns half way round: the sphere flipped across the plane through the hands)
  if (!st.Ra) {
    st.Ra = arc(st.u0, st.uNow);
    st.uPrev = st.uNow;
  }
  if (u !== st.uPrev) {
    st.Ra = qnorm(qmul(arc(st.uPrev, u), st.Ra));
    st.uPrev = u;
  }
  const A = st.Ra;
  let roll = 0;
  if (P.rollW && st.r0 && Array.isArray(rotL) && Array.isArray(rotR)) {
    // each hand's turn since the grab less the swing of the line = its twist about the line; the mean of the two
    const tw = (q, q0) => twistAbout(qmul(qmul(q, qinv(q0)), qinv(A)), u);
    const a = tw(rotL, st.r0[0]),
      b = tw(rotR, st.r0[1]);
    roll =
      wrap(a + wrap(b - a) / 2) *
      P.rollW *
      Math.min(twistTrust(rotL, st.r0[0], A, u), twistTrust(rotR, st.r0[1], A, u));
  }
  const R = qnorm(
    qmul(
      [
        u[0] * Math.sin(roll / 2),
        u[1] * Math.sin(roll / 2),
        u[2] * Math.sin(roll / 2),
        Math.cos(roll / 2),
      ],
      A,
    ),
  );
  const m = mid(left, right),
    k = Math.max(SCALE.minHands, dist(left, right)) / st.d0;
  const raw = st.s0 * k,
    s = clamp(raw, SCALE.min, SCALE.max),
    kk = s / st.s0;
  const v = qrot(R, sub3(st.c0, st.p0));
  const c = [0, 1, 2].map((i) => st.p0[i] + m[i] - st.m0[i] + v[i] * kk);
  const ang = (2 * Math.acos(Math.min(1, Math.abs(R[3]))) * 180) / Math.PI;
  return {
    scale: r4(s),
    centre: c.map(r4),
    q: R.map((x) => Math.round(x * 1e6) / 1e6),
    angle: r4(ang),
    limit: raw > SCALE.max ? 'max' : raw < SCALE.min ? 'min' : null,
  };
}

// the incremental rotation from the last frame's q to this one (for the spin input: the shell turns, the insides lag)
export function rotDelta(qPrev, q) {
  const d = qnorm(qmul(q, qinv(qPrev || [0, 0, 0, 1])));
  return d[3] < 0 ? d.map((x) => -x) : d;
}

export function touching(a, b, was = false) {
  const need = (Number(a.r) || 0) + (Number(b.r) || 0);
  const d = dist(a.pos, b.pos);
  return was ? d < need * (1 + SCALE.fadeHyst) : d < need;
}

export function faded(groups, big, head, prev = new Set()) {
  const out = new Set();
  const list = Array.isArray(groups) ? groups : [];
  const bigSet = new Set(big || []);
  for (const b of list) {
    if (!bigSet.has(b.id)) continue;
    const inside =
      Array.isArray(head) && dist(head, b.pos) < b.r * (prev.size ? 1 + SCALE.fadeHyst : 1);
    for (const o of list) {
      if (o.id === b.id || bigSet.has(o.id)) continue;
      if (inside || touching(b, o, prev.has(o.id))) out.add(o.id);
    }
  }
  return out;
}

export function nearestIdx(points, eye, n = SCALE.lodNear) {
  const list = Array.isArray(points) ? points : [];
  if (list.length <= n) return list.map((_, i) => i);
  return list
    .map((p, i) => [dist(p, eye), i])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .slice(0, n)
    .map((x) => x[1])
    .sort((a, b) => a - b);
}

// A panel (a chat or the menu) resized by two hands, one to one. At the grab each hand takes a point: the ray's
// hit when that hand points at the panel (`grab`), else the hand itself (no projection onto the plane: projecting moved the centre
// at the start). Each frame the pivot solve: width = start width x the ratio of the hand distances (2x apart: exactly 2x wider), the
// panel turns about the vertical with the line between the hands (it stays upright, keeps its pitch), and every point of it maps by
// the same similarity, so the grabbed points stay with the hands and nothing moves at the grab. No inertia, no history; the only
// clamp is the hard size limit (`limit` says which, for a haptic tick).
export const PANEL = { minW: 0.3, maxW: 2.4, aspect: 1.25, pxStep: 256, pxMax: 3584 }; // 3584 px: one chat stays under ~90 MB of texture

const qrot = (q, v) => {
  const [x, y, z, w] = q,
    tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
};

const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function panelBegin(width, place, left, right, opts = {}) {
  const pl = place && Array.isArray(place.pos) ? place : { pos: place, rot: [0, 0, 0, 1] };
  const c = pl.pos.slice(0, 3),
    rot = (Array.isArray(pl.rot) ? pl.rot : [0, 0, 0, 1]).slice(0, 4);
  const w0 = Number(width) || 0.9;
  const R = qrot(rot, [1, 0, 0]),
    U = qrot(rot, [0, 1, 0]);
  const ga = Array.isArray(opts.grabA) ? opts.grabA.slice(0, 3) : left.slice(0, 3),
    gb = Array.isArray(opts.grabB) ? opts.grabB.slice(0, 3) : right.slice(0, 3);
  const loc = (g) => {
    const v = sub3(g, c);
    return [dot3(v, R) / w0, dot3(v, U) / w0];
  };
  return {
    ...pivotBegin(left, right, ga, gb),
    w0,
    c0: c,
    rot0: rot,
    G: [ga, gb],
    L: [loc(ga), loc(gb)],
    minW: opts.minW || PANEL.minW,
    maxW: opts.maxW || PANEL.maxW,
    aspect: opts.aspect || PANEL.aspect,
  };
}

export function panelResize(st, left, right) {
  const now = pivotNow(st, left, right);
  const raw = st.w0 * now.k;
  const w = clamp(raw, st.minW, st.maxW);
  const rot = qmul([0, Math.sin(now.yaw / 2), 0, Math.cos(now.yaw / 2)], st.rot0);
  const centre = pivotMap(st, now, st.c0, w / st.w0).map(r4);
  return {
    width: r4(w),
    height: r4(w * st.aspect),
    centre,
    rot: rot.map(r4),
    yaw: r4(now.yaw),
    limit: raw > st.maxW ? 'max' : raw < st.minW ? 'min' : null,
  };
}

// the panel resize is a RAY-PLANE solve (it replaces the pivot solve for chats and the menu; spheres keep theirs). The
// panel's plane is fixed for the whole gesture (same normal, same distance, no turn: it stays upright and facing as it was). At the
// grab each controller's ray meets the plane at a_i (plane coordinates, remembered: the grabbed points). Every frame the CURRENT rays
// meet the same plane at h_i (a ray that misses or grazes keeps its last hit) and the panel is the in-plane similarity (uniform scale
// + translation, no roll) that maps the midpoint of a_1, a_2 exactly onto the midpoint of h_1, h_2 and scales by |h1 - h2| / |a1 - a2|
// about it: grip two bottom corners and the middle of the bottom edge stays at the midpoint of where the rays hit. Nothing moves at
// the grab (h = a). A grab whose rays do not both meet the plane well (grazing < minCos, or behind) is refused (null).
export const RAYRS = { minCos: 0.12, minSep: 0.02 };

// The plane is no longer fixed. It is carried RIGIDLY with the hands in the horizontal: it turns about the
// vertical by the turn of the horizontal line between the controllers (lineYaw; kept while they are one above the other) and moves
// with the controllers' midpoint (all three axes), i.e. the panel frame at time t is the grab frame put through the hands' own yaw +
// translation. The current rays meet THAT plane at h_i (plane coordinates), and the in-plane similarity above (midpoint of the
// grabbed points a_i onto the midpoint of h_i, scale |h1 - h2| / |a1 - a2|) places the panel in it. What is preserved: hands that move
// as one rigid body about the vertical (the user turning round, walking, raising both hands) leave every hand-to-grab-point vector
// fixed in the hands' frame (so each horizontal hand-to-grab distance is kept) and the size unchanged; hands that only turn the
// controllers in place (the hit points move) behave exactly as above. The grab points are kept in PANEL-LOCAL units (L_i = a_i / w0)
// and travel with the panel (translation, scale, yaw): grabPoints(). Nothing moves at the grab. Upright always (yaw only, no roll).
function planeHit(fr, ray, P = RAYRS) {
  if (!ray || !Array.isArray(ray.origin) || !Array.isArray(ray.dir)) return null;
  const dl = Math.hypot(ray.dir[0], ray.dir[1], ray.dir[2]) || 1,
    d = ray.dir.map((x) => x / dl);
  const dn = dot3(d, fr.n);
  if (Math.abs(dn) < P.minCos) return null;
  const t = dot3(sub3(fr.c0, ray.origin), fr.n) / dn;
  if (!(t > 0)) return null;
  const v = sub3(
    [ray.origin[0] + d[0] * t, ray.origin[1] + d[1] * t, ray.origin[2] + d[2] * t],
    fr.c0,
  );
  return [dot3(v, fr.R), dot3(v, fr.U)];
}

const origin3 = (r) => (r && Array.isArray(r.origin) ? r.origin : null);

export function rayBegin(width, place, rayA, rayB, opts = {}) {
  const pl = place && Array.isArray(place.pos) ? place : { pos: place, rot: [0, 0, 0, 1] };
  const rot = (Array.isArray(pl.rot) ? pl.rot : [0, 0, 0, 1]).slice(0, 4);
  const st = {
    c0: pl.pos.slice(0, 3),
    rot0: rot,
    n: qrot(rot, [0, 0, 1]),
    R: qrot(rot, [1, 0, 0]),
    U: qrot(rot, [0, 1, 0]),
    w0: Number(width) || 0.9,
    minW: opts.minW || PANEL.minW,
    maxW: opts.maxW || PANEL.maxW,
    aspect: opts.aspect || PANEL.aspect,
  };
  const a = planeHit(st, rayA),
    b = planeHit(st, rayB);
  if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1]) < RAYRS.minSep) return null;
  const oa = origin3(rayA),
    ob = origin3(rayB);
  return {
    ...st,
    a: [a, b],
    h: [a.slice(), b.slice()],
    L: [a.map((x) => x / st.w0), b.map((x) => x / st.w0)],
    m0: mid(oa, ob),
    y0: lineYaw(oa, ob),
    yawNow: 0,
  };
}

// the plane frame now: the grab frame carried by the hands' yaw and midpoint shift
export function rayFrame(st, rayA, rayB) {
  const oa = origin3(rayA),
    ob = origin3(rayB);
  const yaw = oa && ob ? turned(st, oa, ob) : st.yawNow || 0;
  const m = oa && ob ? mid(oa, ob) : st.mLast || st.m0;
  st.mLast = m;
  const rel = ry(sub3(st.c0, st.m0), yaw);
  return {
    yaw,
    c0: [0, 1, 2].map((i) => m[i] + rel[i]),
    n: ry(st.n, yaw),
    R: ry(st.R, yaw),
    U: ry(st.U, yaw),
    rot: qmul([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], st.rot0),
  };
}

// {width, height, centre, rot, yaw, hits: [h1, h2] (plane coordinates of the carried plane), grab: [g1, g2] (world), limit}
export function rayResize(st, rayA, rayB) {
  const fr = rayFrame(st, rayA, rayB);
  const ha = planeHit(fr, rayA),
    hb = planeHit(fr, rayB);
  if (ha) st.h[0] = ha;
  if (hb) st.h[1] = hb;
  const [a1, a2] = st.a,
    [h1, h2] = st.h;
  const raw =
    (st.w0 * Math.hypot(h1[0] - h2[0], h1[1] - h2[1])) / Math.hypot(a1[0] - a2[0], a1[1] - a2[1]);
  const w = clamp(raw, st.minW, st.maxW),
    k = w / st.w0;
  const ma = [(a1[0] + a2[0]) / 2, (a1[1] + a2[1]) / 2],
    mh = [(h1[0] + h2[0]) / 2, (h1[1] + h2[1]) / 2];
  // a panel point X (plane coordinates) goes to mh + (X - ma) k: the centre (X = 0) to mh - ma k
  const cx = mh[0] - ma[0] * k,
    cy = mh[1] - ma[1] * k;
  const centre = [0, 1, 2].map((i) => r4(fr.c0[i] + fr.R[i] * cx + fr.U[i] * cy));
  const out = {
    width: r4(w),
    height: r4(w * st.aspect),
    centre,
    rot: fr.rot.map(r4),
    yaw: r4(fr.yaw),
    hits: [h1.slice(), h2.slice()],
    limit: raw > st.maxW ? 'max' : raw < st.minW ? 'min' : null,
    frame: { c0: fr.c0, R: fr.R, U: fr.U },
  };
  out.grab = grabPoints(st, out);
  return out;
}

// where a plane point X (plane coordinates at the grab) is under a ray resize result (world)
export function rayMap(st, res, X) {
  const k = res.width / st.w0,
    fr = res.frame;
  const [a1, a2] = st.a,
    ma = [(a1[0] + a2[0]) / 2, (a1[1] + a2[1]) / 2];
  const v = [(X[0] - ma[0]) * k, (X[1] - ma[1]) * k];
  const h = res.hits,
    mh = [(h[0][0] + h[1][0]) / 2, (h[0][1] + h[1][1]) / 2];
  return [0, 1, 2].map((i) => fr.c0[i] + fr.R[i] * (mh[0] + v[0]) + fr.U[i] * (mh[1] + v[1]));
}

// the two grab points now (world): their panel-local units through the panel's current pose
export function grabPoints(st, res) {
  return st.L.map((L) => panelPoint(res, L).map(r4));
}

// where the start point X0 (e.g. a grabbed point) is under a resize result `res` (exact, for the tests and the debug log)
export function panelMap(st, res, X0) {
  const k = res.width / st.w0,
    v = ry(sub3(X0, st.c0), res.yaw);
  return [0, 1, 2].map((i) => res.centre[i] + v[i] * k);
}

// where a panel-local grab point (panel units, in its plane) is now
export function panelPoint(res, L) {
  const R = qrot(res.rot, [1, 0, 0]),
    U = qrot(res.rot, [0, 1, 0]);
  return [0, 1, 2].map((i) => res.centre[i] + R[i] * L[0] * res.width + U[i] * L[1] * res.width);
}

// the raster width of a chat that keeps its text as sharp at `width` m as the default panel at `base` px, in steps (fewer re-rasters)
export function panelPx(base, width, defW = 0.9, maxPx = PANEL.pxMax) {
  const want = Math.max(base, (base * (Number(width) || defW)) / defW);
  return Math.min(maxPx, Math.ceil(want / PANEL.pxStep) * PANEL.pxStep);
}
