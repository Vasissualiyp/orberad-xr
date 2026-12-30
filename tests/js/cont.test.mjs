// Continuity glide seeds and critically damped decay. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as XC from '../../src/orberad_xr/static/math/cont.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const len = (v) => Math.hypot(v[0], v[1], v[2]);

test('seed adds deltas (keeps v), ignores too small/large, non-finite and off settings', () => {
  const st = XC.create();
  assert.equal(st.m.size, 0);
  assert.equal(XC.get(st, 'a'), null);
  XC.seed(st, 'a', [0.05, 0, 0]);
  const d = XC.get(st, 'a');
  assert.ok(Array.isArray(d));
  near(d[0], 0.05);
  st.m.get('a').v[0] = 0.2;
  XC.seed(st, 'a', [0.02, 0.01, 0]);
  near(XC.get(st, 'a')[0], 0.07);
  near(XC.get(st, 'a')[1], 0.01);
  near(st.m.get('a').v[0], 0.2, 1e-12);
  assert.equal(XC.get(st, 'a').d, XC.get(st, 'a'));
  assert.equal(XC.get(st, 'a').v, st.m.get('a').v);

  XC.seed(st, 'small', [0.0005, 0, 0]);
  assert.equal(XC.get(st, 'small'), null);
  XC.seed(st, 'big', [2, 0, 0]);
  assert.equal(XC.get(st, 'big'), null);
  XC.seed(st, 'nan', [Number.NaN, 0, 0]);
  assert.equal(XC.get(st, 'nan'), null);
  XC.seed(st, 'off', [0.05, 0, 0], { ...XC.CONT, on: 0 });
  assert.equal(XC.get(st, 'off'), null);
  XC.seed(st, 'zeroMs', [0.05, 0, 0], { ...XC.CONT, ms: 0 });
  assert.equal(XC.get(st, 'zeroMs'), null);
  // edges of the range are accepted
  XC.seed(st, 'min', [XC.CONT.minM, 0, 0]);
  assert.ok(XC.get(st, 'min'));
  XC.seed(st, 'max', [XC.CONT.maxM, 0, 0]);
  assert.ok(XC.get(st, 'max'));
});

test('decays without overshoot and is 95 % gone at ms', () => {
  const st = XC.create();
  XC.seed(st, 'k', [0.1, 0, 0]);
  let minU = Infinity;
  const dt = 1 / 240;
  for (let i = 0; i < 1200 && XC.get(st, 'k'); i++) {
    XC.step(st, dt);
    const d = XC.get(st, 'k');
    if (d) minU = Math.min(minU, d[0]);
  }
  assert.ok(minU >= -1e-12, `no sign change ${minU}`);
  assert.equal(XC.get(st, 'k'), null);
  assert.equal(XC.step(st, dt), false);

  const st2 = XC.create();
  XC.seed(st2, 'k', [0.1, 0, 0]);
  const awake = XC.step(st2, XC.CONT.ms / 1000);
  assert.equal(awake, true);
  const d = XC.get(st2, 'k');
  assert.ok(d && Math.abs(d[0]) <= 0.05 * 0.1, `gone ${d && d[0]}`);
  assert.ok(d[0] > 0);
});

test('seeds add; seedsFrom keeps same-body items and skips snapped/changed/new/too-large jumps', () => {
  const st = XC.create();
  XC.seed(st, 'k', [0.01, 0, 0]);
  XC.seed(st, 'k', [0.02, 0, 0]);
  near(XC.get(st, 'k')[0], 0.03);

  const prev = new Map([
    ['ok', { b: 1, layer: 1, drawn: [1, 0, 0], local: [0, 0, 0] }],
    ['changed', { b: 1, layer: 1, drawn: [0.5, 0, 0], local: [0, 0, 0] }],
    ['snap', { b: 1, layer: 1, drawn: [0.5, 0, 0], local: [0, 0, 0] }],
    ['gone', { b: 1, layer: 1, drawn: [0.5, 0, 0], local: [0, 0, 0] }],
    ['big', { b: 1, layer: 1, drawn: [3, 0, 0], local: [0, 0, 0] }],
    ['tiny', { b: 1, layer: 1, drawn: [0.0005, 0, 0], local: [0, 0, 0] }],
  ]);
  const next = new Map([
    ['ok', { b: 1, layer: 2, drawn: [0, 0, 0], local: [0.8, 0, 0] }],
    ['changed', { b: 2, layer: 2, drawn: [0, 0, 0], local: [0, 0, 0] }],
    ['snap', { b: 1, layer: 1, drawn: [0, 0, 0], local: [0, 0, 0] }],
    ['new', { b: 1, layer: 1, drawn: [0, 0, 0], local: [0, 0, 0] }],
    ['big', { b: 1, layer: 1, drawn: [0, 0, 0], local: [0, 0, 0] }],
    ['tiny', { b: 1, layer: 1, drawn: [0, 0, 0], local: [0, 0, 0] }],
  ]);
  const seeds = XC.seedsFrom(prev, next, (b, layer, p) => p.slice(), new Set(['snap']));
  assert.deepEqual(seeds, [{ key: 'ok', delta: [0.2, 0, 0] }]);
  const returned = seeds.find((s) => s.key === 'ok');
  const n = next.get('ok');
  near(n.local[0] + returned.delta[0], prev.get('ok').drawn[0], 1e-9);
  near(n.local[1] + returned.delta[1], prev.get('ok').drawn[1], 1e-9);
  near(n.local[2] + returned.delta[2], prev.get('ok').drawn[2], 1e-9);

  // toLocal is called with the NEXT body/layer and the OLD drawn position
  let seen = null;
  const mapped = XC.seedsFrom(
    new Map([['m', { b: 3, layer: 1, drawn: [1, 2, 1.2], local: [0, 0, 0] }]]),
    new Map([['m', { b: 3, layer: 2, drawn: [0, 0, 0], local: [0.5, 0, 0] }]]),
    (b, layer, p) => {
      seen = [b, layer, p.slice()];
      return [p[0] * 0.5, p[1] * 0.5, p[2] * 0.5];
    },
  );
  assert.deepEqual(seen, [3, 2, [1, 2, 1.2]]);
  assert.deepEqual(mapped, [{ key: 'm', delta: [0, 1, 0.6] }]);

  assert.deepEqual(
    XC.seedsFrom(prev, next, (b, l, p) => p, new Set(), { ...XC.CONT, on: 0 }),
    [],
  );
  assert.deepEqual(
    XC.seedsFrom(prev, next, (b, l, p) => p, new Set(), { ...XC.CONT, ms: 0 }),
    [],
  );
});

test('step with dt 0 changes nothing and returns awake; off clears', () => {
  const st = XC.create();
  XC.seed(st, 'k', [0.05, 0, 0]);
  assert.equal(XC.step(st, 0), true);
  near(XC.get(st, 'k')[0], 0.05);
  assert.equal(XC.step(st, 1 / 60, { ...XC.CONT, on: 0 }), false);
  assert.equal(XC.get(st, 'k'), null);
  assert.equal(XC.step(null, 1 / 60), false);
});
