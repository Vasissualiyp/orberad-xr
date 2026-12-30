import * as alyx from './alyx.js';
import { FLICK2, motion } from './gravity.js';

export const ARC = { arcOn: 1, arcTolDeg: 35, arcBackSpeed: 1.8 };

const D2R = Math.PI / 180;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const len = (a) => Math.hypot(a[0], a[1], a[2]);

const unit = (a) => {
  const l = len(a);
  return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0];
};

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const okV = (v) => Array.isArray(v) && v.length >= 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);

const r4 = (v) => Math.round(v * 1e4) / 1e4;

const r1 = (v) => Math.round(v * 10) / 10;

const acosD = (c) => Math.acos(Math.max(-1, Math.min(1, c))) / D2R;

// The arc test alone: -> {phi, arcOff, toward, m} when the release window's flick lies on the arc and is fast enough, else null.
// P: ALYX's flickSpeed / tiltDeg plus ARC's keys.
export function arcPull(trace, head, target = null, P = { ...alyx.ALYX, ...ARC }) {
  const list = Array.isArray(trace) ? trace : [];
  const last = list.length ? list[list.length - 1] : null;
  if (!last || !okV(last.p)) return null;
  const h = okV(head) ? head : [0, 1.6, 0];
  const m = motion(list, add(last.p, alyx.flickAxis(last.p, h, P)), FLICK2);
  if (!m || !(m.disp > 0.005) || !okV(m.dir)) return null;
  const up = [0, 1, 0];
  let b = null;
  if (okV(target)) {
    const tv = [h[0] - target[0], 0, h[2] - target[2]],
      tl = len(tv);
    if (tl >= 1e-6) b = mul(tv, 1 / tl);
  }
  if (!b) {
    const hv = [h[0] - last.p[0], 0, h[2] - last.p[2]],
      hl = len(hv);
    b = hl < 1e-6 ? [0, 0, 1] : mul(hv, 1 / hl);
  }
  const f = m.dir;
  const n = unit([
    up[1] * b[2] - up[2] * b[1],
    up[2] * b[0] - up[0] * b[2],
    up[0] * b[1] - up[1] * b[0],
  ]);
  const phi = Math.atan2(dot(f, b), dot(f, up)) / D2R;
  const phiC = Math.max(0, Math.min(90, phi));
  const arcOff =
    phi >= 0 && phi <= 90
      ? Math.asin(Math.max(0, Math.min(1, Math.abs(dot(f, n))))) / D2R
      : Math.min(acosD(dot(f, up)), acosD(dot(f, b)));
  if (arcOff > P.arcTolDeg) return null;
  const a = add(mul(up, Math.cos(phiC * D2R)), mul(b, Math.sin(phiC * D2R)));
  const m2 = motion(list, add(last.p, a), FLICK2);
  const need = P.flickSpeed + ((P.arcBackSpeed - P.flickSpeed) * phiC) / 90;
  if (!m2 || !(m2.toPeak >= need)) return null;
  return { phi: r1(phiC), arcOff: r1(arcOff), toward: r4(m2.toPeak), m };
}

// alyx.release, then (when it did not pull and arcOn) the arc: a flick on the arc is a pull (why 'arc'), whatever the plain
// release said otherwise (nudge, home or still): the arc comes before those.
export function release(
  trace,
  head,
  start,
  { dist = 2, pulled = false, target = null } = {},
  opts = {},
) {
  const P = { ...alyx.ALYX, ...ARC, ...opts };
  const r = alyx.release(trace, head, start, { dist, pulled }, opts);
  if (r.kind === 'pull' || !Number(P.arcOn)) return r;
  const a = arcPull(trace, head, target, P);
  if (!a) return r;
  const m = a.m;
  const off = acosD(m.cos);
  return {
    peak: r4(m.peak),
    toward: a.toward,
    away: 0,
    cos: r4(m.cos),
    wrist: r4(m.wrist),
    v: [0, 0, 0],
    off: r1(off),
    speed: r4(m.peak),
    kind: 'pull',
    why: 'arc',
    phi: a.phi,
    arcOff: a.arcOff,
  };
}

// alyx.alyxLine plus ` phi <deg>` for an arc pull
export function alyxLine(hand, r) {
  return (
    alyx.alyxLine(hand, r) + (r && r.phi != null ? ' phi ' + (Number(r.phi) || 0).toFixed(2) : '')
  );
}
