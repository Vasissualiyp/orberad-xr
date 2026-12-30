// near grab without the ray (target by priority with hysteresis, grab offset, hand velocity). Pure; tests/js/near.test.mjs.
export const NEAR = {
  orbPad: 0.06,
  shellBand: 0.07,
  panelDepth: 0.08,
  keep: 1.3,
  reach: 0.6,
  velMs: 120,
  grabBuffer: 0.15, // a sphere is grabbed from up to this far OUTSIDE its surface too (and anywhere inside)
  fitMs: 100, // the release velocity is the least-squares slope of the last fitMs of positions
  fitEnd: 1, // 1 = the fit's velocity AT the release (a quadratic fit: an accelerating throw is not read 50 ms late)
  fitEndMax: 1.5, // ... never more than this times the straight fit's speed (noise)
  agentPad: 0.15, // the grip takes the agent the ray points at from up to this far outside its orb (grabBuffer, for agents)
  // every agent / project padding is relative to the drawn radius: clamp(agentPadK * r, agentPadMin, the old fixed value
  // (agentPad / orbPad / TIP.reach, which stay the maxima)), so a tiny sphere's agent is taken when touched, not from 3 cm away
  agentPadK: 1.0,
  agentPadMin: 0.005,
};

export const padFor = (r, max, P = NEAR) =>
  Math.max(
    0,
    Math.min(
      Number(max) || 0,
      Math.max(
        Number(P.agentPadMin) || 0,
        (Number(P.agentPadK) || 0) * Math.max(0, Number(r) || 0),
      ),
    ),
  );

const RANK = { agent: 0, crystal: 1, project: 1, shell: 2, group: 2, panel: 3 };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const len = (a) => Math.hypot(a[0], a[1], a[2]);

export function zoneOf(hand, c, slack = 1) {
  if (!c || !Array.isArray(c.pos)) return Infinity;
  const v = sub(hand, c.pos);
  if (c.kind === 'panel') {
    const n = c.normal || [0, 0, 1],
      r = c.right || [1, 0, 0],
      u = c.up || [0, 1, 0];
    const dz = Math.abs(dot(v, n)),
      dx = Math.abs(dot(v, r)),
      dy = Math.abs(dot(v, u));
    if (
      dz > NEAR.panelDepth * slack ||
      dx > ((c.w || 0.5) / 2) * slack ||
      dy > ((c.h || 0.5) / 2) * slack
    )
      return Infinity;
    return dz / (NEAR.panelDepth * slack);
  }
  const d = len(v);
  if (d > NEAR.reach * slack + (c.r || 0)) return Infinity;
  if (c.kind === 'shell' || c.kind === 'group') return sphereZone(d, c.r || 0, slack);
  // an agent the ray points at (c.padded) is taken from up to agentPad off its orb; any other agent only at its orb (a
  // small sphere's agents would otherwise cover its whole glass and the hand could never take the sphere)
  const padded = (c.kind === 'agent' || c.kind === 'project') && c.padded;
  const reach =
    ((c.r || 0) + padFor(c.r, padded ? Math.max(NEAR.orbPad, NEAR.agentPad) : NEAR.orbPad)) * slack;
  return d <= reach ? d / reach : Infinity;
}

// How well a hand at distance d from a sphere's centre touches it (smaller is better, Infinity = not at all):
// on the glass (within the band either side) 0..0.5, in the buffer outside up to grabBuffer 0.5..1, anywhere deeper inside 1..1.5 (so a
// small sphere whose glass the hand touches wins over a big one the hand is merely inside). Inside counts exactly like the surface.
export function sphereZone(d, r, slack = 1) {
  const band = NEAR.shellBand * slack,
    buf = Math.max(band, NEAR.grabBuffer * slack);
  const off = d - r;
  if (Math.abs(off) <= band) return (0.5 * Math.abs(off)) / band;
  if (off > 0)
    return off <= buf ? 0.5 + (0.5 * (off - band)) / Math.max(1e-6, buf - band) : Infinity;
  return 1 + 0.5 * Math.min(1, (r - d) / Math.max(1e-6, r));
}

// does a hand at `pos` hold on to a sphere (inside, on, or within the buffer outside)
export const inSphereReach = (pos, c, r) =>
  Math.hypot(pos[0] - c[0], pos[1] - c[1], pos[2] - c[2]) <=
  r + Math.max(NEAR.shellBand, NEAR.grabBuffer);

export function nearTarget(hand, cands, prev = null) {
  if (!Array.isArray(hand)) return null;
  const list = Array.isArray(cands) ? cands : [];
  let best = null,
    bestRank = 9,
    bestZ = Infinity;
  for (const c of list) {
    const z = zoneOf(hand, c);
    if (z === Infinity) continue;
    const rk = RANK[c.kind] == null ? 8 : RANK[c.kind];
    if (rk < bestRank || (rk === bestRank && z < bestZ)) {
      best = c;
      bestRank = rk;
      bestZ = z;
    }
  }
  if (prev) {
    const p = list.find((c) => c.kind === prev.kind && c.id === prev.id);
    if (p && zoneOf(hand, p, NEAR.keep) !== Infinity) {
      const pr = RANK[p.kind] == null ? 8 : RANK[p.kind];
      if (!best || bestRank >= pr) return { kind: p.kind, id: p.id };
    }
  }
  return best ? { kind: best.kind, id: best.id } : null;
}

