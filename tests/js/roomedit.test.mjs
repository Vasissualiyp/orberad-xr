// The room tip, far placement, point editing and named points. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../src/orberad_xr/static/rooms/math.js';
import { step } from '../../src/orberad_xr/static/rooms/wiz.js';
import { initial, movedCm } from '../../src/orberad_xr/static/rooms/wizsolve.js';
import { ROOMTIP, POINTSTICK, STICK } from '../../src/orberad_xr/static/kernel/dims.js';
import { roomPageSpec } from '../../src/orberad_xr/static/rooms/menuroom.js';
import * as XT from '../../src/orberad_xr/static/ui/theme.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const near = (a, b, tol = 1e-6) => assert.ok(dist(a, b) < tol, JSON.stringify([a, b]));
// a steady capture at `pos`: samples over 400 ms, then the press
function capture(st, pos, t0, extra = {}) {
  let s = st;
  for (let k = 0; k <= 40; k++)
    s = step(s, { t: 'sample', pos, now: t0 + k * 10, tracked: true }).st;
  return step(s, { t: 'capture', now: t0 + 520, ...extra });
}

test('the tip is the ray origin advanced to the controller end by default, the fingertip (hand), the grip only when the tuning asks; fwd fine-tunes it', () => {
  const c = {
    rayPose: { origin: [0.2, 1, -0.5], dir: [0, 0, -1] },
    gripPose: { pos: [0.2, 0.95, -0.4], rot: [0, 0, 0, 1] },
  };
  // the default room.tipFwd is positive (the controller's far end is forward of the aim origin)
  const t = R.resolveTip(c);
  assert.equal(t.source, 'ray');
  near(t.pos, [0.2, 1, -0.5 - R.ROOM_TIP_FWD]);
  assert.ok(R.ROOM_TIP_FWD > 0);
  assert.equal(R.ROOM_TIP_DEFAULT.fwd, R.ROOM_TIP_FWD);
  assert.equal(R.ROOM.tipFwd, R.ROOM_TIP_FWD);
  assert.deepEqual(R.controllerTipForward([0, 1, 0], [0, 0, -1]), [0, 1, -R.ROOM_TIP_FWD]);
  const t0 = R.resolveTip(c, { grip: 0, fwd: 0 });
  near(t0.pos, [0.2, 1, -0.5]);
  assert.equal(R.resolveTip(c, { grip: 1, fwd: 0 }).source, 'grip');
  near(R.resolveTip(c, { grip: 1, fwd: 0 }).pos, [0.2, 0.95, -0.4]);
  near(R.resolveTip(c, { grip: 0, fwd: 0.05 }).pos, [0.2, 1, -0.55]);
  // a fingertip counts only for a pure hand; a controller with an emulated hand uses the ray origin
  assert.equal(
    R.resolveTip({ ...c, fingertip: { pos: [0.3, 0.9, -0.6], rot: [0, 0, 0, 1] } }).source,
    'ray',
  );
  assert.equal(
    R.resolveTip({ ...c, fingertip: { pos: [0.3, 0.9, -0.6], rot: [0, 0, 0, 1] }, pure: true })
      .source,
    'hand',
  );
  assert.equal(R.resolveTip({ gripPose: c.gripPose }).source, 'grip', 'no ray: the grip');
  assert.equal(
    R.resolveTip({ rayPose: { pos: [0, 1, 0], rot: [0, 0, 0, 1] } }).source,
    'ray',
    'a ray given as a pose',
  );
  assert.equal(R.resolveTip(null), null);
  assert.equal(ROOMTIP.grip, 0);
});

test('far placement: the point along the ray, the stick (full = fast, halfway = 1 cm ticks), the dot size, picking a marker', () => {
  const ray = { origin: [0, 1, 0], dir: [0, 0, -2] };
  near(R.farPoint(ray, 2.5), [0, 1, -2.5]);
  let st = { dist: 2, acc: 0 };
  for (let k = 0; k < 10; k++) st = R.farStick(st, -0.5, 0.06); // halfway up, 0.6 s: 5 ticks of 1 cm
  assert.ok(Math.abs(st.dist - 2.05) < 1e-9, String(st.dist));
  st = R.farStick({ dist: 2, acc: 0 }, 1, 0.5); // full down, 0.5 s: 0.5 m nearer
  assert.ok(Math.abs(st.dist - 1.5) < 1e-9, String(st.dist));
  assert.equal(R.farStick({ dist: 2, acc: 50 }, 0.1, 1).dist, 2, 'dead zone');
  assert.equal(R.farStick({ dist: 0.01, acc: 0 }, 1, 1).dist, 0);
  assert.ok(
    Math.abs(R.dotRadius(6) / 6 - R.dotRadius(3) / 3) < 1e-12,
    'the same angular size far away',
  );
  assert.equal(R.dotRadius(0.1), R.FAR.dotR, 'never under the 6 mm dot');
  const pts = [
    { i: 0, pos: [0.5, 1, -2] },
    { i: 1, pos: [0.02, 1.01, -3] },
  ];
  assert.deepEqual(R.rayPickPoint(ray, pts), { i: 1, t: 3 });
  assert.equal(R.rayPickPoint({ origin: [0, 1, 0], dir: [1, 0, 0] }, pts), null);
});

