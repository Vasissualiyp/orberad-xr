// clue positions (pure parts).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../src/orberad_xr/static/input/cluepos.js';
import * as C from '../../src/orberad_xr/static/ctl/clues.js';
import { TUNE, PAGES, clean, apply } from '../../src/orberad_xr/static/tuning/tune.js';
import { LOGICAL } from '../../src/orberad_xr/static/input/logical.js';

const close = (a, b, e = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < e);
const dflt = (hand, l, prof = 'oculus-touch') => C.anchorFor(l, hand, prof, {});

test('defaults give byte-identical anchors for every logical button, both profiles', () => {
  for (const prof of ['oculus-touch', 'generic'])
    for (const hand of ['left', 'right'])
      for (const l of LOGICAL) {
        const base = C.ANCHORS[prof][hand][l] || C.ANCHORS.generic[hand][l];
        if (!base) continue;
        assert.deepEqual(C.anchorFor(l, hand, prof), base.slice(0, 3));
        assert.deepEqual(
          C.anchorFor(l, hand, prof, {
            [P.keyOf(hand, 'face', 's')]: 1,
            [P.keyOf(hand, 'stick', 'x')]: 0,
          }),
          base.slice(0, 3),
        );
      }
});
test('a point offset moves only that control of that hand', () => {
  const t = { 'cp.right.stick.x': 0.02, 'cp.right.stick.z': -0.01 };
  const b = dflt('right', 'R.STICK'),
    p = C.anchorFor('R.STICK', 'right', 'oculus-touch', t);
  assert.ok(close(p, [b[0] + 0.02, b[1], b[2] - 0.01]));
  assert.deepEqual(C.anchorFor('L.STICK', 'left', 'oculus-touch', t), dflt('left', 'L.STICK'));
  assert.deepEqual(C.anchorFor('R.A', 'right', 'oculus-touch', t), dflt('right', 'R.A'));
});
test('cluster: centre moves all, spread scales about c0, rotation keeps distances', () => {
  const ms = P.CLUSTER_MEMBERS.right.face,
    base = ms.map((l) => dflt('right', l));
  const c0 = [0, 1, 2].map((i) => base.reduce((s, p) => s + p[i], 0) / base.length);
  const moved = ms.map((l) =>
    C.anchorFor(l, 'right', 'oculus-touch', {
      'cp.right.face.cx': 0.03,
      'cp.right.face.cy': -0.02,
    }),
  );
  moved.forEach((p, i) => assert.ok(close(p, [base[i][0] + 0.03, base[i][1] - 0.02, base[i][2]])));
  const wide = ms.map((l) => C.anchorFor(l, 'right', 'oculus-touch', { 'cp.right.face.s': 2 }));
  wide.forEach((p, i) =>
    assert.ok(
      close(
        p,
        [0, 1, 2].map((k) => c0[k] + 2 * (base[i][k] - c0[k])),
      ),
    ),
  );
  const turned = ms.map((l) =>
    C.anchorFor(l, 'right', 'oculus-touch', { 'cp.right.face.rz': 90, 'cp.right.face.rx': 33 }),
  );
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let i = 0; i < 4; i++)
    for (let j = i + 1; j < 4; j++)
      assert.ok(Math.abs(d(base[i], base[j]) - d(turned[i], turned[j])) < 1e-9);
  const mean = turned
    .reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0])
    .map((v) => v / 4);
  assert.ok(close(mean, c0));
});
test('rotEuler: z quarter turn maps x to y', () => {
  assert.ok(close(P.rotEuler([0, 0, 90], [1, 0, 0]), [0, 1, 0]));
  assert.ok(close(P.rotEuler([90, 0, 0], [0, 1, 0]), [0, 0, 1]));
  assert.ok(close(P.rotEuler([0, 0, 0], [0.3, 0.2, 0.1]), [0.3, 0.2, 0.1]));
});
test('controls: which belongs where, new controls have anchors', () => {
  assert.equal(P.controlOf('left', 'L.UP'), 'dpad');
  assert.equal(P.controlOf('left', 'R.X'), 'face');
  assert.equal(P.controlOf('right', 'R.GRIP'), 'grip');
  assert.equal(P.controlOf('right', 'L.UP'), null);
  for (const hand of ['left', 'right'])
    for (const l of P.SHOW_ALL[hand])
      assert.equal(C.anchorFor(l, hand, 'oculus-touch').length, 3, l);
});
test('allClues keeps bound text and adds (unbound) for the rest, once', () => {
  const bound = [{ logical: 'R.B', hand: 'right', text: 'Back' }];
  const all = P.allClues(bound);
  assert.equal(all.find((c) => c.logical === 'R.B').text, 'Back');
  assert.equal(all.filter((c) => c.logical === 'R.B').length, 1);
  assert.equal(all.find((c) => c.logical === 'L.TRIG').text, '(unbound)');
  assert.equal(all.length, 18);
});
test('Tuning rows: every key has a range, defaults are neutral, the page is hidden, clean clamps and drops', () => {
  assert.equal(P.CP_KEYS.length, 3 * 4 * 2 + 7 * 3);
  for (const k of P.CP_KEYS) assert.ok(TUNE[k], k);
  assert.ok(!PAGES.includes(P.CP_PAGE));
  const out = clean({
    'cp.left.trig.x': 5,
    'cp.right.face.s': 0,
    'cp.left.nope.x': 1,
    'cp.right.dpad.s': 1,
  });
  assert.equal(out['cp.left.trig.x'], 0.08);
  assert.equal(out['cp.right.face.s'], 0.3);
  assert.ok(!('cp.left.nope.x' in out));
  assert.ok(!('cp.right.dpad.s' in out));
});
test('Tuning apply moves the table the clues read; defaults restore', () => {
  apply({ 'cp.left.grip.y': 0.05 });
  const b = P.EXTRA_ANCHORS.left['L.GRIP'];
  assert.ok(Math.abs(C.anchorFor('L.GRIP', 'left', 'oculus-touch')[1] - (b[1] + 0.05)) < 1e-9);
  apply({});
  assert.deepEqual(C.anchorFor('L.GRIP', 'left', 'oculus-touch'), b);
  assert.equal(P.copyJson(P.CP), '{}');
});