export function qmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];

export function qrot(q, v) {
  const x = q[0],
    y = q[1],
    z = q[2],
    w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}

export function grabOffset(hand, obj) {
  const q = Array.isArray(hand.rot) ? hand.rot : [0, 0, 0, 1];
  const local = qrot(qinv(q), sub(obj.pos, hand.pos));
  const rot = Array.isArray(obj.rot) ? qmul(qinv(q), obj.rot) : null;
  return { local, rot };
}

export function follow(hand, off) {
  const q = Array.isArray(hand.rot) ? hand.rot : [0, 0, 0, 1];
  const d = qrot(q, off.local);
  return {
    pos: [hand.pos[0] + d[0], hand.pos[1] + d[1], hand.pos[2] + d[2]],
    rot: off.rot ? qmul(q, off.rot) : null,
  };
}

export function handVelocity(samples, ms = NEAR.velMs) {
  const list = Array.isArray(samples) ? samples : [];
  if (list.length < 2) return [0, 0, 0];
  const last = list[list.length - 1];
  let first = list[0];
  for (let i = list.length - 1; i >= 0; i--) {
    if (last.t - list[i].t > ms) break;
    first = list[i];
  }
  const dt = (last.t - first.t) / 1000;
  if (dt <= 1e-4) return [0, 0, 0];
  return [
    (last.p[0] - first.p[0]) / dt,
    (last.p[1] - first.p[1]) / dt,
    (last.p[2] - first.p[2]) / dt,
  ];
}

// the release velocity as VR throwing does it: the least-squares line through the positions of the last `ms` before the
// release (each axis fitted against time), not the window's mean (it mixes in the wind-up) nor its peak (noisy, wrong direction).
// Samples {t (ms), p}; fewer than 3 in the window, or under 20 ms of them, give the end-to-end slope (or zero).
export function fitVelocity(samples, ms = NEAR.fitMs) {
  const list = Array.isArray(samples)
    ? samples.filter((s) => s && Number.isFinite(s.t) && Array.isArray(s.p))
    : [];
  if (list.length < 2) return [0, 0, 0];
  const tEnd = list[list.length - 1].t;
  const win = list.filter((s) => tEnd - s.t <= ms);
  if (win.length < 3 || tEnd - win[0].t < 20) return handVelocity(list, ms);
  const n = win.length,
    tm = win.reduce((a, s) => a + s.t, 0) / n;
  let stt = 0;
  for (const s of win) stt += (s.t - tm) ** 2;
  if (stt <= 1e-9) return [0, 0, 0];
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const pm = win.reduce((a, s) => a + s.p[k], 0) / n;
    let stp = 0;
    for (const s of win) stp += (s.t - tm) * (s.p[k] - pm);
    out[k] = (stp / stt) * 1000; // per ms -> per s
  }
  return NEAR.fitEnd ? endVelocity(win, out) : out;
}

// the velocity at the END of the window from a least-squares quadratic per axis (p = a + b u + c u^2, u = t - tEnd in s,
// so v(tEnd) = b). The straight fit reads an accelerating throw at the window's middle (a 0 -> 3.5 m/s ramp read as ~2.8, under the
// throw speed). Bounded by fitEndMax x the straight fit's speed; fewer than 5 samples or a degenerate fit: the straight fit.
function endVelocity(win, lin) {
  if (win.length < 5) return lin;
  const tEnd = win[win.length - 1].t,
    u = win.map((s) => (s.t - tEnd) / 1000);
  // normal equations for [a, b, c]
  const S = [0, 0, 0, 0, 0];
  for (const x of u) {
    let q = 1;
    for (let i = 0; i < 5; i++) {
      S[i] += q;
      q *= x;
    }
  }
  const M = [
    [S[0], S[1], S[2]],
    [S[1], S[2], S[3]],
    [S[2], S[3], S[4]],
  ];
  const det = (m) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D0 = det(M);
  if (!(Math.abs(D0) > 1e-18)) return lin;
  const v = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const y = [0, 0, 0];
    win.forEach((s, j) => {
      const x = u[j];
      y[0] += s.p[k];
      y[1] += s.p[k] * x;
      y[2] += s.p[k] * x * x;
    });
    const Mb = M.map((row, i) => [row[0], y[i], row[2]]); // Cramer's rule for b
    v[k] = det(Mb) / D0;
  }
  const sl = len(lin),
    se = len(v);
  if (!Number.isFinite(se)) return lin;
  return se > sl * NEAR.fitEndMax && se > 0 ? v.map((x) => (x * sl * NEAR.fitEndMax) / se) : v;
}
