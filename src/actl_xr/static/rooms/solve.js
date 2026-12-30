import { localToWorld, worldToLocal, yawOf, yawQuat } from '../math/geom.js';
import { qmul, qrot } from '../math/near.js';
import {
  ROOM,
  apply,
  applyRot,
  compose,
  dist3,
  f95,
  fin,
  fromPose,
  invert,
  isObj,
  posOf,
  qNorm,
  r4,
  solveYawT,
  tiltOf,
  tiltQuat,
} from './room.js';

const sse = (T, ra, sb) =>
  ra.reduce((acc, p, i) => {
    const d = dist3(apply(T, p), sb[i]);
    return acc + d * d;
  }, 0);

const stats = (T, ra, sb) => {
  let sumSq = 0,
    max = 0;
  for (let i = 0; i < ra.length; i++) {
    const d = dist3(apply(T, ra[i]), sb[i]);
    sumSq += d * d;
    if (d > max) max = d;
  }
  return {
    residualCm: Math.sqrt(sumSq / ra.length) * 100,
    maxCm: max * 100,
    floorDyCm: T.t[1] * 100,
  };
};

// the level fit after the room points are tilted by `tilt` (null = none): solveYawT's answer with T = yawT o tilt
export function solveTilted(roomPts, sessPts, tilt) {
  const tq = tiltQuat(tilt);
  const ra = (Array.isArray(roomPts) ? roomPts : []).map(posOf);
  const sb = (Array.isArray(sessPts) ? sessPts : []).map(posOf);
  const n = Math.min(ra.length, sb.length);
  if (!tilt) return solveYawT(ra.slice(0, n), sb.slice(0, n));
  const s = solveYawT(
    ra.slice(0, n).map((p) => qrot(tq, p)),
    sb.slice(0, n),
  );
  const T = compose(s.T, { q: tq, t: [0, 0, 0] });
  return { T, ...stats(T, ra.slice(0, n), sb.slice(0, n)) };
}

// symmetric 4x4 Jacobi eigen-decomposition: the eigenvector of the largest eigenvalue
function topEigen4(M) {
  const a = M.map((r) => r.slice()),
    v = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += a[p][q] * a[p][q];
    if (off < 1e-22) break;
    for (let p = 0; p < 4; p++)
      for (let q = p + 1; q < 4; q++) {
        if (Math.abs(a[p][q]) < 1e-30) continue;
        const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1),
          s = t * c;
        for (let k = 0; k < 4; k++) {
          const akp = a[k][p],
            akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 4; k++) {
          const apk = a[p][k],
            aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 4; k++) {
          const vkp = v[k][p],
            vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (a[i][i] > a[best][best]) best = i;
  return [v[0][best], v[1][best], v[2][best], v[3][best]];
}

// the full rigid fit (rotation + translation, scale 1) of room -> session points; null below 3 points or for a (nearly) straight line
export function fitRigid(roomPts, sessPts) {
  const ra = (Array.isArray(roomPts) ? roomPts : []).map(posOf);
  const sb = (Array.isArray(sessPts) ? sessPts : []).map(posOf);
  const n = Math.min(ra.length, sb.length);
  if (n < 3) return null;
  const ca = [0, 0, 0],
    cb = [0, 0, 0];
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      ca[k] += ra[i][k] / n;
      cb[k] += sb[i][k] / n;
    }
  // the room points must span a plane (a line leaves the roll about it free)
  let off = 0;
  const e = [ra[1][0] - ra[0][0], ra[1][1] - ra[0][1], ra[1][2] - ra[0][2]];
  const el = Math.hypot(e[0], e[1], e[2]) || 1;
  for (let i = 2; i < n; i++) {
    const v = [ra[i][0] - ra[0][0], ra[i][1] - ra[0][1], ra[i][2] - ra[0][2]];
    off = Math.max(
      off,
      Math.hypot(e[1] * v[2] - e[2] * v[1], e[2] * v[0] - e[0] * v[2], e[0] * v[1] - e[1] * v[0]) /
        el,
    );
  }
  if (off < ROOM.minOffLine) return null;
  const S = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < n; i++) {
    const a = [ra[i][0] - ca[0], ra[i][1] - ca[1], ra[i][2] - ca[2]],
      b = [sb[i][0] - cb[0], sb[i][1] - cb[1], sb[i][2] - cb[2]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += a[r] * b[c];
  }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  const [w, x, y, z] = topEigen4(N);
  const q = qNorm([x, y, z, w]);
  const rc = qrot(q, ca);
  const T = { q, t: [cb[0] - rc[0], cb[1] - rc[1], cb[2] - rc[2]] };
  return { T, ...stats(T, ra.slice(0, n), sb.slice(0, n)) };
}

