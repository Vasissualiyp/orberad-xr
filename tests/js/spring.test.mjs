// Live spring field, settle and body inverse (grab/spring.js). Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as SP from '../../src/orberad_xr/static/grab/spring.js';
import { qrot } from '../../src/orberad_xr/static/math/near.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const yawQ = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const v2 = (x, y, z) => ({ 1: [x, y, z], 2: [x, y, z] });

test('toModelLocal inverts the drawn body transform (pos + q*(p-home)*s*(1+br))', () => {
  const body = {
    pos: [1, -0.5, 2],
    home: [0.2, 0.3, -0.4],
    s: 1.7,
    q: [yawQ(0.6), yawQ(-1.1), [0.3, 0.1, 0.2, 0.927]],
    br: [0, 0.03, -0.02],
  };
  const local = [0.4, 0.8, -0.2];
  for (const layer of [0, 1, 2]) {
    const rel = [local[0] - body.home[0], local[1] - body.home[1], local[2] - body.home[2]];
    const r = qrot(body.q[layer], rel);
    const scale = body.s * (1 + body.br[layer]);
    const world = [
      body.pos[0] + r[0] * scale,
      body.pos[1] + r[1] * scale,
      body.pos[2] + r[2] * scale,
    ];
    const back = SP.toModelLocal(world, body, layer);
    near(back[0], local[0], 2e-4);
    near(back[1], local[1], 2e-4);
    near(back[2], local[2], 2e-4);
  }
  assert.deepEqual(SP.toModelLocal([1, 2, 3], null, 0), [1, 2, 3]);
});

test('a neighbour on the drag path settles at push/(1+push) of the overlap', () => {
  const P = SP.SPRING;
  const items = [{ key: 'agent:a', pos: [0, 0, 0], r: 0.05, layer: 0 }];
  const overlap = 0.04;
  const reach = 0.05 + 0.05 + P.reach;
  const drag = { at: v2(-(reach - overlap), 0, 0), r: 0.05, v: v2(0, 0, 0), reachL: P.reach };
  const st = SP.create();
  let out = null;
  for (let i = 0; i < 360; i++) out = SP.step(st, { items, drag, dt: 1 / 60 }, P);
  const u = out.disp.get('agent:a');
  near(u[0], (P.push / (1 + P.push)) * overlap, 0.002);
  near(u[1], 0, 1e-5);
  near(u[2], 0, 1e-5);
  assert.equal(out.awake, true);
});

test('once the body has passed, the neighbour overshoots past rest and decays (zeta 0.3)', () => {
  const P = SP.SPRING;
  const items = [{ key: 'agent:a', pos: [0, 0, 0], r: 0.05, layer: 0 }];
  const reach = 0.05 + 0.05 + P.reach;
  const nearDrag = { at: v2(-(reach - 0.04), 0, 0), r: 0.05, v: v2(0, 0, 0), reachL: P.reach };
  const st = SP.create();
  for (let i = 0; i < 180; i++) SP.step(st, { items, drag: nearDrag, dt: 1 / 60 }, P);
  const farDrag = { at: v2(5, 0, 0), r: 0.05, v: v2(0, 0, 0), reachL: P.reach };
  let minU = Infinity,
    maxLate = 0;
  for (let i = 0; i < 360; i++) {
    const out = SP.step(st, { items, drag: farDrag, dt: 1 / 60 }, P);
    const u = out.disp.get('agent:a');
    minU = Math.min(minU, u[0]);
    if (i > 240) maxLate = Math.max(maxLate, len(u));
  }
  assert.ok(minU < -1e-3, `overshoot ${minU}`);
  assert.ok(maxLate < 0.01, `decays ${maxLate}`);
});

test('settle mode (zeta 1) never changes sign and is < 1e-3 after 5.8/omega * 1.2 s', () => {
  const items = [{ key: 'agent:a', pos: [0, 0, 0], r: 0.05, layer: 0 }];
  const settleW = 5.8 / (300 / 1000);
  const st = SP.create();
  st.m.set('agent:a', { u: [0.05, 0, 0], v: [0, 0, 0] });
  const dt = 1 / 240;
  let t = 0,
    atCheck = null,
    minU = Infinity;
  const T = (5.8 / settleW) * 1.2;
  for (let i = 0; i < 2400 && t < T + 0.01; i++) {
    const out = SP.step(st, { items, drag: null, dt, settleW });
    t += dt;
    const u = out.disp.get('agent:a');
    minU = Math.min(minU, u[0]);
    if (!atCheck && t >= T) atCheck = u;
  }
  assert.ok(minU >= -1e-9, `no overshoot ${minU}`);
  assert.ok(atCheck && len(atCheck) < 1e-3, `settled ${atCheck}`);
  for (let i = 0; i < 600; i++) SP.step(st, { items, drag: null, dt, settleW });
  assert.equal(st.m.size, 0);
});

test('maxU caps the displacement at maxU * (r + rD)', () => {
  const P = SP.SPRING;
  const items = [{ key: 'agent:a', pos: [0, 0, 0], r: 0.05, layer: 0 }];
  const cap = P.maxU * (0.05 + 0.05);
  const drag = { at: v2(0, 0, 0), r: 0.05, v: v2(0, 0, 0), reachL: P.reach };
  const st = SP.create();
  let out = null;
  for (let i = 0; i < 240; i++) out = SP.step(st, { items, drag, dt: 1 / 60 }, P);
  const u = out.disp.get('agent:a');
  assert.ok(len(u) <= cap + 1e-6, `${len(u)} vs ${cap}`);
  assert.ok(len(u) > cap - 1e-3, `${len(u)} vs ${cap}`);
});