test('a held point is clamped at min 0.05 (no jump to 0.2); forward moves at max(minRate, rate * d)', () => {
  const P = { ...POINTSTICK, min: 0.05 };
  // pulled back from 0.1 m: reaches 0.05 and does not jump up to the old 0.2
  let st = { dist: 0.1, acc: 0 };
  st = R.pointStick(st, { y: 1, dt: 0.016 }, P);
  assert.ok(st.dist < 0.1 && st.dist > 0.05, String(st.dist));
  for (let k = 0; k < 40; k++) st = R.pointStick(st, { y: 1, dt: 0.05 }, P);
  assert.ok(Math.abs(st.dist - 0.05) < 1e-9, String(st.dist));
  // forward (stick up, y < 0) from 0.1 m: max(minRate, rate * d) = max(0.1, 0.6 * 0.1) = 0.1 m/s
  const v = Math.max(P.minRate, P.rate * 0.1);
  const f = R.pointStick({ dist: 0.1, acc: 0 }, { y: -1, dt: 0.25 }, P);
  assert.ok(Math.abs(f.dist - (0.1 + v * 0.25)) < 1e-6, `${f.dist} vs ${0.1 + v * 0.25}`);
  assert.equal(f.moved, true);
  // slower than full deflection: still the same rate law
  const f2 = R.pointStick({ dist: 0.5, acc: 0 }, { y: -0.6, dt: 0.5 }, P);
  const live = (0.6 - STICK.dead) / (1 - STICK.dead);
  assert.ok(
    Math.abs(f2.dist - (0.5 + live * Math.max(P.minRate, P.rate * 0.5) * 0.5)) < 1e-6,
    String(f2.dist),
  );
  // forward can pass 0.2 now: the minimum clamp is 0.05, the maximum 12
  assert.ok(R.pointStick({ dist: 0.1, acc: 0 }, { y: -1, dt: 2 }, P).dist > 0.2);
});

test('names are cleaned (control characters, 40 characters) and unique case-insensitively; old rooms count every point', () => {
  assert.equal(R.cleanName(' Mark\u0007 one\n '), 'Mark one');
  assert.equal(R.cleanName('x'.repeat(60)).length, 40);
  assert.deepEqual(R.uniqueNames(['Mark', 'mark', 'MARK', '', 'Item']), [
    'Mark',
    'mark 2',
    'MARK 3',
    'Point',
    'Item',
  ]);
  assert.deepEqual(R.useFlags([{}, {}, {}, {}]), [true, true, true, true]);
  // every point is a frame point by default, capped at useMax (8)
  assert.deepEqual(R.useFlags([{ use: true }, {}, {}, {}, { use: true }]), [
    true,
    true,
    true,
    true,
    true,
  ]);
  assert.deepEqual(R.useFlags([{ use: false }, {}, {}]), [false, true, true]);
  assert.deepEqual(R.useFlags(Array.from({ length: 10 }, () => ({}))), [
    true,
    true,
    true,
    true,
    true,
    true,
    true,
    true,
    false,
    false,
  ]);
});