// the solve the alignment uses: the level fit from the prior tilt, or the full fit when the points show a tilt (F test, <= tiltMaxDeg).
// -> solveYawT's fields + {tilt: [rx, rz] | null (the tilt this T carries), model: 'level' | 'prior' | 'tilt', fit: {levelCm, fullCm,
// tiltDeg, F, crit}} (fit: the diagnostic, null below 3 points)
export function solveBest(roomPts, sessPts, prior = null) {
  const ra = (Array.isArray(roomPts) ? roomPts : []).map(posOf);
  const sb = (Array.isArray(sessPts) ? sessPts : []).map(posOf);
  const n = Math.min(ra.length, sb.length);
  const base = solveTilted(ra.slice(0, n), sb.slice(0, n), prior);
  const out = { ...base, tilt: prior, model: prior ? 'prior' : 'level', fit: null };
  if (n < ROOM.tiltMinPts) return out;
  const full = fitRigid(ra.slice(0, n), sb.slice(0, n));
  if (!full) return out;
  const tl = tiltOf(full.T.q);
  const s0 = sse(base.T, ra.slice(0, n), sb.slice(0, n)),
    s1 = sse(full.T, ra.slice(0, n), sb.slice(0, n));
  const df = 3 * n - 6;
  const F = s1 > 1e-12 ? (s0 - s1) / 2 / (s1 / df) : s0 > 1e-8 ? Infinity : 0;
  out.fit = {
    levelCm: base.residualCm,
    fullCm: full.residualCm,
    tiltDeg: tl.deg,
    tilt: tl.vec.map(r4),
    F: fin(F) ? Math.round(F * 100) / 100 : 1e9,
    crit: f95(df),
  };
  if (F > f95(df) && tl.deg <= ROOM.tiltMaxDeg) {
    const tilt = tl.deg < ROOM.tiltMinDeg ? null : tl.vec.map(r4);
    return { ...full, tilt, model: 'tilt', fit: out.fit };
  }
  return out;
}

// how well the first two points condition the approximate frame: the horizontal separation `h` and, per other stored point, the
// expected error of its ghost (per-coordinate touch error sigma: the yaw error 2 sigma^2 / h^2 times the point's horizontal lever from
// the pair's midpoint, plus the midpoint's own sigma^2 / 2 per coordinate), given as a ~95 % bound (2 x the RMS). weak: h <
// approxGoodH, a ghost farther than approxLever x h from the midpoint, or a ghost that may be > approxWeakCm off.
export function approxCondition(roomPts, sigmaCm = ROOM.approxSigmaCm, mismatchCm = 0) {
  const baseSig = fin(Number(sigmaCm)) ? Number(sigmaCm) : ROOM.approxSigmaCm;
  const mm = fin(Number(mismatchCm)) ? Math.max(0, Number(mismatchCm)) : 0;
  const sigma = Math.max(baseSig, mm / Math.sqrt(2));
  const list = (Array.isArray(roomPts) ? roomPts : []).map(posOf);
  if (list.length < 2) return { h: 0, unc: [], worstCm: 0, lever: 0, weak: false };
  const a = list[0],
    b = list[1];
  const h = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const m = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2];
  const unc = [];
  let worst = 0,
    lever = 0;
  for (let i = 2; i < list.length; i++) {
    const L = Math.hypot(list[i][0] - m[0], list[i][2] - m[1]);
    const u = 2 * sigma * Math.sqrt(1.5 + (2 * (L * L)) / Math.max(1e-6, h * h));
    unc.push({ i, cm: Math.round(u * 10) / 10, leverM: Math.round(L * 100) / 100 });
    if (u > worst) worst = u;
    if (h > 1e-6 && L / h > lever) lever = L / h;
  }
  return {
    h: Math.round(h * 100) / 100,
    unc,
    worstCm: Math.round(worst * 10) / 10,
    lever: Math.round(lever * 100) / 100,
    weak: h < ROOM.approxGoodH || lever > ROOM.approxLever || worst > ROOM.approxWeakCm,
  };
}

