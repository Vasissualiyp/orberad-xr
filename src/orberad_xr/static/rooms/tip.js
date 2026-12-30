import { POINTSTICK, STICK } from '../kernel/dims.js';
import { qrot } from '../math/near.js';
import { PIVOT, TIPCAL, okV3, quatAngleDeg, quatMat, tipConfig, unit3 } from './layout.js';
import {
  ROOM_TIP_DEFAULT,
  apply,
  checkPoints,
  dist3,
  fin,
  frameFromPoints,
  posOf,
  qNorm,
  r4,
} from './room.js';
import { solveBest } from './solve.js';

function solveLinear6(A, b) {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 6; col++) {
    let piv = col;
    for (let r = col + 1; r < 6; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    if (piv !== col) {
      const t = M[piv];
      M[piv] = M[col];
      M[col] = t;
    }
    const d = M[col][col];
    for (let k = col; k < 7; k++) M[col][k] /= d;
    for (let r = 0; r < 6; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (Math.abs(f) < 1e-18) continue;
      for (let k = col; k < 7; k++) M[r][k] -= f * M[col][k];
    }
  }
  return M.map((row) => row[6]);
}

export function pivotSolve(samples) {
  const list = (Array.isArray(samples) ? samples : []).filter(
    (s) =>
      s && okV3(s.pos) && Array.isArray(s.rot) && s.rot.length >= 4 && s.rot.slice(0, 4).every(fin),
  );
  const n = list.length;
  let spreadDeg = 0;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = quatAngleDeg(list[i].rot, list[j].rot);
      if (a > spreadDeg) spreadDeg = a;
    }
  const fail = (why) => ({
    ok: false,
    off: [0, 0, 0],
    point: [0, 0, 0],
    rmsCm: Infinity,
    spreadDeg,
    n,
    why,
  });
  if (n < PIVOT.minSamples) return fail('few');
  if (spreadDeg < PIVOT.minSpreadDeg) return fail('spread');
  const A = Array.from({ length: 6 }, () => new Array(6).fill(0));
  const b = new Array(6).fill(0);
  for (const s of list) {
    const R = quatMat(s.rot);
    const t = s.pos.slice(0, 3);
    for (let r = 0; r < 3; r++) {
      const row = [R[r][0], R[r][1], R[r][2], r === 0 ? -1 : 0, r === 1 ? -1 : 0, r === 2 ? -1 : 0];
      const rhs = -t[r];
      for (let j = 0; j < 6; j++) {
        if (!row[j]) continue;
        b[j] += row[j] * rhs;
        for (let k = 0; k < 6; k++) if (row[k]) A[j][k] += row[j] * row[k];
      }
    }
  }
  const xs = solveLinear6(A, b);
  if (!xs) return fail('spread');
  const off = xs.slice(0, 3),
    point = xs.slice(3, 6);
  let sumSq = 0;
  for (const s of list) {
    const R = quatMat(s.rot);
    const t = s.pos.slice(0, 3);
    const err = [0, 1, 2].map(
      (r) => R[r][0] * off[0] + R[r][1] * off[1] + R[r][2] * off[2] + t[r] - point[r],
    );
    sumSq += err[0] * err[0] + err[1] * err[1] + err[2] * err[2];
  }
  const rmsCm = Math.sqrt(sumSq / n) * 100;
  const ok = rmsCm <= PIVOT.maxRmsCm + 1e-9;
  return {
    ok,
    off: off.map(r4),
    point: point.map(r4),
    rmsCm: Math.round(rmsCm * 1000) / 1000,
    spreadDeg: Math.round(spreadDeg * 100) / 100,
    n,
    why: ok ? null : 'rms',
  };
}

