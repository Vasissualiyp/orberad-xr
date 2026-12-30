// The per-frame cost of the work at 200 agents stays far below a 90 Hz frame (11 ms).
// Generous bounds (a loaded CI machine): the spring field (maxN 120 items, 6 substeps), two tip picks over 200 candidates, the swim
// step, and the one drop-time relaxation of 200 items (capped at RELAX.itersBig).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as SP from '../../src/orberad_xr/static/grab/spring.js';
import * as TIP from '../../src/orberad_xr/static/grab/tip.js';
import * as SW from '../../src/orberad_xr/static/grab/swim.js';
import * as RL from '../../src/orberad_xr/static/grab/relax.js';

const N = 200;
const pts = Array.from({ length: N }, (_, i) => {
  const z = 1 - (2 * (i + 0.5)) / N,
    r = Math.sqrt(1 - z * z),
    ph = i * 2.399963229728653;
  return [0.6 * r * Math.cos(ph), 0.6 * r * Math.sin(ph), 0.6 * z];
});
const perFrame = (fn, frames) => {
  fn();
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) fn(i);
  return (performance.now() - t0) / frames;
};

test('spring field: 120 nearest of 200 agents, a moving body, < 2 ms per frame', () => {
  const items = pts.slice(0, SP.SPRING.maxN).map((p, i) => ({
    key: 'agent:' + i,
    pos: p,
    r: 0.05,
    layer: 1 + (i % 2),
    ...(i % 7 === 0 && i ? { follow: 'agent:0' } : {}),
  }));
  const st = SP.create();
  const ms = perFrame((i) => {
    const x = -0.6 + ((i || 0) % 120) * 0.01;
    const at = { 1: [x, 0, 0], 2: [x, 0, 0] },
      v = { 1: [0.6, 0, 0], 2: [0.6, 0, 0] };
    SP.step(st, { items, drag: { at, v, r: 0.05, reachL: SP.SPRING.reach }, dt: 1 / 60 });
  }, 300);
  assert.ok(ms < 2, `spring ${ms.toFixed(3)} ms/frame`);
});

test('tip pick: two hands over 200 agents + 20 crystals, < 0.5 ms per frame', () => {
  const cands = pts
    .map((p, i) => ({ kind: 'agent', id: 'a' + i, pos: p, r: 0.05 }))
    .concat(
      pts
        .slice(0, 20)
        .map((p, i) => ({ kind: 'project', id: 'p' + i, pos: p.map((x) => x * 0.5), r: 0.04 })),
    );
  let prev = null;
  const ms = perFrame((i) => {
    const t = [0.6 * Math.sin((i || 0) / 30), 0, 0.3];
    prev = TIP.tipPick(t, cands, prev);
    TIP.tipPick([-t[0], 0.1, 0.3], cands, null);
  }, 500);
  assert.ok(ms < 0.5, `tip ${ms.toFixed(3)} ms/frame`);
});

test('swim step with two hands, < 0.05 ms per frame', () => {
  const st = SW.create();
  SW.press(st, 'left', [0, 1.4, -0.3]);
  SW.press(st, 'right', [0.2, 1.4, -0.3]);
  let c = [0, 1.6, 0];
  const ms = perFrame((i) => {
    const k = (i || 0) * 0.001;
    c = SW.step(st, {
      hands: { left: [k, 1.4, -0.3], right: [0.2 + k, 1.4, -0.3] },
      centre: c,
      head: [0, 1.6, 0],
      R: 4,
      dt: 1 / 72,
      now: (i || 0) * 14,
    }).centre;
  }, 2000);
  assert.ok(ms < 0.05, `swim ${ms.toFixed(4)} ms/frame`);
});

test('drop relaxation of 200 items (one hitch, iteration cap) < 150 ms', () => {
  const items = pts.map((p, i) => ({
    key: 'agent:' + String(i).padStart(3, '0'),
    kind: 'agent',
    id: String(i),
    r: 0.05,
    off: p.map((x) => x * 0.5),
  }));
  const t0 = performance.now();
  RL.relax(items, { pinned: new Set(['agent:000']), R: 0.6 });
  const ms = performance.now() - t0;
  assert.ok(ms < 150, `relax ${ms.toFixed(1)} ms`);
});
