// alignment presets (pure bookkeeping, the preset-aware wizard, the store ops) and the re-derived quality thresholds.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import { initial } from '../../src/orberad_xr/static/rooms/wizsolve.js';
import { step } from '../../src/orberad_xr/static/rooms/wiz.js';
import * as S from '../../src/orberad_xr/static/rooms/store.js';
import { KEYS, defaults, apply } from '../../src/orberad_xr/static/tuning/tune.js';
import { yawQuat } from '../../src/orberad_xr/static/math/geom.js';
import { patch, wideSet } from './gen/rooms.mjs';

const pts = (...ps) => ps.map((pos, i) => ({ label: 'P' + (i + 1), pos, use: true }));
const FAR = pts(...wideSet());
const NEAR = pts(
  ...patch([
    [0, 0],
    [0.4, 0],
    [0.2, -0.3],
  ]),
);
const room = () => ({
  id: 'r-00000001',
  name: 'Room A',
  rev: 3,
  calib: { points: FAR, created: '2030-01-01T10:00:00Z' },
});
const withPreset = () => ({
  ...room(),
  presets: [{ id: 'p1', name: 'Near set', points: NEAR, created: '2030-01-02T10:00:00Z' }],
});

test('a room without presets is its own default preset, byte for byte', () => {
  const r = room();
  assert.deepEqual(
    R.presetList(r).map((p) => [p.id, p.name, p.points.length, p.isDefault]),
    [['default', 'Default', 3, true]],
  );
  assert.equal(R.activePresetId(r), 'default');
  assert.equal(R.roomForPreset(r), r);
  assert.equal(JSON.stringify(r).includes('preset'), false);
});

test('roomForPreset swaps the points of the chosen preset in for calib; an unknown or deleted id falls back to the default', () => {
  const r = { ...withPreset(), preset: 'p1' };
  assert.equal(R.activePresetId(r), 'p1');
  assert.deepEqual(R.roomForPreset(r).calib.points, NEAR);
  assert.equal(R.activePresetId({ ...r, preset: 'p9' }), 'default');
  assert.deepEqual(R.roomForPreset({ ...r, preset: 'p9' }).calib.points, FAR);
  assert.deepEqual(R.roomForPreset(r, 'default').calib.points, FAR);
});

test('add / rename / delete / set points: caps, unique names, the active one cleared on delete', () => {
  let r = room();
  const a = R.presetAdd(r, 'Near set', NEAR, 'T');
  assert.equal(a.id, 'p1');
  r = { ...r, ...a.patch };
  assert.equal(R.presetAdd(r, 'near set', NEAR, 'T'), null, 'names are unique, case-insensitively');
  assert.equal(R.presetAdd(r, 'default', NEAR, 'T'), null, 'the default name is taken');
  assert.equal(R.presetAdd(r, 'X', NEAR.slice(0, 1), 'T'), null, 'at least two points');
  assert.equal(
    R.presetAdd(
      r,
      'X',
      Array.from({ length: 9 }, (_, i) => ({ label: 'n' + i, pos: [i, 0, 0] })),
      'T',
    ),
    null,
    'at most eight points',
  );
  r = { ...r, ...R.presetAdd(r, 'Wide', FAR, 'T').patch };
  r = { ...r, ...R.presetAdd(r, 'Third', FAR, 'T').patch };
  assert.deepEqual(
    r.presets.map((p) => p.id),
    ['p1', 'p2', 'p3'],
  );
  assert.equal(R.presetAdd(r, 'Fifth', FAR, 'T'), null, 'at most four presets with the default');
  assert.deepEqual(
    R.presetRename(r, 'p1', 'Tight').presets.map((p) => p.name),
    ['Tight', 'Wide', 'Third'],
  );
  assert.equal(R.presetRename(r, 'p1', 'wide'), null);
  const set = R.presetSetPoints(r, 'p2', NEAR, 'T2');
  assert.deepEqual(set.presets.find((p) => p.id === 'p2').points, NEAR);
  assert.deepEqual(R.presetSetPoints(r, 'default', NEAR, 'T2').calib.points, NEAR);
  r = { ...r, preset: 'p2' };
  const del = R.presetDelete(r, 'p2');
  assert.deepEqual(
    del.presets.map((p) => p.id),
    ['p1', 'p3'],
  );
  assert.equal(del.preset, null);
  assert.equal(
    'preset' in R.presetDelete(r, 'p1'),
    false,
    'deleting another preset keeps the choice',
  );
  assert.equal(R.presetDelete(r, 'default'), null);
  assert.equal(R.presetDelete(r, 'p9'), null);
  assert.equal(R.nextPresetName(r), 'Preset 2');
});