test('create: four points (all frame points), the fourth made a named reference point, edit (re-place, nudge), delete, undo', () => {
  let st = initial('create', {});
  const P = [
    [0, 0.8, 0],
    [2, 1.1, 0],
    [1, 0, -1.5],
    [3, 1.5, 1],
  ];
  let r;
  P.forEach((p, k) => {
    r = capture(st, p, 1000 + k * 2000);
    st = r.st;
  });
  assert.equal(st.points.length, 4);
  assert.deepEqual(
    st.points.map((p) => p.use),
    [true, true, true, true],
    'every point is a frame point',
  );
  st = step(st, { t: 'edit-use', i: 3, use: false }).st;
  r = step(st, { t: 'name', i: 3, text: 'Mark\nD' });
  st = r.st;
  assert.equal(st.points[3].label, 'MarkD');
  // edit point 1 (arm the re-place, then the next capture re-places it)
  st = step(st, { t: 'edit-arm', i: 1 }).st;
  r = capture(st, [2.02, 1.1, 0.01], 20000);
  st = r.st;
  assert.equal(st.points.length, 4, 're-placed, not added');
  assert.ok(
    Math.abs(movedCm(st)[1] - Math.hypot(0.02, 0, 0.01) * 100) < 0.1,
    String(movedCm(st)[1]),
  );
  st = step(st, { t: 'edit-nudge', i: 1, d: [-0.02, 0, -0.01] }).st;
  assert.ok(movedCm(st)[1] < 0.05);
  // done: the frame from the use points; the save carries every point with its name and flag
  r = step(st, { t: 'done', now: 30000 });
  st = r.st;
  const save = r.fx.find((f) => f.fx === 'save');
  assert.equal(save.patch.calib.points.length, 4);
  assert.deepEqual(
    save.patch.calib.points.map((p) => p.use),
    [true, true, true, false],
  );
  assert.equal(save.patch.calib.points[3].label, 'MarkD');
  // a reference point moved far does not move the frame
  const T0 = st.result.T;
  r = step(st, { t: 'edit-place', i: 3, pos: [9, 1, 9] });
  st = r.st;
  assert.deepEqual(st.result.T, T0);
  // delete a frame point after Done: re-solved from the rest (2 frame points are still enough), then undo restores it
  r = step(st, { t: 'edit-delete', i: 2 });
  st = r.st;
  assert.equal(st.points.length, 3);
  assert.ok(r.fx.some((f) => f.fx === 'points') && r.fx.some((f) => f.fx === 'save'));
  r = step(st, { t: 'edit-undo' });
  st = r.st;
  assert.equal(st.points.length, 4);
  assert.equal(st.points[2].pos[2], -1.5);
});

test('align with a named reference point: the solve uses only the frame points; every point gets its own residual', () => {
  const room = {
    calib: {
      points: [
        { label: 'Mark A', pos: [0, 0.8, 0], use: true },
        { label: 'Mark B', pos: [2, 1.1, 0], use: true },
        { label: 'Mark C', pos: [1, 0, -1.5], use: true },
        { label: 'Mark D', pos: [3, 1.5, 1], use: false },
      ],
      created: '2030-01-05T10:00:00Z',
    },
  };
  const T = { q: [0, Math.sin(0.125), 0, Math.cos(0.125)], t: [0.5, 0, -0.25] };
  const sess = room.calib.points.map((p) => R.apply(T, p.pos));
  sess[3] = [sess[3][0] + 0.015, sess[3][1], sess[3][2]]; // the fourth mark is 1.5 cm off (it moved): it must not spoil the frame
  let st = initial('align', room),
    r;
  assert.deepEqual(st.use, [true, true, true, false]);
  // the capture of the last stored point solves by itself
  let lastFx = null;
  sess.forEach((p, k) => {
    r = capture(st, p, 1000 + k * 2000);
    st = r.st;
    lastFx = r.fx;
  });
  const res = lastFx.find((f) => f.fx === 'result');
  assert.ok(res.residualCm < 0.05, 'the frame points fit exactly: ' + res.residualCm);
  assert.ok(Math.abs(res.perCm[3] - 1.5) < 0.05, 'the fourth mark: ' + res.perCm[3]);
  // re-place the fourth mark (edit after the result, by the next trigger with it selected): its residual updates, the frame does not move
  st = step(st, { t: 'edit-arm', i: 3 }).st;
  r = capture(st, R.apply(T, [3, 1.5, 1]), 30000);
  st = r.st;
  const res2 = r.fx.find((f) => f.fx === 'result');
  assert.ok(res2 && res2.perCm[3] < 0.05, JSON.stringify(r.fx));
  assert.equal(st.points.length, 4, 're-placed, not added');
  // two frame points are enough to Done (the reference point is optional)
  let s2 = initial('align', room);
  for (let k = 0; k < 2; k++) {
    r = capture(s2, sess[k], 1000 + k * 2000);
    s2 = r.st;
  }
  assert.ok(step(s2, { t: 'done', now: 9000 }).fx.some((f) => f.fx === 'result'));
  // solveNamed directly: a reference point never enters the solve
  const sn = R.solveNamed(
    room.calib.points.map((p) => p.pos),
    sess,
    [true, true, true, false],
  );
  assert.deepEqual(sn.used, [0, 1, 2]);
});

// the page now wraps a long help line over two rows: the text of a page is its rows joined
const textOf = (spec) => spec.rows.map((r) => r.text).join(' ');

test('no two Room page button rectangles overlap, with and without the confirm row (debug entries shown)', () => {
  XT.debugUi.set(true);
  try {
    roomPageButtons();
  } finally {
    XT.debugUi.set(false);
  }
});

