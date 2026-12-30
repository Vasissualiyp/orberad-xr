// the movement recorder (pure). node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../src/orberad_xr/static/input/rec.js';

const hand = (x, over = {}) => ({
  src: 'grip',
  pos: [x, 1.2, -0.3],
  rot: [0, 0, 0, 1],
  buttons: [
    { pressed: true, value: 0.8 },
    { pressed: false, value: 0.1 },
    {},
    { pressed: true, value: 1 },
  ],
  stick: { x: 0.5, y: -0.25 },
  ...over,
});
const snap = (t, over = {}) => ({
  head: { pos: [0.01 * t, 1.6, 0], yaw: 0.1 * t },
  hands: { left: hand(0.1 * t), right: hand(-0.1 * t, { src: 'ray' }) },
  ...over,
});

test('packFrame: field count, units, the half of a quaternion with qw >= 0, buttons as a mask', () => {
  assert.equal(R.NF, 31);
  const row = R.packFrame(33.4, snap(1));
  assert.equal(row.length, R.NF);
  const o = R.named(row);
  assert.equal(o.t, 33);
  assert.equal(o.hx, 10);
  assert.equal(o.hy, 1600);
  assert.equal(o.hyaw, 100);
  assert.equal(o.lsrc, 1);
  assert.equal(o.rsrc, 3);
  assert.equal(o.lbtn, 0b1001);
  assert.equal(o.lsx, 50);
  assert.equal(o.lsy, -25);
  assert.equal(o.ltrig, 80);
  assert.equal(o.lgrip, 10);
  const flipped = R.named(
    R.packFrame(0, { hands: { left: hand(0, { rot: [0.1, 0.2, 0.3, -0.9] }) } }),
  );
  assert.deepEqual([flipped.lqx, flipped.lqy, flipped.lqz, flipped.lqw], [-100, -200, -300, 900]);
});

test('packFrame: a missing hand and bad numbers are zeros, never NaN', () => {
  const row = R.packFrame(NaN, {
    head: { pos: [NaN, Infinity, 1], yaw: undefined },
    hands: { left: { pos: [1, 2, 3] } },
  });
  assert.ok(row.every(Number.isInteger));
  assert.deepEqual(row.slice(5), new Array(R.NF - 5).fill(0));
});

test('delta coding round-trips exactly and the deltas are small', () => {
  const rows = [];
  for (let i = 0; i < 50; i++) rows.push(R.packFrame(i * 33, snap(i)));
  const enc = R.encodeRows(rows);
  assert.deepEqual(R.decodeRows(enc), rows);
  assert.deepEqual(enc[0], rows[0]);
  assert.equal(enc[5][0], 33); // t is the interval
  assert.ok(JSON.stringify(enc).length < JSON.stringify(rows).length * 0.8); // this fixture moves 10 cm a row; a real hand moves millimetres (the 60 s test below)
  assert.deepEqual(R.decodeRows([[1, 2], 'x', null]), []); // malformed rows are skipped
});

test('recorder: about 30 rows a second from a 90 Hz loop, exact intervals kept', () => {
  const rec = R.createRecorder();
  rec.start(10000);
  for (let t = 10000; t <= 12000; t += 11.1) assert.equal(rec.sample(t, snap(1)), true);
  const out = rec.stop();
  assert.ok(out.n >= 55 && out.n <= 62, 'n ' + out.n);
  assert.equal(out.rate, 30);
  const dec = R.decodeRows(out.frames);
  assert.equal(dec[0][0], 0);
  assert.ok(dec.at(-1)[0] <= out.dur + 1);
  assert.equal(rec.active, false);
});

test('recorder: the time cap and the size cap stop it and keep what was recorded', () => {
  const a = R.createRecorder({ maxS: 1 });
  a.start(0);
  let t = 0,
    ok = true;
  for (; ok && t < 5000; t += 33) ok = a.sample(t, snap(t / 33));
  assert.equal(ok, false);
  assert.equal(a.capped, 'time');
  const out = a.stop();
  assert.ok(out.dur <= 1000 && out.n > 20);
  const b = R.createRecorder({ maxBytes: 600 });
  b.start(0);
  ok = true;
  for (t = 0; ok && t < 5000; t += 33) ok = b.sample(t, snap(t));
  assert.equal(b.capped, 'size');
  assert.ok(JSON.stringify(b.stop().frames).length <= 600);
});

