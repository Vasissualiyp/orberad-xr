import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/orberad_xr/static/input/menugest.js';

// drive the machine with [t, left, right, blocked] frames; returns the times it fired
function run(frames) {
  let st = null;
  const fires = [];
  for (const [now, left, right, blocked] of frames) {
    const g = M.step(st, { now, left, right, blocked: !!blocked });
    st = g.st;
    if (g.fire) fires.push(now);
  }
  return fires;
}
const held = (a, b, from, to, blocked) => {
  const f = [];
  for (let t = from; t <= to; t += 16) f.push([t, a, b, blocked]);
  return f;
};

test('both sticks clicked together and held 150 ms open the menu, once', () => {
  const f = [
    ...held(false, false, 0, 100),
    ...held(true, true, 116, 600),
    ...held(false, false, 616, 700),
  ];
  const r = run(f);
  assert.equal(r.length, 1);
  assert.ok(r[0] - 116 >= M.MENUG.holdMs && r[0] - 116 < M.MENUG.holdMs + 40);
});
test('a quick tap of both (shorter than the hold) never fires', () => {
  assert.deepEqual(run([...held(true, true, 0, 100), ...held(false, false, 116, 300)]), []);
});
test('one stick alone never fires, however long', () => {
  assert.deepEqual(run(held(true, false, 0, 3000)), []);
  assert.deepEqual(run(held(false, true, 0, 3000)), []);
});
test('the second click inside the window counts, outside it does not', () => {
  assert.equal(run([...held(true, false, 0, 150), ...held(true, true, 166, 700)]).length, 1); // 166 ms apart <= 250
  assert.deepEqual(run([...held(true, false, 0, 400), ...held(true, true, 416, 1200)]), []); // 416 ms apart
});
test('a grip, trigger or stick owner (blocked) at any frame spoils the press until both are up', () => {
  const f = [
    ...held(true, true, 0, 48),
    ...held(true, true, 64, 80, true),
    ...held(true, true, 96, 800),
  ];
  assert.deepEqual(run(f), []);
  const g = [...f, ...held(false, false, 816, 900), ...held(true, true, 916, 1400)];
  assert.equal(run(g).length, 1, 'a clean press afterwards works');
  assert.deepEqual(run(held(true, true, 0, 800, true)), []);
});
test('a long hold is fine and fires only once; releasing and pressing again fires again', () => {
  const f = [
    ...held(true, true, 0, 3000),
    ...held(false, false, 3016, 3100),
    ...held(true, true, 3116, 3600),
  ];
  assert.equal(run(f).length, 2);
});
test('the tuning table is read: a longer hold or a tighter window changes the result', () => {
  const f = [...held(true, false, 0, 100), ...held(true, true, 116, 400)];
  assert.equal(run(f).length, 1);
  let st = null,
    fired = 0;
  for (const [now, l, r] of f) {
    const g = M.step(st, { now, left: l, right: r }, { stickMs: 50, holdMs: 150 });
    st = g.st;
    if (g.fire) fired++;
  }
  assert.equal(fired, 0);
});

// the toggle works while the menu is open and whatever stale state the hands carry; only buttons down block it
test('blockOf: an open menu, a panel or drag owner, a stale hold never block; a grip or trigger down does', () => {
  const H = (o) => ({
    hand: 'left',
    pad: true,
    trig: false,
    grip: false,
    stickMoving: false,
    owner: 'scroll',
    holds: false,
    ...o,
  });
  assert.equal(M.blockOf([H(), H({ hand: 'right' })]), null);
  assert.equal(
    M.blockOf([H({ owner: 'panel', holds: true }), H({ hand: 'right' })]),
    null,
    'a held panel without a grip is stale',
  );
  assert.equal(
    M.blockOf([H({ owner: 'panel', holds: true, stickMoving: true })]),
    null,
    'the click deflects the stick',
  );
  assert.equal(M.blockOf([H({ owner: 'drag', holds: true })]), null);
  assert.equal(
    M.blockOf([H({ owner: 'scroll', stickMoving: true })]),
    null,
    'the menu scroll under the ray',
  );
  assert.match(M.blockOf([H(), H({ hand: 'right', grip: true })]), /right grip down/);
  assert.match(M.blockOf([H({ trig: true })]), /left trigger down/);
  assert.match(M.blockOf([H({ owner: 'room-far', stickMoving: true })]), /stick moves room-far/);
  assert.equal(M.blockOf([H({ owner: 'room-far' })]), null, 'a room claim with the stick at rest');
  // a kind's layer names its claim as it likes
  assert.match(
    M.blockOf([H({ owner: 'plant+click', stickMoving: true })]),
    /stick moves plant\+click/,
  );
  assert.equal(M.blockOf([H({ owner: 'plant+click' })]), null);
  assert.equal(M.blockOf([H({ stickMoving: true, owner: null })]), null, 'no owner');
  assert.match(
    M.blockOf([H({ pad: false, holds: true })]),
    /holds something/,
    'a pure hand is judged by its hold',
  );
});
test('with an open menu (the stick owner of each kind, held flags) a clean press toggles; a grip blocks', () => {
  for (const owner of ['scroll', 'panel', 'drag', 'room-point', 'room-far', 'room-rack']) {
    const b = M.blockOf([
      { hand: 'left', pad: true, owner, holds: true },
      { hand: 'right', pad: true, owner: 'scroll' },
    ]);
    assert.equal(run(held(true, true, 0, 400, !!b)).length, 1, owner);
  }
  const g = M.blockOf([{ hand: 'left', pad: true, grip: true, owner: 'panel', holds: true }]);
  assert.deepEqual(run(held(true, true, 0, 1000, !!g)), []);
});
test('both sticks held rescueMs fire the rescue once, even while blocked; a short press never does', () => {
  const rescues = (frames) => {
    let st = null;
    const out = [];
    for (const [now, l, r, b] of frames) {
      const g = M.step(st, { now, left: l, right: r, blocked: !!b });
      st = g.st;
      if (g.rescue) out.push(now);
    }
    return out;
  };
  const f = held(true, true, 0, 2000, true);
  const r = rescues(f);
  assert.equal(r.length, 1);
  assert.ok(r[0] >= M.MENUG.rescueMs && r[0] < M.MENUG.rescueMs + 20);
  assert.deepEqual(rescues(held(true, true, 0, 1000)), []);
  assert.deepEqual(
    rescues(held(true, false, 0, 3000)),
    [],
    'one stick is the recenter, never the rescue',
  );
  assert.equal(
    rescues([...f, ...held(false, false, 2016, 2100), ...held(true, true, 2116, 3500)]).length,
    2,
    'again after a release',
  );
  assert.equal(
    run(held(true, true, 0, 2000)).length,
    1,
    'the toggle still fires once on a long hold',
  );
});