test('store ops: presets and preset round trip, [] and null are sent so the server drops them', () => {
  let r = S.roomOp(room(), { op: 'presets', presets: withPreset().presets, preset: 'p1' });
  assert.equal(r.presets.length, 1);
  assert.equal(r.preset, 'p1');
  assert.ok('presets' in S.roomPayload(r) && S.roomPayload(r).preset === 'p1');
  r = S.roomOp(r, { op: 'preset', preset: null });
  assert.equal(r.preset, null);
  r = S.roomOp(r, { op: 'presets', presets: [], preset: null });
  assert.deepEqual(r.presets, []);
  assert.equal(S.roomOp(r, { op: 'presets', presets: new Array(4).fill({}) }), null);
});

test('align with a preset: the wizard works from its points and Accept records which preset produced the alignment', () => {
  const TRUE = { q: yawQuat(0.4), t: [1.0, 0.02, 0.5] };
  const r = { ...withPreset(), preset: 'p1' };
  let st = initial('align', r);
  assert.equal(st.preset, 'p1');
  assert.equal(st.need, 3);
  assert.deepEqual(st.labels, ['P1', 'P2', 'P3']);
  const hold = (s, pos, end) => {
    for (let t = end - 700; t <= end; t += 50)
      s = step(s, { t: 'sample', pos, now: t, tracked: true }).st;
    return s;
  };
  let fx = [];
  NEAR.forEach((p, i) => {
    const sp = R.apply(TRUE, p.pos);
    const res = step(hold(st, sp, 1000 + i * 1000), { t: 'capture', now: 1000 + i * 1000 });
    st = res.st;
    fx = res.fx;
  });
  const result = fx.find((f) => f.fx === 'result');
  assert.ok(result, 'the last point solved by itself');
  assert.ok(result.residualCm < 0.01);
  assert.equal(result.quality, 'good');
  const acc = step(st, { t: 'accept', now: 9000, device: 'dddd0001' });
  assert.equal(acc.fx.find((f) => f.fx === 'save').patch.aligned.preset, 'p1');
  // the default preset records nothing
  let d = initial('align', room());
  assert.equal(d.preset, null);
});

test('a preset capture saves the touched points in ROOM coordinates through the aligned frame and aligns nothing', () => {
  const TRUE = { q: yawQuat(-0.3), t: [0.5, 0, 2] };
  let st = initial('create', room(), {
    preset: { id: '', name: 'Near set', T: TRUE, append: false },
  });
  assert.equal(st.need, R.PRESETS.points);
  const hold = (s, pos, end) => {
    for (let t = end - 700; t <= end; t += 50)
      s = step(s, { t: 'sample', pos, now: t, tracked: true }).st;
    return s;
  };
  const place = patch([
    [0, 0],
    [0.3, 0],
    [0.15, -0.25],
  ]); // 0.3 m apart: closer than the 0.5 m wide-frame rule, fine for a preset
  place.forEach((p, i) => {
    st = step(hold(st, R.apply(TRUE, p), 1000 * (i + 1)), { t: 'capture', now: 1000 * (i + 1) }).st;
  });
  const done = step(st, { t: 'done', now: 5000 });
  const save = done.fx.find((f) => f.fx === 'save');
  assert.ok(save && save.patch.preset);
  assert.equal(
    done.fx.some((f) => f.fx === 'result'),
    false,
  );
  assert.ok(done.fx.some((f) => f.fx === 'close'));
  assert.equal(save.patch.preset.append, false);
  save.patch.preset.points.forEach((p, i) =>
    p.pos.forEach((v, k) =>
      assert.ok(Math.abs(v - place[i][k]) < 1e-3, JSON.stringify([p, place[i]])),
    ),
  );
  // points under 0.2 m apart are refused
  let t2 = initial('create', room(), { preset: { id: 'p1', name: '', T: TRUE, append: true } });
  patch([
    [0, 0],
    [0.1, 0],
  ]).forEach((p, i) => {
    t2 = step(hold(t2, R.apply(TRUE, p), 1000 * (i + 1)), { t: 'capture', now: 1000 * (i + 1) }).st;
  });
  const bad = step(t2, { t: 'done', now: 5000 });
  assert.ok(bad.fx.some((f) => f.fx === 'toast' && /close/i.test(f.text)));
  assert.equal(
    bad.fx.some((f) => f.fx === 'save'),
    false,
  );
});

test('the quality thresholds are Tuning sliders (room.goodCm / room.okCm) and apply to quality()', () => {
  assert.ok(KEYS.includes('room.goodCm') && KEYS.includes('room.okCm'));
  assert.equal(defaults()['room.goodCm'], 8);
  assert.equal(defaults()['room.okCm'], 20);
  apply({ 'room.goodCm': 3, 'room.okCm': 6 });
  assert.equal(R.quality(4), 'ok');
  assert.equal(R.quality(7), 'poor');
  apply({});
  assert.equal(R.quality(13), 'ok');
});
