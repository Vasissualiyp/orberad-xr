// smart learning for the two-point alignment. After the two-point approximation the other stored points appear as ghosts
// (predicted places). Each time the user puts a ghost on its true place, the delta (confirmed - predicted) is kept PER STORED POINT, in the ROOM frame
// (confirmed place mapped back through the two-point frame, minus the stored room position), with the pair the frame came from. The next run shows that
// point's ghost at predicted + the learned delta. It only moves where a ghost STARTS: confirmed points still enter the final fit exactly as before.
//
// Estimator (decided): per point the last LEARN.keep = 5 deltas; the estimate is the per-axis median (robust against one bad touch).
//  * a new sample within LEARN.outlierM = 0.40 m of the current median joins the list (oldest dropped beyond 5);
//  * one farther away is HELD, not used: if the next sample is within 0.40 m of the held one the two agree, the old samples are a stale regime (the
//    room moved, the stored point was re-captured) and the list restarts from those two; otherwise the newest held one replaces the held one;
//  * "learned from n runs, spread X cm": n = samples in use, spread = the largest distance of a sample from the median.
// NOT built (data first): a pair-dependent correction (a scale / yaw bias of the two-point frame). The wizard always uses the first two stored points,
// so every sample carries pair [0, 1] and there is nothing to separate yet; `pair` is stored so that when other pairs exist the data can be looked at.
// Storage: room.learn = {presetId: {pointIndex: {s: [sample], h?: sample}}}, validated by roomfields.py _norm_room_learn; absent = byte-identical.
export const LEARN = { keep: 5, outlierM: 0.4, firstPoint: 2, maxM: 2 };

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

const r4 = (v) => {
  const n = Math.round(v * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const median = (xs) => {
  const s = xs.slice().sort((a, b) => a - b);
  const n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0;
};

const okSample = (e) =>
  !!e &&
  Array.isArray(e.d) &&
  e.d.length === 3 &&
  e.d.every((v) => fin(v) && Math.abs(v) <= LEARN.maxM);

export function medianOf(samples) {
  const l = (Array.isArray(samples) ? samples : []).filter(okSample);
  if (!l.length) return null;
  return [0, 1, 2].map((k) => r4(median(l.map((e) => e.d[k]))));
}

/** the entry's estimate: {delta, n, spreadCm, held} or null when nothing is learned */
export function estimate(entry) {
  const s = entry && Array.isArray(entry.s) ? entry.s.filter(okSample) : [];
  const delta = medianOf(s);
  if (!delta) return null;
  return {
    delta,
    n: s.length,
    spreadCm: Math.round(Math.max(...s.map((e) => d3(e.d, delta))) * 1000) / 10,
    held: !!(entry && okSample(entry.h)),
  };
}

/** a new entry from the old one and a sample; never mutates */
export function addSample(entry, sample) {
  const e = entry && typeof entry === 'object' ? entry : {};
  const s = (Array.isArray(e.s) ? e.s : []).filter(okSample);
  if (!okSample(sample)) return { s, ...(okSample(e.h) ? { h: e.h } : {}) };
  const smp = {
    d: sample.d.map(r4),
    pair: Array.isArray(sample.pair) ? sample.pair.slice(0, 2) : [0, 1],
    at: String(sample.at || ''),
  };
  const med = medianOf(s);
  if (!med || d3(smp.d, med) <= LEARN.outlierM) return { s: s.concat([smp]).slice(-LEARN.keep) }; // joins; a held outlier is dropped
  if (okSample(e.h) && d3(smp.d, e.h.d) <= LEARN.outlierM) return { s: [e.h, smp] }; // two agree: a new regime
  return { s, h: smp }; // held, not used
}

const presetKey = (id) => (typeof id === 'string' && id ? id : 'default');

export function entryOf(learn, preset, i) {
  const p = learn && typeof learn === 'object' ? learn[presetKey(preset)] : null;
  return p && typeof p === 'object' ? p[String(i)] || null : null;
}

/** room.learn after adding samples [{i, d, pair, at}] for `preset`; the input is not changed. Returns null when nothing is left. */
export function merge(learn, preset, samples) {
  const out = JSON.parse(JSON.stringify(learn && typeof learn === 'object' ? learn : {}));
  const k = presetKey(preset);
  const p = out[k] && typeof out[k] === 'object' ? out[k] : {};
  for (const smp of Array.isArray(samples) ? samples : []) {
    if (!Number.isInteger(smp.i) || smp.i < LEARN.firstPoint) continue;
    const e = addSample(p[String(smp.i)], smp);
    if (e.s.length || e.h) p[String(smp.i)] = e;
  }
  if (Object.keys(p).length) out[k] = p;
  else delete out[k];
  return Object.keys(out).length ? out : null;
}

/** forget one preset's offsets (null = the default preset), or everything learned when `preset` is undefined */
export function forget(learn, preset) {
  if (preset === undefined) return null;
  const out = JSON.parse(JSON.stringify(learn && typeof learn === 'object' ? learn : {}));
  delete out[presetKey(preset)];
  return Object.keys(out).length ? out : null;
}

/** the stored points with the learned delta added (the ghosts' start; never the solve): [{...p, pos}] same length */
export function adjustedPoints(points, learn, preset) {
  const list = Array.isArray(points) ? points : [];
  return list.map((p, i) => {
    const est = i >= LEARN.firstPoint ? estimate(entryOf(learn, preset, i)) : null;
    const pos = Array.isArray(p) ? p : p && Array.isArray(p.pos) ? p.pos : null;
    if (!est || !pos) return p;
    const np = [r4(pos[0] + est.delta[0]), r4(pos[1] + est.delta[1]), r4(pos[2] + est.delta[2])];
    return Array.isArray(p) ? np : { ...p, pos: np };
  });
}

/** one line for the user: "Learned offsets: Point 3 from 5 runs (spread 4.5 cm) · Point 4 from 1 run (spread 0 cm)" */
export function summary(learn, preset, labels = []) {
  const p = learn && typeof learn === 'object' ? learn[presetKey(preset)] : null;
  if (!p) return '';
  const bits = [];
  for (const k of Object.keys(p)
    .map(Number)
    .filter(Number.isInteger)
    .sort((a, b) => a - b)) {
    const est = estimate(p[String(k)]);
    if (!est) continue;
    const name = labels[k] ? String(labels[k]) : 'Point ' + (k + 1);
    bits.push(
      `${name} from ${est.n} run${est.n === 1 ? '' : 's'} (spread ${est.spreadCm} cm)${est.held ? ' + 1 held' : ''}`,
    );
  }
  return bits.length ? 'Learned offsets: ' + bits.join(' · ') : '';
}

export const hasLearned = (learn, preset) =>
  !!(
    learn &&
    typeof learn === 'object' &&
    learn[presetKey(preset)] &&
    Object.keys(learn[presetKey(preset)]).length
  );

/** the sample for point i: the confirmed session place back through the two-point frame T2 (a 4x4 / {R,t} as invert / apply take), minus the stored room place */
export function sampleOf(i, confPosSess, roomPos, T2, apply, invert, pair = [0, 1], at = '') {
  if (!T2 || !Array.isArray(confPosSess) || !Array.isArray(roomPos)) return null;
  let back;
  try {
    back = apply(invert(T2), confPosSess);
  } catch {
    return null;
  }
  const d = [0, 1, 2].map((k) => r4(back[k] - roomPos[k]));
  return d.every((v) => fin(v) && Math.abs(v) <= LEARN.maxM) ? { i, d, pair, at } : null;
}