test('recorder: fewer than two rows is nothing; sample while idle does nothing', () => {
  const rec = R.createRecorder();
  assert.equal(rec.sample(0, snap(0)), false);
  rec.start(0);
  rec.sample(0, snap(0));
  assert.equal(rec.stop(), null);
  rec.start(0);
  rec.sample(0, snap(0));
  rec.cancel();
  assert.equal(rec.stop(), null);
});

test('a full 60 s recording at 30 Hz of a moving user fits the byte cap (delta coding)', () => {
  const rec = R.createRecorder();
  rec.start(0);
  let ok = true;
  for (let t = 0; ok && t <= 61000; t += 11.1) {
    const s = t / 1000;
    ok = rec.sample(t, {
      head: { pos: [Math.sin(s), 1.6 + 0.05 * Math.sin(3 * s), Math.cos(s)], yaw: s },
      hands: { left: hand(Math.sin(2 * s)), right: hand(Math.cos(2 * s)) },
    });
  }
  assert.equal(rec.capped, 'time');
  const out = rec.stop();
  assert.ok(out.n >= 1790, 'n ' + out.n);
  assert.ok(JSON.stringify(out.frames).length <= R.REC.maxBytes);
});

test('store: default names count up and never repeat, rename, unique names, discard', () => {
  const st = R.createStore();
  const rec = () => ({ t0: 5, dur: 1500, rate: 30, n: 2, frames: [[0], [1]], capped: null });
  const a = R.add(st, rec(), 1000, 0.1),
    b = R.add(st, rec(), 1000, 0.2);
  assert.equal(a.name, 'moveset 1');
  assert.equal(b.name, 'moveset 2');
  assert.notEqual(a.id, b.id);
  assert.equal(R.add(st, null), null);
  assert.equal(R.rename(st, a.id, '  calm   one\n'), true);
  assert.equal(a.name, 'calm one');
  assert.equal(R.rename(st, b.id, 'Calm ONE'), true);
  assert.equal(b.name, 'Calm ONE 2');
  assert.equal(R.rename(st, b.id, '   '), false);
  assert.equal(R.rename(st, 'zz', 'x'), false);
  assert.equal(R.cleanName('x'.repeat(100)).length, R.REC.nameMax);
  assert.equal(R.discard(st, a.id), true);
  assert.equal(R.discard(st, a.id), false);
  assert.equal(R.add(st, rec()).name, 'moveset 3');
});

test('store: the list is capped and drops a sent one first', () => {
  const st = R.createStore();
  for (let i = 0; i < R.REC.maxSets + 3; i++) {
    const m = R.add(st, { t0: i, dur: 1, rate: 30, n: 2, frames: [] }, i, 0.5);
    if (i === 2) m.sent = true;
  }
  assert.equal(st.sets.length, R.REC.maxSets);
  assert.ok(!st.sets.some((m) => m.t0 === 2));
});

test('payload: attached and unsent only, never a discarded one, within the budget; sent marks; a rename sends again', () => {
  const st = R.createStore();
  const rows = R.encodeRows([R.packFrame(0, snap(0)), R.packFrame(33, snap(1))]);
  const mk = (n) =>
    R.add(st, { t0: n, dur: 33, rate: 30, n: 2, frames: rows, capped: null }, n, n / 10);
  const a = mk(1),
    b = mk(2),
    c = mk(3),
    d = mk(4);
  R.setAttach(st, b.id, false);
  R.discard(st, c.id);
  let p = R.payload(st);
  assert.deepEqual(p.ids, [a.id, d.id]);
  assert.equal(p.sets[0].enc, 'd1');
  assert.equal(p.sets[0].name, a.name);
  assert.equal(p.sets[0].frames, rows);
  assert.ok(!p.ids.includes(c.id) && !p.ids.includes(b.id));
  assert.equal(R.payload(st, 400).ids.length, 1, 'only what fits');
  R.markSent(st, p.ids);
  assert.deepEqual(R.payload(st).ids, []);
  R.rename(st, a.id, 'again');
  assert.deepEqual(R.payload(st).ids, [a.id]);
  R.setAttach(st, b.id, true);
  assert.deepEqual(R.payload(st).ids, [a.id, b.id]);
});

