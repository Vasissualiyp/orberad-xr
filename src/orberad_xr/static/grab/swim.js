// Swimming inside an expanded sphere (grip-the-world strokes, glide, soft / hard wall, zoom vs stroke grammar).
// Pure (no DOM, no three); tests/js/swim.test.mjs.
export const SWIM = {
  on: 1,
  simulMs: 150,
  zoomStillV: 0.35,
  gain: 1.0,
  yGain: 1.0,
  launch: 1.0,
  velMs: 100,
  drag: 2.2,
  vMax: 2.0,
  vMin: 0.03,
  maxStep: 0.12,
  insideMax: 0.9,
  softFrom: 0.75,
  vignette: 0,
  vigFrom: 0.6,
};

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

const vec3 = (v) =>
  Array.isArray(v) && v.length >= 3 && fin(v[0]) && fin(v[1]) && fin(v[2])
    ? [v[0], v[1], v[2]]
    : null;

const len3 = (v) => Math.hypot(v[0], v[1], v[2]);

const clamp01 = (x) => Math.max(0, Math.min(1, x));

// The swim state (held hands with their last pose, glide velocity, centre samples).
export function create() {
  return { hands: {}, v: [0, 0, 0], samples: [], gliding: false };
}

// Second grip grammar: simultaneous still hands zoom, anything else is a stroke.
export function secondGrip({ firstAt = 0, now = 0, speeds = [0, 0] } = {}, P = SWIM) {
  if (!P.on) return 'zoom';
  const dt = Number(now) - Number(firstAt);
  const sp = Array.isArray(speeds) ? speeds : [0, 0];
  const still = sp.every((v) => Math.abs(Number(v) || 0) < P.zoomStillV);
  return Number.isFinite(dt) && dt >= 0 && dt <= P.simulMs && still ? 'zoom' : 'stroke';
}

// A hand joins the stroke; its velocity is zeroed (a new grip catches a glide).
export function press(st, hand, pos) {
  if (!st || hand == null) return st;
  if (!st.hands || typeof st.hands !== 'object') st.hands = {};
  st.hands[hand] = { last: vec3(pos) };
  st.v = [0, 0, 0];
  st.gliding = false;
  st.samples = [];
  return st;
}

// A hand lets go; the last one leaves with a least-squares glide velocity (fit * launch, capped, y * yGain).
export function release(st, hand, now, P = SWIM) {
  if (!st) return { glide: false, v: [0, 0, 0] };
  if (st.hands) delete st.hands[hand];
  if (held(st) > 0) return { glide: false, v: Array.isArray(st.v) ? st.v.slice() : [0, 0, 0] };
  if (!P.on) {
    st.v = [0, 0, 0];
    st.gliding = false;
    return { glide: false, v: [0, 0, 0] };
  }
  const f = fitVelocity(st.samples, now, P);
  let v = [f[0] * P.launch, f[1] * P.launch * P.yGain, f[2] * P.launch];
  let sp = len3(v);
  if (!Number.isFinite(sp)) {
    v = [0, 0, 0];
    sp = 0;
  } else if (sp > P.vMax && sp > 0) {
    const k = P.vMax / sp;
    v = [v[0] * k, v[1] * k, v[2] * k];
    sp = P.vMax;
  }
  st.gliding = sp > P.vMin;
  if (!st.gliding) v = [0, 0, 0];
  st.v = v.slice();
  return { glide: st.gliding, v: v.slice() };
}

// How many hands are on the stroke.
export function held(st) {
  return st && st.hands && typeof st.hands === 'object' ? Object.keys(st.hands).length : 0;
}