// the tip of a controller: c = {rayPose: {origin, dir} | {pos, rot}, gripPose: {pos, rot}, fingertip: {pos, rot}}.
// -> {pos, rot, dir, source: 'hand' | 'ray' | 'grip'} or null
export function resolveTip(c, T = ROOM_TIP_DEFAULT) {
  if (!c) return null;
  const cfg = tipConfig(T);
  const fwd = Number(cfg.fwd) || 0;
  // only a pure tracked hand (no gamepad) uses the fingertip; a controller uses its target-ray origin (+ fwd).
  if (c.pure === true && c.fingertip && okV3(c.fingertip.pos))
    return {
      pos: c.fingertip.pos.slice(0, 3),
      rot: (c.fingertip.rot || [0, 0, 0, 1]).slice(0, 4),
      dir: null,
      source: 'hand',
    };
  // a calibrated tip offset turns with the controller: pos = t + R * off.
  const tc =
    c.hand != null &&
    TIPCAL[c.hand] &&
    Array.isArray(TIPCAL[c.hand].off) &&
    okV3(TIPCAL[c.hand].off)
      ? TIPCAL[c.hand].off
      : null;
  const rp0 = c.rayPose;
  if (
    tc &&
    rp0 &&
    Array.isArray(rp0.rot) &&
    rp0.rot.length >= 4 &&
    rp0.rot.slice(0, 4).every(fin)
  ) {
    const t0 = okV3(rp0.origin)
      ? rp0.origin.slice(0, 3)
      : okV3(rp0.pos)
        ? rp0.pos.slice(0, 3)
        : null;
    if (t0) {
      const q = qNorm(rp0.rot.slice(0, 4));
      const ro = qrot(q, tc);
      const pos = [t0[0] + ro[0], t0[1] + ro[1], t0[2] + ro[2]];
      const dir = okV3(rp0.dir) ? unit3(rp0.dir) : unit3(qrot(q, [0, 0, -1]));
      return { pos, rot: q, dir, source: 'ray' };
    }
  }
  let ray = null;
  const rp = c.rayPose;
  if (rp && okV3(rp.origin) && okV3(rp.dir))
    ray = { origin: rp.origin.slice(0, 3), dir: unit3(rp.dir), rot: null };
  else if (rp && okV3(rp.pos)) {
    const q = Array.isArray(rp.rot) ? rp.rot : [0, 0, 0, 1];
    ray = { origin: rp.pos.slice(0, 3), dir: unit3(qrot(q, [0, 0, -1])), rot: q.slice(0, 4) };
  }
  const g =
    c.gripPose && okV3(c.gripPose.pos)
      ? { pos: c.gripPose.pos.slice(0, 3), rot: (c.gripPose.rot || [0, 0, 0, 1]).slice(0, 4) }
      : null;
  const along = (p, d) => (d ? [0, 1, 2].map((i) => p[i] + d[i] * fwd) : p.slice(0, 3));
  if (ray && ray.dir && (!Number(cfg.grip) || !g))
    return {
      pos: along(ray.origin, ray.dir),
      rot: ray.rot || (g ? g.rot : [0, 0, 0, 1]),
      dir: ray.dir,
      source: 'ray',
    };
  if (g) {
    const d = unit3(qrot(g.rot, [0, 0, -1]));
    return { pos: along(g.pos, d), rot: g.rot, dir: d, source: 'grip' };
  }
  return null;
}

// the exact placement log line; xyz is 3 decimals joined by commas, distance is cm when the ray origin and the grip
// centre are both known ('-' otherwise).
export function tipLine(hand, c, tip) {
  const rp = c && c.rayPose;
  let origin = null;
  if (rp && okV3(rp.origin)) origin = rp.origin.slice(0, 3);
  else if (rp && okV3(rp.pos)) origin = rp.pos.slice(0, 3);
  const grip = c && c.gripPose && okV3(c.gripPose.pos) ? c.gripPose.pos.slice(0, 3) : null;
  const xyz = (v) => (v ? v.map((x) => Number(x).toFixed(3)).join(',') : '-');
  const dist = origin && grip ? (dist3(origin, grip) * 100).toFixed(1) : '-';
  const src = tip && tip.source != null ? tip.source : '-';
  return (
    'room tip ' +
    hand +
    ' src ' +
    src +
    ' origin ' +
    xyz(origin) +
    ' grip ' +
    xyz(grip) +
    ' dist ' +
    dist +
    ' cm'
  );
}

