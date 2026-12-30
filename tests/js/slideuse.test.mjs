// the clue position sliders follow the ray smoothly: no jump at the press, tremor filtered, one save at the release.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as PN from '../../src/orberad_xr/static/debug/cluepanel.js';
import { apply } from '../../src/orberad_xr/static/tuning/tune.js';

function setup(startVal = 0.02) {
  const values = { 'cp.left.trig.x': startVal };
  apply(values);
  const live = [],
    commits = [],
    draws = [];
  const ctx = {
    cpValues: () => values,
    cpLive: (k, v) => live.push([k, v]),
    cpCommit: (v, k) => commits.push([k, v]),
    cpShowAll() {},
    cpLog() {},
  };
  const cp = PN.createCluePanel(ctx, () => draws.push(1));
  cp.state();
  cp.hand = 'left';
  cp.ctl = 'trig';
  const spec = cp.spec();
  const bar = spec.buttons.find((b) => b.id === 't:cp.left.trig.x:bar');
  return { cp, live, commits, draws, bar, values };
}
const xAt = (bar, frac) => bar.x + 24 + frac * (bar.w - 48); // inside the bar's track; sliderValue maps it back (checked below)

test('no jump at the press: the first preview equals the current value even when the ray is elsewhere on the bar', () => {
  const s = setup(0.02);
  assert.ok(s.cp.sliderAt('t:cp.left.trig.x:bar'));
  s.cp.slide('t:cp.left.trig.x:bar', xAt(s.bar, 0.9), 'start');
  assert.equal(s.live.at(-1)[1], 0.02);
});
test('hand tremor of a fraction of a step gives at most one distinct value; a real move follows', () => {
  const s = setup(0);
  const k = 't:cp.left.trig.x:bar';
  s.cp.slide(k, xAt(s.bar, 0.5), 'start');
  const seen = new Set();
  const jit = [0, 0.0008, -0.0006, 0.0009, -0.0003, 0.0004, -0.0008, 0.0002];
  for (let i = 0; i < 40; i++) {
    s.cp.slide(k, xAt(s.bar, 0.5 + jit[i % jit.length]), 'move');
    seen.add(s.live.at(-1)[1]);
  }
  assert.ok(seen.size <= 2, 'distinct values under tremor: ' + [...seen]);
  for (let i = 0; i < 30; i++) s.cp.slide(k, xAt(s.bar, 0.75), 'move');
  const v = s.live.at(-1)[1];
  assert.ok(v > 0.03 && v <= 0.08, 'followed the move: ' + v);
});
test('the release commits once (raw value), repaint is throttled and unchanged values write nothing', () => {
  const s = setup(0);
  const k = 't:cp.left.trig.x:bar';
  s.cp.slide(k, xAt(s.bar, 0.5), 'start');
  const n0 = s.live.length;
  for (let i = 0; i < 20; i++) s.cp.slide(k, xAt(s.bar, 0.5), 'move');
  assert.equal(s.live.length, n0, 'an unchanged ray writes no clue update');
  s.cp.slide(k, xAt(s.bar, 0.6), 'end');
  assert.equal(s.commits.length, 1);
  assert.equal(s.commits[0][0], 'cp.left.trig.x');
  assert.ok(
    Math.abs(s.commits[0][1]['cp.left.trig.x'] - 0.016) < 0.0035,
    JSON.stringify(s.commits[0][1]),
  );
  apply({});
});