// The ghost (predicted) place of every stored point beyond the first two under the approximate frame T: [{i, pos}] (room coordinates
// of `calibPts` mapped to the session). No matter how poor the approximation: the prediction is only where to START the nudge.
export function predictRest(T, calibPts, from = 2) {
  const list = Array.isArray(calibPts) ? calibPts : [];
  const out = [];
  for (let i = from; i < list.length; i++) out.push({ i, pos: apply(T, posOf(list[i])).map(r4) });
  return out;
}

function median(values) {
  const a = values.slice().sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function averageTransforms(list) {
  const arr = (Array.isArray(list) ? list : []).filter(
    (T) =>
      T &&
      Array.isArray(T.q) &&
      T.q.length === 4 &&
      T.q.every(fin) &&
      Array.isArray(T.t) &&
      T.t.length === 3 &&
      T.t.every(fin),
  );
  if (!arr.length) return null;
  const ts = arr.map((T) => T.t);
  const med = [0, 1, 2].map((k) => median(ts.map((t) => t[k])));
  const inl = arr.filter((T) => dist3(T.t, med) <= ROOM.outlierCm / 100 + 1e-12);
  const kept = inl.length ? inl : arr;
  const t = [0, 1, 2].map((k) => median(kept.map((T) => T.t[k])));
  let sx = 0,
    sy = 0;
  for (const T of kept) {
    const y = yawOf(T.q);
    sx += Math.cos(y);
    sy += Math.sin(y);
  }
  const mag = Math.hypot(sx, sy);
  const yaw = mag < 1e-9 ? yawOf(kept[0].q) : Math.atan2(sy, sx);
  return { q: yawQuat(yaw), t };
}

export function stageTransform(stagePose, fpStage) {
  const A = fromPose(stagePose && stagePose.pos, stagePose && stagePose.rot);
  const B = fromPose(fpStage && fpStage.pos, fpStage && fpStage.rot);
  return compose(A, invert(B));
}

export function stageFingerprint(T, stagePose) {
  const inv = invert(T);
  const pos = apply(inv, stagePose && stagePose.pos);
  const rot = applyRot(inv, stagePose && stagePose.rot);
  return { pos, rot };
}

export function boundsSummary(points) {
  const pts = (Array.isArray(points) ? points : []).map((p) => {
    if (Array.isArray(p)) return { x: Number(p[0]) || 0, z: Number(p[2] ?? p[1]) || 0 };
    return { x: Number(p && p.x) || 0, z: Number(p && p.z) || 0 };
  });
  const n = pts.length;
  let area = 0,
    perim = 0;
  if (n >= 3) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i],
        b = pts[(i + 1) % n];
      sum += a.x * b.z - b.x * a.z;
    }
    area = Math.abs(sum) / 2;
  }
  if (n >= 2) {
    for (let i = 0; i < n; i++) {
      const a = pts[i],
        b = pts[(i + 1) % n];
      perim += Math.hypot(b.x - a.x, b.z - a.z);
    }
  }
  return { area: r4(area), perim: r4(perim), n };
}

function relDiff(a, b) {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  if (scale < 1e-12) return 0;
  return Math.abs(a - b) / scale;
}

export function matchBounds(a, b, tol = ROOM.boundsTol) {
  if (!a || !b) return false;
  const aa = Number(a.area),
    ab = Number(b.area);
  const pa = Number(a.perim),
    pb = Number(b.perim);
  if (![aa, ab, pa, pb].every(Number.isFinite)) return false;
  const t = fin(tol) ? tol : ROOM.boundsTol;
  return relDiff(aa, ab) <= t + 1e-12 && relDiff(pa, pb) <= t + 1e-12;
}

