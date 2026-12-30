// slide detents: `sliderAt` may return {steps, valueAt}; the detent tick fires when the held step changes; old `true` bars are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlides } from '../../src/orberad_xr/static/ui/slide.js';

function host(info) {
  const log = [],
    ticks = [];
  const obj = {
    sliderAt: () => info,
    slide: (b, x, ph) => log.push([ph, Math.round(x * 100) / 100]),
  };
  const ray = { origin: [0, 0, 0], dir: [0, 0, -1] };
  let px = 0;
  const h = {
    objOf: () => obj,
    hoverOf: () => ({ kind: 'button', panel: 'p', button: 'bar' }),
    rayOf: () => ray,
    panelPoint: () => ({ x: px }),
    onDetent: (hand, i) => ticks.push([hand, i]),
  };
  return {
    s: createSlides(h),
    log,
    ticks,
    at: (x) => {
      px = x;
    },
  };
}

test('a bar that returns true behaves as before: start / move / end, no detent callback', () => {
  const t = host(true);
  t.at(10);
  assert.equal(t.s.onEvent({ t: 'tdown', hand: 'right' }), true);
  t.at(20);
  t.s.onEvent({ t: 'hover', hand: 'right', ray: {} });
  t.at(30);
  t.s.onEvent({ t: 'tup', hand: 'right', ray: {} });
  assert.deepEqual(
    t.log.map((l) => l[0]),
    ['start', 'move', 'end'],
  );
  assert.deepEqual(t.ticks, []);
});

test('a detent bar ticks each time the held step changes, not while between two steps, and not at the press', () => {
  const t = host({ steps: 10, valueAt: (x) => x / 100 });
  t.at(40);
  t.s.onEvent({ t: 'tdown', hand: 'right' });
  assert.deepEqual(t.ticks, [], 'the first held step is the start, no tick');
  for (const x of [41, 43]) {
    t.at(x);
    t.s.onEvent({ t: 'hover', hand: 'right', ray: {} });
  }
  assert.deepEqual(t.ticks, [], 'still the same step (0.4)');
  t.at(45);
  t.s.onEvent({ t: 'hover', hand: 'right', ray: {} }); // 0.45: between steps
  assert.deepEqual(t.ticks, []);
  t.at(51);
  t.s.onEvent({ t: 'hover', hand: 'right', ray: {} });
  assert.deepEqual(t.ticks, [['right', 5]]);
  t.at(60);
  t.s.onEvent({ t: 'hover', hand: 'right', ray: {} });
  t.at(70);
  t.s.onEvent({ t: 'hover', hand: 'right', ray: {} });
  assert.deepEqual(
    t.ticks.map((x) => x[1]),
    [5, 6, 7],
  );
  t.s.onEvent({ t: 'tup', hand: 'right', ray: {} });
  assert.equal(t.log.at(-1)[0], 'end');
});

test('a throwing detent callback never stops the drag', () => {
  const t = host({ steps: 4, valueAt: (x) => x / 100 });
  const o = { sliderAt: () => ({ steps: 4, valueAt: (x) => x / 100 }), slide: () => {} };
  let px = 0;
  const s = createSlides({
    objOf: () => o,
    hoverOf: () => ({ kind: 'button', panel: 'p', button: 'b' }),
    rayOf: () => ({}),
    panelPoint: () => ({ x: px }),
    onDetent: () => {
      throw new Error('boom');
    },
  });
  s.onEvent({ t: 'tdown', hand: 'left' });
  px = 75;
  assert.doesNotThrow(() => s.onEvent({ t: 'hover', hand: 'left', ray: {} }));
  assert.equal(s.active('left'), true);
  void t;
});