test('follow adds the head displacement; wake pushes along the ghost velocity', () => {
  const items = [
    { key: 'project:p', pos: [0, 0, 0], r: 0.05, layer: 0 },
    { key: 'agent:a', pos: [0.5, 0, 0], r: 0.03, layer: 0, follow: 'project:p' },
  ];
  const reach = 0.05 + 0.05 + SP.SPRING.reach;
  const drag = { at: v2(-(reach - 0.04), 0, 0), r: 0.05, v: v2(0, 0, 0), reachL: SP.SPRING.reach };
  const st = SP.create();
  let out = null;
  for (let i = 0; i < 120; i++) out = SP.step(st, { items, drag, dt: 1 / 60 });
  const head = out.disp.get('project:p'),
    member = out.disp.get('agent:a');
  assert.ok(len(head) > 0.01);
  near(member[0], head[0], 5e-4);
  near(member[1], head[1], 5e-4);
  near(member[2], head[2], 5e-4);

  const P = { ...SP.SPRING, push: 0, wake: 1 };
  const one = [{ key: 'agent:b', pos: [0, 0, 0], r: 0.05, layer: 0 }];
  const r2 = 0.05 + 0.05 + P.reach;
  const dv = { at: v2(-(r2 - 0.01), 0, 0), r: 0.05, v: v2(1, 0, 0), reachL: P.reach };
  const stW = SP.create();
  let outW = null;
  for (let i = 0; i < 360; i++) outW = SP.step(stW, { items: one, drag: dv, dt: 1 / 60 }, P);
  const uW = outW.disp.get('agent:b');
  assert.ok(uW[0] > 0.005, `wake +x ${uW}`);
  near(uW[1], 0, 1e-4);
  const stNeg = SP.create();
  for (let i = 0; i < 360; i++)
    outW = SP.step(stNeg, { items: one, drag: { ...dv, v: v2(-1, 0, 0) }, dt: 1 / 60 }, P);
  assert.ok(outW.disp.get('agent:b')[0] < -0.005, 'wake follows -v');
});

test('coincident points choose a deterministic finite direction', () => {
  const items = [{ key: 'agent:a', pos: [0, 0, 0], r: 0.05, layer: 0 }];
  const drag = { at: v2(0, 0, 0), r: 0.05, v: v2(0, 0, 0), reachL: SP.SPRING.reach };
  const run = () => {
    const st = SP.create();
    let out = null;
    for (let i = 0; i < 5; i++) out = SP.step(st, { items, drag, dt: 1 / 60 });
    return out;
  };
  const a = run(),
    b = run();
  assert.deepEqual(a.disp.get('agent:a'), b.disp.get('agent:a'));
  const u = a.disp.get('agent:a');
  assert.ok(u.every(Number.isFinite));
  assert.ok(len(u) > 0);
});

test('substep invariance: one 50 ms step vs five 10 ms steps agree within 5 %', () => {
  const items = [{ key: 'agent:a', pos: [0, 0, 0], r: 0.05, layer: 0 }];
  const reach = 0.05 + 0.05 + SP.SPRING.reach;
  const drag = {
    at: v2(-(reach - 0.03), 0, 0),
    r: 0.05,
    v: v2(0.5, 0, 0),
    reachL: SP.SPRING.reach,
  };
  const s1 = SP.create(),
    s2 = SP.create();
  const one = SP.step(s1, { items, drag, dt: 0.05 });
  let five = null;
  for (let i = 0; i < 5; i++) five = SP.step(s2, { items, drag, dt: 0.01 });
  const a = one.disp.get('agent:a'),
    b = five.disp.get('agent:a');
  const mag = Math.max(1e-9, len(a));
  assert.ok(len(a) > 0.001, 'moved');
  assert.ok(len([a[0] - b[0], a[1] - b[1], a[2] - b[2]]) <= 0.05 * mag, `${a} vs ${b}`);
});

test('edge cases: no NaN with empty items / dt 0, settleW 0 clears, on 0 is inert', () => {
  const st = SP.create();
  const empty = SP.step(st, { items: [], drag: null, dt: 0, settleW: 0 });
  assert.equal(empty.disp.size, 0);
  assert.equal(empty.awake, false);
  assert.deepEqual(SP.step(null, { items: [], drag: null, dt: 0 }), {
    disp: new Map(),
    awake: false,
  });
  const items = [{ key: 'agent:a', pos: [0, 0, 0], r: 0.05, layer: 0 }];
  const drag = { at: v2(0, 0, 0), r: 0.05, v: v2(0, 0, 0), reachL: SP.SPRING.reach };
  const zeroDt = SP.step(st, { items, drag, dt: 0 });
  assert.ok(zeroDt.disp.get('agent:a').every(Number.isFinite));
  st.m.set('agent:a', { u: [0.1, 0, 0], v: [0, 0, 0] });
  const cleared = SP.step(st, { items, drag: null, dt: 1 / 60, settleW: 0 });
  assert.equal(cleared.awake, false);
  near(cleared.disp.get('agent:a')[0], 0);
  st.m.set('agent:a', { u: [0.1, 0, 0], v: [0, 0, 0] });
  const off = SP.step(st, { items, drag, dt: 1 / 60 }, { ...SP.SPRING, on: 0 });
  assert.equal(off.awake, false);
  assert.equal(off.disp.size, 0);
});