// one stick's short centred click toggles, on release
function clicks(seq) {
  // seq: [t, down, defl, blocked, other]
  let st = null;
  const fires = [];
  for (const [now, down, defl, blocked, other] of seq) {
    const g = M.clickStep(st, { now, down, defl: defl || 0, blocked: !!blocked, other: !!other });
    st = g.st;
    if (g.fire) fires.push(now);
  }
  return fires;
}
const press = (from, ms, defl = 0.05, blocked = false, other = false) => {
  const f = [];
  for (let t = from; t < from + ms; t += 16) f.push([t, true, defl, blocked, other]);
  f.push([from + ms, false, 0]);
  return f;
};
test('a short centred click fires once on release; 10 realistic cycles each fire', () => {
  assert.deepEqual(clicks(press(100, 120)), [220]);
  const seq = [];
  let t = 0,
    n = 0;
  for (let i = 0; i < 10; i++) {
    const d = 80 + ((i * 37) % 200);
    for (const f of press(t, d, 0.02 + (i % 4) * 0.06)) seq.push(f);
    t += d + 200 + ((i * 13) % 150);
    n++;
  }
  assert.equal(clicks(seq).length, n);
});
test('a hold (>= clickMaxMs, the recenter) never fires, a pushed stick never fires', () => {
  assert.deepEqual(clicks(press(0, 360)), []);
  assert.deepEqual(clicks(press(0, 800)), []);
  assert.deepEqual(clicks(press(0, 120, 0.7)), []);
  const seq = [
    ...press(0, 40, 0.0).slice(0, -1),
    [48, true, 0.6],
    [64, true, 0.0],
    [120, false, 0],
  ]; // pushed in the middle of the press
  assert.deepEqual(clicks(seq), []);
});
test('blocked (grip/trigger/two-hand) at any frame, or the other stick down, spoils it', () => {
  const seq = [
    [0, true, 0],
    [16, true, 0, true],
    [32, true, 0],
    [100, false, 0],
  ];
  assert.deepEqual(clicks(seq), []);
  assert.deepEqual(clicks(press(0, 120, 0.05, false, true)), []);
  assert.deepEqual(
    clicks([...press(0, 120, 0.05, true), ...press(400, 120)]),
    [520],
    'the next clean click works',
  );
});
test('the toggle opens and closes the menu repeatedly (state follows the fires), and both-sticks never fires the single route', () => {
  let open = false;
  const seq = [];
  let t = 0;
  for (let i = 0; i < 10; i++) {
    for (const f of press(t, 100 + i * 10)) seq.push(f);
    t += 400;
  }
  for (const _ of clicks(seq)) open = !open;
  assert.equal(open, false);
  // both sticks: left first, right 60 ms later, released together; each hand's clickStep sees the other down
  const L = [],
    R = [];
  for (let tt = 0; tt <= 300; tt += 16) {
    L.push([tt, tt < 300, 0, false, tt >= 60 && tt < 300]);
    R.push([tt, tt >= 60 && tt < 300, 0, false, tt < 300]);
  }
  assert.deepEqual(clicks(L), []);
  assert.deepEqual(clicks(R), []);
});