// One frame: held hands move the centre by their mean displacement, or the glide coasts and decays.
export function step(st, { hands = {}, centre, head, R, dt, now } = {}, P = SWIM) {
  if (!st) st = create();
  if (!st.hands || typeof st.hands !== 'object') st.hands = {};
  const c0 = vec3(centre) || [0, 0, 0];
  const h0 = vec3(head);
  const Rr = fin(R) && R > 0 ? R : Infinity;
  const dtr = fin(dt) && dt > 0 ? dt : 0;
  const nowv = fin(now) ? now : 0;
  let c = c0.slice();
  let v = vec3(st.v) || [0, 0, 0];
  let rest = false;
  let wall = false;
  const keys = Object.keys(st.hands);
  if (keys.length) {
    let sum = [0, 0, 0],
      n = 0;
    for (const h of keys) {
      const hst = st.hands[h] || (st.hands[h] = { last: null });
      const pos = vec3(hands ? hands[h] : null);
      if (!pos) continue;
      if (!hst.last) {
        hst.last = pos.slice();
        continue;
      }
      const d = [pos[0] - hst.last[0], pos[1] - hst.last[1], pos[2] - hst.last[2]];
      const dl = len3(d);
      hst.last = pos.slice(); // a rejected jump measures from the new pose next frame
      if (!Number.isFinite(dl) || dl > P.maxStep) continue;
      sum[0] += d[0] * P.gain;
      sum[1] += d[1] * P.gain;
      sum[2] += d[2] * P.gain;
      n++;
    }
    if (n > 0) {
      const del = [sum[0] / n, (sum[1] / n) * P.yGain, sum[2] / n];
      c = [c[0] + del[0], c[1] + del[1], c[2] + del[2]];
    }
  } else if (st.gliding) {
    const v0 = v.slice();
    c = [c[0] + v0[0] * dtr, c[1] + v0[1] * dtr, c[2] + v0[2] * dtr];
    const decay = Math.exp(-P.drag * dtr);
    v = [v0[0] * decay, v0[1] * decay, v0[2] * decay];
    if (h0 && Number.isFinite(Rr)) {
      const d = [h0[0] - c[0], h0[1] - c[1], h0[2] - c[2]];
      const dl = len3(d);
      if (dl > 1e-12) {
        const frac = dl / Rr;
        if (frac > P.softFrom) {
          const f = clamp01((frac - P.softFrom) / Math.max(1e-9, P.insideMax - P.softFrom));
          const dh = [d[0] / dl, d[1] / dl, d[2] / dl];
          const out = Math.max(0, -(v[0] * dh[0] + v[1] * dh[1] + v[2] * dh[2]));
          if (out > 0 && f > 0)
            v = [v[0] + f * out * dh[0], v[1] + f * out * dh[1], v[2] + f * out * dh[2]];
        }
      }
    }
    if (len3(v) < P.vMin) {
      v = [0, 0, 0];
      st.gliding = false;
      rest = true;
    }
  }
  if (h0 && Number.isFinite(Rr)) {
    const d = [h0[0] - c[0], h0[1] - c[1], h0[2] - c[2]];
    const dl = len3(d);
    const maxD = P.insideMax * Rr;
    if (dl > maxD && dl > 1e-12) {
      const dh = [d[0] / dl, d[1] / dl, d[2] / dl];
      c = [h0[0] - dh[0] * maxD, h0[1] - dh[1] * maxD, h0[2] - dh[2] * maxD];
      wall = true;
      const inward = v[0] * dh[0] + v[1] * dh[1] + v[2] * dh[2];
      if (inward < 0) v = [v[0] - inward * dh[0], v[1] - inward * dh[1], v[2] - inward * dh[2]];
    }
  }
  if (keys.length) {
    if (!Array.isArray(st.samples)) st.samples = [];
    st.samples.push({ t: nowv, c: c.slice() });
    const cutoff = nowv - (P.velMs + 50);
    while (st.samples.length && st.samples[0].t < cutoff) st.samples.shift();
  }
  st.v = v;
  let speed;
  if (dtr > 0) speed = len3([c[0] - c0[0], c[1] - c0[1], c[2] - c0[2]]) / dtr;
  else speed = len3(v);
  if (!Number.isFinite(speed)) speed = 0;
  return { centre: c, v: v.slice(), speed, rest, wall };
}

// Least-squares centre velocity over the last velMs of samples ([0, 0, 0] with fewer than 2).
export function fitVelocity(samples, now, P = SWIM) {
  if (!Array.isArray(samples) || samples.length < 2) return [0, 0, 0];
  let nowv = fin(now) ? now : null;
  if (nowv == null) {
    for (let i = samples.length - 1; i >= 0; i--)
      if (samples[i] && fin(samples[i].t)) {
        nowv = samples[i].t;
        break;
      }
  }
  if (nowv == null) return [0, 0, 0];
  const win = samples.filter(
    (s) => s && fin(s.t) && vec3(s.c) && s.t <= nowv && s.t >= nowv - P.velMs,
  );
  if (win.length < 2) return [0, 0, 0];
  const n = win.length;
  const tm = win.reduce((a, s) => a + s.t, 0) / n;
  let stt = 0;
  for (const s of win) stt += (s.t - tm) ** 2;
  if (!(stt > 1e-9)) return [0, 0, 0];
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const cm = win.reduce((a, s) => a + s.c[k], 0) / n;
    let stc = 0;
    for (const s of win) stc += (s.t - tm) * (s.c[k] - cm);
    out[k] = (stc / stt) * 1000; // per ms -> per s
  }
  return out.every(Number.isFinite) ? out : [0, 0, 0];
}

// The optional comfort vignette strength for a given speed.
export function vignetteOf(speed, P = SWIM) {
  const s = Number(speed);
  if (!Number.isFinite(s) || !(P.vignette > 0)) return 0;
  const den = P.vMax - P.vigFrom;
  const k = den > 1e-9 ? (s - P.vigFrom) / den : s > P.vigFrom ? 1 : 0;
  return P.vignette * clamp01(k);
}