test('the Objects / Persistence test / Points entries are debug-only, the rest of the page stays', () => {
  const room = {
    name: 'Room A',
    calib: {
      points: [
        { label: 'A', pos: [0, 0, 0], use: true },
        { label: 'B', pos: [1, 0, 0], use: true },
      ],
    },
  };
  const args = {
    room,
    st: { code: 'calibrated', colour: '#4aa3ff', text: 'ok' },
    w: { active: false },
    pin: { chats: false, groups: false, ui: false },
    kinds: [],
  };
  const off = roomPageSpec(args).buttons.map((b) => b.id);
  XT.debugUi.set(true);
  const on = roomPageSpec(args).buttons.map((b) => b.id);
  XT.debugUi.set(false);
  for (const id of ['page-objects', 'page-test', 'page-points']) {
    assert.ok(!off.includes(id), id + ' hidden');
    assert.ok(on.includes(id), id + ' shown');
  }
  // the rare rows are ordinary rows after Modes; no More disclosure
  for (const id of [
    'room-align',
    'room-check',
    'room-pin-chats',
    'room-pin-groups',
    'room-hand',
    'room-pin-ui',
    'close',
    'help',
  ])
    assert.ok(off.includes(id), id);
  for (const id of ['room-recal', 'room-unpin', 'room-manual-clear', 'room-reset', 'page-presets'])
    assert.ok(off.includes(id), id);
  assert.ok(!off.includes('room-more'), 'no room-more disclosure');
});

function roomPageButtons() {
  const room = {
    name: 'Room A',
    manual: null,
    calib: {
      points: [
        { label: 'A', pos: [0, 0, 0], use: true },
        { label: 'B', pos: [1, 0, 0], use: true },
      ],
    },
  };
  const st = { code: 'calibrated', colour: '#4aa3ff', text: '◎ calibrated 5.5 cm' };
  const baseData = {
    room,
    st,
    w: { active: false },
    pin: { chats: true, groups: true, ui: true, set: true },
    hasPlaces: true,
    lock: false,
    kinds: [],
  };
  for (const resetConfirm of [false, true]) {
    const spec = roomPageSpec({ ...baseData, resetConfirm });
    const btns = spec.buttons;
    for (let i = 0; i < btns.length; i++) {
      const a = btns[i];
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 1024, 'inside the panel: ' + a.id);
      for (let j = i + 1; j < btns.length; j++) {
        const b = btns[j];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        assert.equal(overlap, false, `${a.id} overlaps ${b.id} (resetConfirm ${resetConfirm})`);
      }
    }
    const ids = new Set(btns.map((b) => b.id));
    if (resetConfirm) {
      for (const id of ['reset-menu', 'reset-chats', 'reset-groups', 'reset-all', 'reset-cancel'])
        assert.ok(ids.has(id), id); // a Reset confirm opens More by itself
    } else {
      for (const id of ['room-pin-ui', 'room-recal', 'room-reset', 'page-presets', 'page-points'])
        assert.ok(ids.has(id), id);
      assert.equal(ids.has('reset-all'), false);
      assert.equal(ids.has('room-more'), false);
    }
    // the help row on a calibrated room, the saved-places hint while unaligned / needs-check
    if (!resetConfirm)
      assert.ok(
        textOf(spec).includes(
          'Room looks off? Align room, touch the points in order, Done, Accept.',
        ),
      );
    assert.ok(!textOf(spec).includes('Align the room to see them where you left them'));
    const unaligned = roomPageSpec({
      ...baseData,
      st: { code: 'unaligned', colour: '#8b93a3', text: '○ not aligned' },
    });
    assert.ok(textOf(unaligned).includes('Align the room to see them where you left them'));
    const needsCheck = roomPageSpec({
      ...baseData,
      st: { code: 'needs-check', colour: '#ffb020', text: '! check' },
    });
    assert.ok(textOf(needsCheck).includes('Align the room to see them where you left them'));
    const noPlaces = roomPageSpec({
      ...baseData,
      hasPlaces: false,
      st: { code: 'unaligned', colour: '#8b93a3', text: '○ not aligned' },
    });
    assert.ok(!textOf(noPlaces).includes('Align the room to see them where you left them'));
  }
  // the wizard page also has no overlapping buttons (create and align)
  const wCreate = {
    active: true,
    mode: 'create',
    count: 0,
    labels: ['Desk corner', 'Door frame'],
    nextType: 0,
    nextLabel: '',
  };
  const wAlign = {
    active: true,
    mode: 'align',
    count: 2,
    total: 4,
    next: { n: 3, name: 'C' },
    result: { residualCm: 5.5, quality: 'good', per: [] },
  };
  for (const w of [wCreate, wAlign]) {
    const spec = roomPageSpec({ ...baseData, w, resetConfirm: true });
    assert.ok(!spec.buttons.some((b) => b.id.startsWith('reset-')));
    assert.ok(!textOf(spec).includes('Room looks off'));
    for (let i = 0; i < spec.buttons.length; i++) {
      for (let j = i + 1; j < spec.buttons.length; j++) {
        const a = spec.buttons[i],
          b = spec.buttons[j];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        assert.equal(overlap, false, `${a.id} overlaps ${b.id}`);
      }
    }
  }
}
