import { qinv, qmul, qrot } from '../math/near.js';

export const JITTER = { logMs: 2000, maxFrames: 2000 };

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const ok3 = (v) => Array.isArray(v) && v.length === 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);

const ok4 = (v) =>
  Array.isArray(v) && v.length === 4 && fin(v[0]) && fin(v[1]) && fin(v[2]) && fin(v[3]);

const qok = (q) => {
  if (!ok4(q)) return false;
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  return n >= 0.9 && n <= 1.1;
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const len = (a) => Math.hypot(a[0], a[1], a[2]);

const r2 = (x) => {
  const n = Math.round(x * 100) / 100;
  return Object.is(n, -0) ? 0 : n;
};

export function createJitter(src, path) {
  return {
    src: src == null ? null : src,
    path: path == null ? null : path,
    n: 0,
    prev: null,
    dT: [],
    dR: [],
  };
}

function qAngleDeg(a, b) {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const la = Math.hypot(a[0], a[1], a[2], a[3]),
    lb = Math.hypot(b[0], b[1], b[2], b[3]);
  if (!(la > 1e-12) || !(lb > 1e-12)) return 0;
  return (2 * Math.acos(Math.max(-1, Math.min(1, Math.abs(dot) / (la * lb)))) * 180) / Math.PI;
}

export function jitterAdd(st, pose, objPos, objRot = null) {
  if (!st || typeof st !== 'object') return st;
  if (!pose || typeof pose !== 'object' || !ok3(pose.pos) || !qok(pose.rot)) return st;
  if (!ok3(objPos)) return st;
  if (objRot != null && !qok(objRot)) return st;
  const rel = qrot(qinv(pose.rot), sub(objPos, pose.pos));
  const relQ = objRot ? qmul(qinv(pose.rot), objRot) : null;
  const prev = st.prev;
  const dT = st.dT ? st.dT.slice() : [];
  const dR = st.dR ? st.dR.slice() : [];
  let n = Number(st.n) || 0;
  if (prev) {
    dT.push(len(sub(rel, prev.rel)) * 1000);
    if (relQ && prev.relQ) dR.push(qAngleDeg(relQ, prev.relQ));
    n += 1;
    if (dT.length > JITTER.maxFrames) dT.splice(0, dT.length - JITTER.maxFrames);
    if (dR.length > JITTER.maxFrames) dR.splice(0, dR.length - JITTER.maxFrames);
  }
  return { ...st, n, prev: { rel, relQ }, dT, dR };
}

function stats(xs) {
  if (!xs.length) return { rms: 0, p90: 0 };
  let sum = 0;
  for (const x of xs) sum += x * x;
  const sorted = xs.slice().sort((a, b) => a - b);
  return { rms: Math.sqrt(sum / xs.length), p90: sorted[Math.floor(0.9 * (xs.length - 1))] };
}

export function jitterSummary(st) {
  const dT = st && Array.isArray(st.dT) ? st.dT : [];
  const dR = st && Array.isArray(st.dR) ? st.dR : [];
  const t = stats(dT),
    r = stats(dR);
  const hasRot = dR.length > 0;
  return {
    n: st ? Number(st.n) || 0 : 0,
    rmsMm: r2(t.rms),
    p90Mm: r2(t.p90),
    rotRmsDeg: hasRot ? r2(r.rms) : null,
    rotP90Deg: hasRot ? r2(r.p90) : 0,
    src: st && st.src != null ? st.src : null,
    path: st && st.path != null ? st.path : null,
  };
}

export function jitterLine(hand, sum, why) {
  const s = sum || {};
  const f = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0).toFixed(2);
  return (
    'grab jitter ' +
    hand +
    ' rms ' +
    f(s.rmsMm) +
    ' mm p90 ' +
    f(s.p90Mm) +
    ' mm' +
    (s.rotRmsDeg == null
      ? ''
      : ' rot rms ' + f(s.rotRmsDeg) + ' deg p90 ' + f(s.rotP90Deg) + ' deg') +
    ' over ' +
    (s.n == null ? 0 : s.n) +
    ' frames pose source ' +
    (s.src || '-') +
    ' path ' +
    (s.path || 'rigid') +
    ' (' +
    why +
    ')'
  );
}