export function suggestRoom(rooms, boundsNow) {
  const list = Array.isArray(rooms) ? rooms : isObj(rooms) ? Object.values(rooms) : [];
  const out = [];
  for (const r of list) {
    if (!r || !r.fingerprint || !r.fingerprint.bounds) continue;
    if (!matchBounds(r.fingerprint.bounds, boundsNow)) continue;
    const ea = relDiff(Number(r.fingerprint.bounds.area), Number(boundsNow.area));
    const ep = relDiff(Number(r.fingerprint.bounds.perim), Number(boundsNow.perim));
    const score = r4(Math.max(0, 1 - Math.max(ea, ep)));
    out.push({ id: r.id, score });
  }
  out.sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));
  return out;
}

export function plan(caps, room, have) {
  const c = caps || {},
    r = room || {},
    h = have || {};
  const out = [];
  if (c.persist && Number(h.handles) > 0) out.push('anchor');
  if (c.stage && h.stagePose && r.fingerprint && r.fingerprint.stage) out.push('stage');
  const hasCalib = r.calib && Array.isArray(r.calib.points) && r.calib.points.length >= 2;
  out.push(hasCalib ? 'calib' : 'create');
  return out;
}

export function drift(savedPose, nowPose) {
  const a = savedPose || {},
    b = nowPose || {};
  const pa = posOf(a.pos),
    pb = posOf(b.pos);
  const d = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
  const cm = r4(Math.hypot(d[0], d[1], d[2]) * 100);
  const qa = qNorm(a.rot),
    qb = qNorm(b.rot);
  const dot = Math.max(
    -1,
    Math.min(1, Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3])),
  );
  const deg = r4((2 * Math.acos(dot) * 180) / Math.PI);
  return { cm, deg, d: d.map(r4) };
}

const viewYaw = (view) => {
  if (!view) return 0;
  if (typeof view === 'number') return fin(view) ? view : 0;
  return fin(Number(view.yaw)) ? Number(view.yaw) : 0;
};

export function toLocal(place, T, view) {
  const p = place || {};
  const pRef = apply(T, posOf(p.pos));
  const pos = worldToLocal(pRef, view);
  const qRef = applyRot(T, p.rot);
  const q = qNorm(qmul(yawQuat(-viewYaw(view)), qRef));
  return {
    pos,
    rot: q,
    space: 'local-floor',
    ...(fin(p.scale) ? { scale: p.scale } : {}),
    ...immOf(p),
  }; // a group's two-hand scale is part of the place
}

export function toRoom(place, T, view, rid) {
  const p = place || {};
  const refPos = localToWorld(posOf(p.pos), view);
  const inv = invert(T);
  const pos = apply(inv, refPos);
  const qRef = qNorm(qmul(yawQuat(viewYaw(view)), qNorm(p.rot)));
  const q = qNorm(qmul(inv.q, qRef));
  return {
    pos,
    rot: q,
    space: { room: rid },
    ...(fin(p.scale) ? { scale: p.scale } : {}),
    ...immOf(p),
  };
}

// a group's saved immersive sizes and standing place travel with the place; `home` is a local point and is not carried across spaces
function immOf(p) {
  if (!p || !isObj(p.immerse)) return {};
  const { home, ...rest } = p.immerse;
  return Object.keys(rest).length ? { immerse: rest } : {};
}

export const isRoomSpace = (s) =>
  isObj(s) && Object.keys(s).length === 1 && typeof s.room === 'string';

export function hasRoomPlaces(layout) {
  if (!isObj(layout)) return false;
  if (isObj(layout.groups))
    for (const v of Object.values(layout.groups)) if (v && isRoomSpace(v.space)) return true;
  if (Array.isArray(layout.panels))
    for (const p of layout.panels) if (p && p.place && isRoomSpace(p.place.space)) return true;
  if (isObj(layout.pulled))
    for (const v of Object.values(layout.pulled)) if (v && isRoomSpace(v.space)) return true;
  return false;
}
