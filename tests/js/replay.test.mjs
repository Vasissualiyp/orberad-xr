import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../../src/orberad_xr/static/input/menugest.js';
import * as R from '../../src/orberad_xr/static/input/rec.js';

// Node-level replay: a committed moveset's rows go through the pure one-stick-click machine frame by
// frame, exactly what the e2e replay does in the page without the browser. The movesets are made up by
// gen/movesets.mjs; the times asserted here are that generator's.
const dir = new URL('./fixtures/movesets/', import.meta.url);
const load = (name) => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
const F = Object.fromEntries(R.FIELDS.map((f, i) => [f, i]));

// mulberry32, the same PRNG as tests/e2e/xrreplay.js
function prng(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// -> [{t, hand}] one entry per toggle; stalePad p: with probability p a frame keeps the previous frame's stick input
function toggles(m, { stalePad = 0, seed = 1 } = {}) {
  const rows = R.decodeRows(m.frames);
  const rnd = prng(seed);
  let st = [null, null],
    last = [null, null];
  const out = [];
  for (const row of rows) {
    const now = row[F.t];
    const stale = stalePad > 0 && rnd() < stalePad;
    const cur = ['l', 'r'].map((s) => ({
      down: !!(row[F[s + 'btn']] & 8),
      defl: Math.hypot(row[F[s + 'sx']], row[F[s + 'sy']]) / 100,
    }));
    const seen = stale && last[0] ? last : cur;
    last = seen;
    for (let i = 0; i < 2; i++) {
      const g = M.clickStep(st[i], {
        now,
        down: seen[i].down,
        defl: seen[i].defl,
        blocked: false,
        other: seen[1 - i].down,
      });
      st[i] = g.st;
      if (g.fire) out.push({ t: now, hand: i });
    }
  }
  return out;
}
const mark = (m, text) => m.marks.find((x) => x[1] === text)[0];

test('the fixture is the stored d1 moveset with fixed device, ts and no build', () => {
  const m = load('menu-one-stick-click');
  assert.equal(m.enc, 'd1');
  assert.equal(m.device, 'synth');
  assert.ok(!('build' in m.meta));
  assert.deepEqual(m.fields, R.FIELDS);
  assert.equal(R.decodeRows(m.frames).length, m.frames.length);
});

test('menu-one-stick-click: exactly the left and the right short click toggle, at their release', () => {
  const m = load('menu-one-stick-click');
  const f = toggles(m);
  assert.equal(f.length, 2, JSON.stringify(f));
  const lc = mark(m, 'left-click'),
    rc = mark(m, 'right-click');
  assert.equal(f[0].hand, 0);
  assert.equal(f[1].hand, 1);
  assert.ok(f[0].t >= lc + 120 && f[0].t < lc + 120 + 80, f[0].t);
  assert.ok(f[1].t >= rc + 120 && f[1].t < rc + 120 + 80, f[1].t);
});

test('menu-one-stick-click: the pushed click and the 1.5 s hold fire nothing', () => {
  const m = load('menu-one-stick-click');
  const f = toggles(m);
  assert.ok(!f.some((x) => x.t >= mark(m, 'pushed-click')), 'nothing from the pushed click on');
});

test('a stalePad quirk (a frame keeps the previous pad) still opens AND closes: one toggle per click, alternating hands', () => {
  const m = load('menu-one-stick-click');
  for (const seed of [1, 2, 3, 4, 5]) {
    const f = toggles(m, { stalePad: 0.3, seed });
    assert.equal(f.length, 2, 'seed ' + seed + ' ' + JSON.stringify(f));
    assert.deepEqual(
      f.map((x) => x.hand),
      [0, 1],
    );
  }
});

test('a stale pad frame that stretches a click past clickMaxMs makes it long (documented limit)', () => {
  // a click of 330 ms is clean at 33 ms frames; stretched by one stale 33 ms frame it is >= 350 ms: no toggle
  const rows = [],
    z = new Array(R.NF).fill(0);
  for (let k = 0; k < 40; k++) {
    const r = z.slice();
    r[0] = k * 33;
    if (k >= 3 && k < 13) r[F.lbtn] = 8;
    rows.push(r);
  }
  const m = { frames: R.encodeRows(rows) };
  assert.equal(toggles(m).length, 1);
  rows[13][F.lbtn] = 8; // the release read stale for one frame
  assert.equal(toggles({ frames: R.encodeRows(rows) }).length, 0);
});