test('describe: one readable line', () => {
  const m = { name: 'fast', dur: 12340, n: 370, capped: 'time', attach: true, sent: false };
  assert.equal(R.describe(m), 'fast · 12.3 s · 370 rows (cut: time) · attached');
  assert.match(R.describe({ ...m, capped: null, attach: false }), /not attached$/);
});

test('recorder: meta, aim changes and text markers travel with the recording', () => {
  const rec = R.createRecorder();
  assert.equal(rec.mark(0, 'x'), null, 'not recording');
  rec.start(1000, { aim: 'ray', mode: 'vr', build: 'b1', hands: { left: 'a' } });
  rec.sample(1000, snap(0));
  rec.sample(1100, snap(1));
  assert.equal(rec.mark(1250, '  it   wobbled '), 'it wobbled');
  assert.equal(rec.mark(1300, '   '), null);
  rec.aim(1400, 'ray'); // no change: nothing logged
  rec.aim(1500, 'alyx');
  rec.sample(1600, snap(2));
  const out = rec.stop();
  assert.deepEqual(out.marks, [[250, 'it wobbled']]);
  assert.deepEqual(out.meta, {
    aim: 'ray',
    mode: 'vr',
    build: 'b1',
    hands: { left: 'a' },
    aimLog: [
      [0, 'ray'],
      [500, 'alyx'],
    ],
  });
  rec.start(0);
  rec.sample(0, snap(0));
  for (let i = 0; i < R.REC.maxMarks + 5; i++) rec.mark(10, 'm' + i);
  assert.equal(rec.marks, R.REC.maxMarks);
  assert.equal(R.markText('y'.repeat(200)).length, R.REC.markMax);
});

test('store: marks and meta are in the payload and the description', () => {
  const st = R.createStore();
  const m = R.add(
    st,
    { t0: 1, dur: 2000, rate: 30, n: 2, frames: [], marks: [[5, 'a']], meta: { aim: 'alyx' } },
    1,
    0.5,
  );
  const p = R.payload(st);
  assert.deepEqual(p.sets[0].marks, [[5, 'a']]);
  assert.equal(p.sets[0].meta.aim, 'alyx');
  assert.match(R.describe(m), /2\.0 s · 2 rows, 1 marks · alyx · attached/);
});

test('cardSub and trace: the card line without the name, and the head path from above inside the box', async () => {
  const R = await import('../../src/orberad_xr/static/input/rec.js');
  const rec = R.createRecorder();
  rec.start(0, { aim: 'ray' });
  for (let i = 0; i < 40; i++)
    rec.sample(i * 40, { head: { pos: [Math.sin(i / 6), 1.6, Math.cos(i / 6) * 0.5], yaw: 0 } });
  const m = R.add(R.createStore(), rec.stop(), 5000, 0.5);
  assert.match(R.cardSub(m), /^1\.\d s · 40 rows · ray$/);
  const pts = R.trace(m, 240, 180);
  assert.ok(pts.length >= 2 && pts.length <= 121);
  assert.ok(
    pts.every((p) => p.x >= 0 && p.x <= 240 && p.y >= 0 && p.y <= 180),
    'inside the box',
  );
  assert.notDeepEqual(pts[0], pts.at(-1));
  assert.deepEqual(R.trace({ frames: [] }, 240, 180), []);
  assert.deepEqual(R.trace(null, 240, 180), []);
  // a head that never moved is a dot in the middle, not a division by zero
  const still = R.createRecorder();
  still.start(0);
  for (let i = 0; i < 5; i++) still.sample(i * 40, { head: { pos: [1, 1.6, 1], yaw: 0 } });
  const sp = R.trace(R.add(R.createStore(), still.stop(), 1, 0.1), 240, 180);
  assert.ok(sp.length >= 2 && sp.every((p) => p.x === 120 && p.y === 90));
});
