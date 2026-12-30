// the busy-hand rule (pure) and the slider drag controller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handIdle, busyHoverOk } from '../../src/orberad_xr/static/input/rules.js';
import { createSlides } from '../../src/orberad_xr/static/ui/slide.js';

test('handIdle: an empty hand is idle, any hold makes only that hand busy', () => {
  assert.equal(handIdle('left', {}), true);
  assert.equal(handIdle('left'), true);
  for (const k of [
    'drag',
    'panelCarry',
    'panelGrabs',
    'carried',
    'bodyDrags',
    'nearGrabs',
    'gravHolds',
    'alyxHolds',
    'scrollGrabs',
    'spins',
    'facings',
    'held',
  ]) {
    const s = { [k]: { right: { id: 1 } } };
    assert.equal(handIdle('right', s), false, k);
    assert.equal(handIdle('left', s), true, k + ' (other hand)');
  }
  assert.equal(handIdle('left', { panelRs: { hands: ['left', 'right'] } }), false);
  assert.equal(handIdle('right', { pinchSt: { hands: ['left', 'right'] } }), false);
  assert.equal(handIdle('mouse', { panelRs: { hands: ['left', 'right'] } }), true);
  assert.equal(handIdle('left', { drag: { left: null, right: { kind: 'group' } } }), true);
  assert.equal(handIdle(undefined, { drag: { mouse: { kind: 'panel' } } }), false);
});

test('busyHoverOk: only what the hand holds (or a drop target during a trigger drag) may still light', () => {
  assert.equal(busyHoverOk(null, true), false);
  assert.equal(busyHoverOk({ kind: 'agent', id: 'a' }, false), false);
  assert.equal(busyHoverOk({ kind: 'panel', id: 'p', held: true }, false), true);
  assert.equal(busyHoverOk({ kind: 'group', grav: true }, false), true);
  assert.equal(busyHoverOk({ kind: 'group', near: true }, false), true);
  assert.equal(busyHoverOk({ kind: 'group', id: 'g' }, true), true);
});

function slideHost(calls) {
  const hover = { mouse: { kind: 'button', panel: 'p', button: 'bar' } };
  const ray = { origin: [0, 0, 0], dir: [0, 0, -1], x: 100 };
  const obj = {
    sliderAt: (b) => (b === 'bar' ? b : null),
    slide: (b, x, ph) => {
      calls.push([b, x, ph]);
    },
  };
  const rays = { mouse: ray };
  return {
    h: {
      objOf: (id) => (id === 'p' ? obj : null),
      hoverOf: (hand) => hover[hand] || null,
      rayOf: (hand) => rays[hand] || null,
      panelPoint: (id, r) => ({ x: r.x, y: 0 }),
    },
    rays,
    hover,
  };
}

test('slides: press on a bar starts, hover follows, release sends once, the paired select is swallowed', () => {
  const calls = [];
  const { h, rays } = slideHost(calls);
  const s = createSlides(h);
  assert.equal(s.onEvent({ t: 'tdown', hand: 'mouse' }, 1000), true);
  assert.deepEqual(s.holding(), ['mouse']);
  assert.equal(
    s.onEvent({ t: 'hover', hand: 'mouse', ray: { ...rays.mouse, x: 300 } }, 1010),
    true,
  );
  assert.equal(
    s.onEvent({ t: 'hover', hand: 'mouse', ray: { ...rays.mouse, x: 500 } }, 1020),
    true,
  );
  assert.equal(s.onEvent({ t: 'tup', hand: 'mouse' }, 1030), true);
  assert.deepEqual(s.holding(), []);
  assert.equal(s.onEvent({ t: 'select', hand: 'mouse' }, 1040), true); // the native select of the same press
  assert.equal(s.onEvent({ t: 'select', hand: 'mouse' }, 2000), false); // a later one is nobody's
  assert.deepEqual(
    calls.map((c) => c[2]),
    ['start', 'move', 'move', 'end'],
  );
  assert.equal(calls.filter((c) => c[2] === 'end').length, 1);
  assert.equal(calls[3][1], 500);
});

test('slides: a press elsewhere, or on a button of a panel without sliders, is not taken', () => {
  const calls = [];
  const { h, hover } = slideHost(calls);
  const s = createSlides(h);
  hover.mouse = { kind: 'button', panel: 'p', button: 'other' };
  assert.equal(s.onEvent({ t: 'tdown', hand: 'mouse' }), false);
  hover.mouse = { kind: 'button', panel: 'q', button: 'bar' };
  assert.equal(s.onEvent({ t: 'tdown', hand: 'mouse' }), false);
  hover.mouse = { kind: 'group', id: 'g' };
  assert.equal(s.onEvent({ t: 'tdown', hand: 'mouse' }), false);
  assert.equal(s.onEvent({ t: 'hover', hand: 'mouse' }), false);
  assert.deepEqual(calls, []);
});

test('slides: cancel aborts without a send', () => {
  const calls = [];
  const { h } = slideHost(calls);
  const s = createSlides(h);
  s.onEvent({ t: 'tdown', hand: 'mouse' });
  assert.equal(s.onEvent({ t: 'cancel', hand: 'mouse' }), true);
  assert.deepEqual(
    calls.map((c) => c[2]),
    ['start', 'abort'],
  );
});