// far placement: the point is `dist` m along the controller's ray; the stick sets the distance: pushed fully it runs at `rate`
// m/s, pushed halfway (fineLo .. fineHi) it steps `fineStep` m every `fineMs` (1 cm ticks); the dot keeps an angular size of a 2 cm
// dot at arm's length (dotK x distance, never smaller than the 6 mm tip)
export const FAR = {
  rate: 1.0,
  fineLo: 0.2,
  fineHi: 0.7,
  fineStep: 0.01,
  fineMs: 120,
  min: 0,
  max: 8,
  dotR: 0.006,
  dotK: 0.0167,
};

export function farPoint(ray, dist) {
  if (!ray || !okV3(ray.origin) || !okV3(ray.dir)) return null;
  const d = unit3(ray.dir);
  return d ? [0, 1, 2].map((i) => ray.origin[i] + d[i] * Math.max(0, Number(dist) || 0)) : null;
}

// st {dist, acc (ms of fine push not yet stepped)}; y < 0 (stick up) = farther. -> new st
export function farStick(st, y, dt, P = FAR) {
  const yy = Number(y) || 0,
    a = Math.abs(yy),
    ms = Math.max(0, Number(dt) || 0) * 1000;
  const out = { dist: Number(st && st.dist) || 0, acc: Number(st && st.acc) || 0 };
  if (a < P.fineLo) {
    out.acc = 0;
    return out;
  }
  const sgn = yy < 0 ? 1 : -1;
  if (a < P.fineHi) {
    out.acc += ms;
    while (out.acc >= P.fineMs) {
      out.acc -= P.fineMs;
      out.dist += sgn * P.fineStep;
    }
  } else {
    out.acc = 0;
    out.dist += (((sgn * P.rate * (a - P.fineHi)) / (1 - P.fineHi)) * ms) / 1000;
  }
  out.dist = Math.round(Math.max(P.min, Math.min(P.max, out.dist)) * 1e4) / 1e4;
  return out;
}

export function dotRadius(dist, P = FAR) {
  return Math.max(P.dotR, P.dotK * Math.max(0, Number(dist) || 0));
}

// the marker (or a point near the ray) the ray passes closest to, within max(tolM, tolDeg of its distance): {i, t (along the ray)}
export function rayPickPoint(ray, points, { tolM = 0.03, tolRad = 0.035 } = {}) {
  if (!ray || !okV3(ray.origin) || !okV3(ray.dir)) return null;
  const d = unit3(ray.dir);
  let best = null;
  (Array.isArray(points) ? points : []).forEach((p, i) => {
    const pos = p && (okV3(p.pos) ? p.pos : okV3(p) ? p : null);
    if (!pos) return;
    const v = [pos[0] - ray.origin[0], pos[1] - ray.origin[1], pos[2] - ray.origin[2]];
    const t = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
    if (t <= 0) return;
    const perp = Math.hypot(v[0] - d[0] * t, v[1] - d[1] * t, v[2] - d[2] * t);
    if (perp > Math.max(tolM, tolRad * t)) return;
    if (!best || perp / t < best.k)
      best = { i: p && Number.isInteger(p.i) ? p.i : i, t, k: perp / t };
  });
  return best ? { i: best.i, t: best.t } : null;
}

// ---- named calibration and reference points ------------------------------------------
// A room has up to 12 named points (room.calib.points[], in the order they are touched); each has `use`: true = it defines the
// frame (the solve), false = a named reference point (shown, re-touched in align mode for its own residual, a Go-to target, never in
// the solve). Points without `use` (older rooms) all count. Names: control characters stripped, 40 characters, unique within the room
// case-insensitively (a repeat gets " 2", " 3").
// every point is a frame point by default, up to useMax (8); later ones are reference points
export const NAMED = { max: 12, useDefault: 8, useMax: 8, nameMax: 40, recent: 6 };

