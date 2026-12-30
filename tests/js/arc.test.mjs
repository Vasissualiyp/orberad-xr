// The Alyx pull also accepts the arc from world up to straight back toward the body, in the vertical plane through the
// head and the target (grab/arc.js, a wrapper: grab/alyx.js itself keeps the plain rule). No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../../src/orberad_xr/static/grab/alyx.js';
import * as R from '../../src/orberad_xr/static/grab/arc.js';

const HEAD = [0, 1.6, 0];
const D2R = Math.PI / 180;
const unit = (v) => {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
};
function noise(seed) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return (x / 4294967296 - 0.5) * 0.002;
  };
}
// 90 Hz positions moving along `dir` with the speed profile `speed(tMs)` (1 mm noise), pointing level forward
function trace(dir, speed, ms, { seed = 7, from } = {}) {
  const n = noise(seed),
    out = [];
  let p = from.slice();
  for (let t = 0; t <= ms + 1e-9; t += 1000 / 90) {
    p = p.map((x, k) => x + (dir[k] * speed(t)) / 90);
    out.push({ t: Math.round(t * 1000) / 1000, p: p.map((x) => x + n()), d: [0, -0.3, -1] });
  }
  return out;
}
const bell = (peak, t0, w) => (t) => peak * Math.exp(-(((t - t0) / w) ** 2));
const startOf = (tr) => ({ p: tr[0].p, d: tr[0].d });
// a target 2.5 m away straight ahead (azimuth 0) at elevation `el`; b = the horizontal direction from the target to the head = +z
const targetAt = (el) => [0, HEAD[1] + 2.5 * Math.sin(el * D2R), -2.5 * Math.cos(el * D2R)];
const B = [0, 0, 1],
  UP = [0, 1, 0];
const arcDir = (phi) => [0, Math.cos(phi * D2R), Math.sin(phi * D2R)];
// 180 ms of a 2.6 m/s bell along `dir`, released at the end (the window the release reads)
const flick = (dir, hand, peak = 2.6, seed = 11) =>
  trace(dir, bell(peak, 120, 40), 180, { from: hand, seed });

test('flicks at 0, 30, 45, 60 and 90 degrees from vertical toward the body pull, for targets at elevation 0, 30, 45, 60, both hands', () => {
  let n = 0;
  for (const el of [0, 30, 45, 60]) {
    for (const phi of [0, 30, 45, 60, 90]) {
      for (const hand of [
        [0.2, 1.2, -0.4],
        [-0.2, 1.2, -0.4],
      ]) {
        const tr = flick(arcDir(phi), hand, 2.6, 3 + n);
        const r = R.release(tr, HEAD, startOf(tr), { dist: 2.5, target: targetAt(el) });
        assert.equal(r.kind, 'pull', `el ${el} phi ${phi} hand ${hand[0]}: ${JSON.stringify(r)}`);
        n++;
      }
    }
  }
  assert.equal(n, 40);
});

test('the "up" of the line of sight to a raised target (perpendicular to it, in the vertical plane) pulls', () => {
  for (const el of [30, 45, 60]) {
    const tr = flick(arcDir(el), [0.2, 1.2, -0.4]);
    const r = R.release(tr, HEAD, startOf(tr), { dist: 2.5, target: targetAt(el) });
    assert.equal(r.kind, 'pull', JSON.stringify(r));
    if (r.why === 'arc') assert.ok(Math.abs(r.phi - el) < 8, JSON.stringify(r));
  }
});

test('sideways, away from the body, downward and up-forward flicks never pull; a slow move toward the body is a nudge', () => {
  const hand = [0.2, 1.2, -0.4],
    target = targetAt(30);
  const cases = {
    'sideways +x': [1, 0, 0],
    'sideways -x': [-1, 0, 0],
    'away from the body': [0, 0, -1],
    downward: [0, -1, 0],
    'up-forward (phi -50)': [0, Math.cos(-50 * D2R), Math.sin(-50 * D2R)],
  };
  for (const [name, dir] of Object.entries(cases)) {
    const tr = flick(dir, hand, 2.6, 21);
    const r = R.release(tr, HEAD, startOf(tr), { dist: 2.5, target });
    assert.notEqual(r.kind, 'pull', `${name}: ${JSON.stringify(r)}`);
    assert.equal(r.kind, 'nudge', `${name}: ${JSON.stringify(r)}`);
  }
  const slow = flick(B, hand, 1.0, 22);
  const rs = R.release(slow, HEAD, startOf(slow), { dist: 2.5, target });
  assert.equal(rs.kind, 'nudge', JSON.stringify(rs));
});

test('a flick straight back toward the body is an arc pull (the plain release: a nudge); arcOn 0 is the plain release exactly', () => {
  const hand = [0.2, 1.2, -0.4];
  const tr = flick(B, hand);
  const without = A.release(tr, HEAD, startOf(tr), { dist: 2.5 });
  assert.equal(without.kind, 'nudge', JSON.stringify(without));
  const r = R.release(tr, HEAD, startOf(tr), { dist: 2.5, target: targetAt(0) });
  assert.equal(r.kind, 'pull');
  assert.equal(r.why, 'arc');
  assert.ok(r.phi > 80 && r.arcOff < 10, JSON.stringify(r));
  assert.match(R.alyxLine('right', r), /^right alyx pull \(arc\) .* phi \d+\.\d\d$/);
  assert.deepEqual(
    R.release(tr, HEAD, startOf(tr), { dist: 2.5, target: targetAt(0) }, { arcOn: 0 }),
    without,
  );
  // a cone pull is returned as the plain release made it (no arc fields)
  const up = flick(unit(A.flickAxis(hand, HEAD)), hand);
  const ru = R.release(up, HEAD, startOf(up), { dist: 2.5, target: targetAt(0) });
  assert.deepEqual(ru, A.release(up, HEAD, startOf(up), { dist: 2.5 }));
  assert.equal(ru.why, 'flick');
});

test('the tolerance and the back speed are the sliders: 40 degrees out of the plane pulls only with arcTolDeg 45', () => {
  const hand = [0.2, 1.2, -0.4];
  const tilt = 40 * D2R,
    dir = unit([
      Math.sin(tilt),
      Math.cos(tilt) * Math.cos(45 * D2R),
      Math.cos(tilt) * Math.sin(45 * D2R),
    ]);
  const tr = flick(dir, hand, 2.8, 31);
  assert.notEqual(
    R.release(tr, HEAD, startOf(tr), { dist: 2.5, target: targetAt(0) }).kind,
    'pull',
  );
  assert.equal(
    R.release(tr, HEAD, startOf(tr), { dist: 2.5, target: targetAt(0) }, { arcTolDeg: 45 }).kind,
    'pull',
  );
  const back = flick(B, hand, 2.6, 32);
  assert.notEqual(
    R.release(back, HEAD, startOf(back), { dist: 2.5, target: targetAt(0) }, { arcBackSpeed: 3.5 })
      .kind,
    'pull',
  );
  assert.deepEqual(Object.keys(R.ARC), ['arcOn', 'arcTolDeg', 'arcBackSpeed']);
  assert.deepEqual([R.ARC.arcOn, R.ARC.arcTolDeg, R.ARC.arcBackSpeed], [1, 35, 1.8]);
  assert.equal(R.arcPull([], HEAD, null), null);
  void UP;
});
