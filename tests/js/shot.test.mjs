// the pure parts of the headset screenshots (shot.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../src/orberad_xr/static/scene/shot.js';

// column-major projection with P[0] = 2n/(r-l), P[5] = 2n/(t-b)
const proj = (a, f = 1) => {
  const m = new Array(16).fill(0);
  m[0] = f / a;
  m[5] = f;
  m[10] = -1;
  return m;
};

test('aspectOf reads width / height from the projection and falls back to 1', () => {
  assert.ok(Math.abs(S.aspectOf(proj(1.6)) - 1.6) < 1e-9);
  assert.equal(S.aspectOf(proj(1)), 1);
  assert.equal(S.aspectOf([0, 0, 0, 0, 0, 0]), 1);
  assert.equal(S.aspectOf(null), 1);
  assert.equal(S.aspectOf(proj(40)), 1);
});

test('fitSize keeps the longest side and the aspect, even integers, clamped', () => {
  assert.deepEqual(S.fitSize(1, 1280), { w: 1280, h: 1280 });
  assert.deepEqual(S.fitSize(2, 1280), { w: 1280, h: 640 });
  assert.deepEqual(S.fitSize(0.5, 1280), { w: 640, h: 1280 });
  assert.deepEqual(S.fitSize(1.3333, 1000), { w: 1000, h: 750 });
  const odd = S.fitSize(1.37, 999);
  assert.ok(odd.w % 2 === 0 && odd.h % 2 === 0);
  assert.deepEqual(S.fitSize(1, 99999), { w: 2048, h: 2048 });
  assert.deepEqual(S.fitSize(1, 1), { w: 256, h: 256 });
  assert.deepEqual(S.fitSize(NaN, NaN), { w: 1280, h: 1280 });
});

test('compose flips the rows and blends premultiplied pixels over the background', () => {
  // 1x2: bottom row first = opaque red, then the top row = fully transparent
  const raw = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0]);
  const out = S.compose(raw, 1, 2, [10, 20, 30]);
  assert.deepEqual(Array.from(out), [10, 20, 30, 255, 255, 0, 0, 255]); // top row = the background, bottom row = red
  // half transparent premultiplied white (128,128,128,128) over black keeps ~128
  const half = S.compose(new Uint8Array([128, 128, 128, 128]), 1, 1, [0, 0, 0]);
  assert.deepEqual(Array.from(half), [128, 128, 128, 255]);
});

test('the quality ladder starts at the asked quality, only goes down and ends smaller', () => {
  const l = S.ladder(0.8);
  assert.equal(l.length, S.LIM.tries);
  assert.deepEqual(l[0], [0.8, 1]);
  for (let i = 1; i < l.length; i++)
    assert.ok(l[i][0] <= l[i - 1][0] + 1e-9 && l[i][1] <= l[i - 1][1]);
  assert.ok(l[l.length - 1][1] < 1);
  assert.deepEqual(S.ladder(5)[0], [0.95, 1]);
  assert.equal(S.ladder(NaN)[0][0], S.SHOT.quality);
});

const shot = (o = {}) => ({
  b64: 'QUJD',
  bytes: 3000,
  w: 64,
  h: 48,
  quality: 0.8,
  meta: { aim: 'ray' },
  ...o,
});

test('shots are numbered, named uniquely, capped and the oldest sent one makes room', () => {
  const st = S.createStore();
  const a = S.add(st, shot(), 1000, 0.1),
    b = S.add(st, shot(), 2000, 0.2);
  assert.equal(a.name, 'shot 1');
  assert.equal(b.name, 'shot 2');
  assert.notEqual(a.id, b.id);
  assert.match(a.id, /^s[a-z0-9]{4,}$/);
  assert.equal(S.add(st, null), null);
  assert.equal(S.add(st, { b64: '' }), null);
  assert.ok(S.rename(st, a.id, '  the   wide\x00 view '));
  assert.equal(a.name, 'the wide view');
  assert.ok(S.rename(st, b.id, 'The Wide View'));
  assert.equal(b.name, 'The Wide View 2');
  assert.equal(S.rename(st, b.id, '   '), false);
  for (let i = 0; i < 12; i++) S.add(st, shot(), 3000 + i, i / 100);
  assert.equal(st.sets.length, S.LIM.maxShots);
  const st2 = S.createStore();
  const ids = [];
  for (let i = 0; i < S.LIM.maxShots; i++) ids.push(S.add(st2, shot(), i, i / 50).id);
  S.markSent(st2, ids[3]);
  S.add(st2, shot(), 99, 0.9);
  assert.ok(!st2.sets.some((m) => m.id === ids[3]) && st2.sets.some((m) => m.id === ids[0]));
});

test('pending lists attached unsent shots; the image goes up once, a rename only the name; discard keeps one back', () => {
  const st = S.createStore();
  const a = S.add(st, shot(), 1, 0.1),
    b = S.add(st, shot(), 2, 0.2),
    c = S.add(st, shot(), 3, 0.3);
  S.setAttach(st, b.id, false);
  let p = S.pending(st);
  assert.deepEqual(
    p.map((x) => x.id),
    [a.id, c.id],
  );
  assert.equal(p[0].body.image, 'QUJD');
  assert.equal(p[0].body.fmt, 'jpeg');
  assert.equal(p[0].body.name, 'shot 1');
  S.markSent(st, a.id);
  assert.deepEqual(
    S.pending(st).map((x) => x.id),
    [c.id],
  );
  S.rename(st, a.id, 'renamed');
  p = S.pending(st);
  assert.deepEqual(
    p.map((x) => x.id),
    [a.id, c.id],
  );
  assert.equal('image' in p[0].body, false);
  assert.equal(p[0].body.name, 'renamed');
  assert.ok(S.discard(st, c.id));
  assert.equal(S.discard(st, c.id), false);
  assert.deepEqual(
    S.pending(st).map((x) => x.id),
    [a.id],
  );
});

test('describe says size, aim and the attach state', () => {
  const st = S.createStore();
  const a = S.add(st, shot({ bytes: 2048 }), 1, 0.1);
  assert.match(S.describe(a), /shot 1 · 64x48 · 2 KB · ray · attached/);
  S.setAttach(st, a.id, false);
  assert.match(S.describe(a), /not attached/);
  S.setAttach(st, a.id, true);
  S.markSent(st, a.id);
  assert.match(S.describe(a), /sent/);
});

test('the log panels are hidden for a picture', () => {
  for (const id of ['xr-debug', 'xr-movesets', 'xr-shots', 'xr-tuning', 'xr-toasts'])
    assert.ok(S.HIDE_IDS.includes(id), id);
  assert.ok(!S.HIDE_IDS.includes('xr-menu'));
});

test('cardSub and thumbSrc: the card line without the name, the picture already in memory as a data URL', async () => {
  const S = await import('../../src/orberad_xr/static/scene/shot.js');
  const m = { b64: 'AAAA', w: 1280, h: 720, bytes: 412 * 1024, meta: { aim: 'alyx' } };
  assert.equal(S.cardSub(m), '1280x720 · 412 KB · alyx');
  assert.equal(S.cardSub({ ...m, tooBig: true, meta: {} }), '1280x720 · 412 KB (large)');
  assert.equal(S.thumbSrc(m), 'data:image/jpeg;base64,AAAA');
  assert.equal(S.thumbSrc({}), null);
  assert.equal(S.thumbSrc(null), null);
});