export function cleanName(text) {
  return String(text == null ? '' : text)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAMED.nameMax);
}

export function uniqueNames(names) {
  const seen = new Set();
  return (Array.isArray(names) ? names : []).map((n0) => {
    const base = cleanName(n0) || 'Point';
    let n = base,
      k = 2;
    while (seen.has(n.toLowerCase())) {
      const suf = ' ' + k++;
      n = base.slice(0, NAMED.nameMax - suf.length) + suf;
    }
    seen.add(n.toLowerCase());
    return n;
  });
}

// the use flags of a point list (missing: the first useDefault points, or every point of an old room with no flag at all)
export function useFlags(points) {
  const list = Array.isArray(points) ? points : [];
  const any = list.some((p) => p && typeof p.use === 'boolean');
  let n = 0;
  // at most useMax frame points (the first ones that ask for it); an old room with no flags uses every point (up to useMax)
  return list.map((p, i) => {
    const u = p && typeof p.use === 'boolean' ? p.use : any ? i < NAMED.useDefault : true;
    return u && ++n <= NAMED.useMax;
  });
}

// the frame from the USE points only (the first two of them, as frameFromPoints); null when they do not define one
export function frameOfUse(pts, use) {
  const u = pts.filter((p, i) => use[i]);
  if (checkPoints(u)) return null;
  return frameFromPoints(u[0], u[1]);
}

// align: the solve over the captured USE points (room coordinates roomPts[i] <-> session sessPts[i], null = not touched), and the
// residual of EVERY captured point under it (a reference point's own check: 'Mark B 1.5 cm')
// `tilt` is the room's tilt prior (null = level); the solve is solveBest (the full fit only when the points show a
// tilt), its `tilt` / `model` / `fit` ride along
export function solveNamed(roomPts, sessPts, use, tilt = null) {
  const idx = [];
  for (let i = 0; i < sessPts.length; i++) if (sessPts[i] && use[i] && roomPts[i]) idx.push(i);
  if (idx.length < 2) return null;
  const s = solveBest(
    idx.map((i) => roomPts[i]),
    idx.map((i) => sessPts[i]),
    tilt,
  );
  const per = sessPts.map((p, i) =>
    p && roomPts[i] ? Math.round(dist3(apply(s.T, posOf(roomPts[i])), posOf(p)) * 1000) / 10 : null,
  );
  return { ...s, residualCm: idx.length === 2 ? null : s.residualCm, perCm: per, used: idx };
}

// one stick step on a held calibration point. st {dist, acc}; y < 0 = stick forward = farther (unless
// P.invert); trig: precision (one `step` per 1/stepHz s of deflection, counted in acc); else continuous at rate x dist m/s. The dead
// zone is the panels' (STICK.dead). -> {dist, acc, moved}
export function pointStick(st, { y = 0, dt = 0, trig = false } = {}, P = POINTSTICK) {
  const d0 = Math.max(P.min, Math.min(P.max, Number(st && st.dist) || P.min));
  const yy = Number(y) || 0,
    t = Math.max(0, Number(dt) || 0);
  if (Math.abs(yy) < STICK.dead || !t)
    return { dist: d0, acc: trig ? Number(st && st.acc) || 0 : 0, moved: false };
  const live = (Math.sign(yy) * (Math.abs(yy) - STICK.dead)) / (1 - STICK.dead);
  const dir = (P.invert ? 1 : -1) * Math.sign(live); // forward (y < 0) = farther
  let dist = d0,
    acc = Number(st && st.acc) || 0;
  if (trig) {
    acc += Math.abs(live) * P.stepHz * t;
    const n = Math.floor(acc + 1e-9);
    acc -= n;
    dist = d0 + dir * n * P.step;
  } else {
    acc = 0;
    dist = d0 + dir * Math.abs(live) * Math.max(P.minRate, P.rate * d0) * t;
  }
  dist = Math.max(P.min, Math.min(P.max, Math.round(dist * 1e6) / 1e6));
  return { dist, acc, moved: dist !== d0 };
}
