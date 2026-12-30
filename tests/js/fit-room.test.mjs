// The room UI pages fit their panels (real glyph-table measure): every case of the room modules' FIT_CASES, and the
// state-machine cases that need more than one spec: every page of the paged lists, any number of kinds, the Debug switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, checkCase } from './fitkit.mjs';
import { audit as UI_audit } from '../../src/orberad_xr/static/ui/audit.js';
import { layout } from '../../src/orberad_xr/static/ui/ui.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import * as M0 from '../../src/orberad_xr/static/rooms/menu.js';
import * as M1 from '../../src/orberad_xr/static/rooms/menuroom.js';
import * as M2 from '../../src/orberad_xr/static/rooms/menuwiz.js';
import * as M3 from '../../src/orberad_xr/static/rooms/menupoints.js';
import * as M4 from '../../src/orberad_xr/static/rooms/menuobjects.js';
import * as M5 from '../../src/orberad_xr/static/rooms/menufit.js';
const M = Object.assign({}, M0, M1, M2, M3, M4, M5);
import * as H from '../../src/orberad_xr/static/rooms/handctl.js';
import * as A from '../../src/orberad_xr/static/rooms/approx.js';

const audit = (spec, kind, H_) =>
  UI_audit(layout(spec, { W: 1024, H: H_, kind, measure }), { W: 1024, H: H_, kind });
const H_ROOM = 1050;
const ids = (spec) => spec.buttons.map((b) => b.id);

test('every FIT_CASE of the room modules gives no problems (menu, hand hint, approximate alignment)', () => {
  for (const [name, mod] of [
    ['menu', M],
    ['hint', H],
    ['approx', A],
  ]) {
    assert.ok(mod.FIT_CASES.length >= 2, name);
    for (const c of mod.FIT_CASES) assert.deepEqual(checkCase(c), [], name + '/' + c.id);
  }
  assert.ok(M.FIT_CASES.length >= 20, 'the room pages have their worst cases');
});

test('a list page pages through every row exactly once and every page fits (points, objects, persistence test)', () => {
  const OBJ = Array.from({ length: 12 }, (_, i) => ({
    id: 'o' + i,
    n: i + 1,
    kind: 'pillar',
    ref: true,
  }));
  const PTS = Array.from({ length: 12 }, (_, i) => ({ i, label: 'Point number ' + i, use: true }));
  const pages = {
    objects: (n) => M.objectsPageSpec({ room: { name: 'R', objects: OBJ }, pageNo: n, measure }),
    test: (n) =>
      M.testPageSpec({
        room: { name: 'R', objects: OBJ },
        di: { restart: 'page', rows: [] },
        pageNo: n,
        measure,
      }),
    points: (n) =>
      M.pointsPageSpec({
        info: { points: PTS, sel: 0, wizard: true, draft: 'x', labels: ['a', 'b'], recent: ['c'] },
        pageNo: n,
        measure,
      }),
  };
  const rowId = { objects: /^obj-del-/, test: /^test-remark-/, points: /^pt-sel-/ };
  for (const [name, build] of Object.entries(pages)) {
    const first = build(0),
      total = first.pageInfo.pages;
    assert.ok(total >= 2 && total <= 12, name + ' pages: ' + total);
    const seen = [];
    for (let p = 0; p < total; p++) {
      const spec = build(p);
      assert.equal(spec.pageInfo.page, p, name);
      assert.deepEqual(audit(spec, 'room', H_ROOM), [], name + ' page ' + p);
      seen.push(...ids(spec).filter((id) => rowId[name].test(id)));
      const pager = spec.buttons.filter((b) => /-(prev|next)$/.test(b.id));
      assert.equal(pager.length, 2, name + ' has the pager');
      const [prev, next] = [
        pager.find((b) => /-prev$/.test(b.id)),
        pager.find((b) => /-next$/.test(b.id)),
      ];
      assert.equal(!!prev.disabled, p === 0, name + ' prev at ' + p);
      assert.equal(!!next.disabled, p === total - 1, name + ' next at ' + p);
    }
    assert.equal(new Set(seen).size, 12, name + ': every row is on some page');
    assert.equal(seen.length, 12, name + ': no row twice');
    assert.equal(build(99).pageInfo.page, total - 1, name + ': a page past the end is clamped');
  }
});

test('a list that fits has no pager (no new buttons for a short list)', () => {
  const spec = M.objectsPageSpec({
    room: { name: 'R', objects: [{ id: 'a', n: 1, kind: 'cube' }] },
    measure,
  });
  assert.equal(spec.pageInfo.pages, 1);
  assert.ok(!ids(spec).some((id) => /-(prev|next)$/.test(id)));
});

test('the Points page shows the page of the selected point when no page is asked for', () => {
  const PTS = Array.from({ length: 12 }, (_, i) => ({ i, label: 'P' + i }));
  const spec = M.pointsPageSpec({ info: { points: PTS, sel: 11 }, measure });
  assert.ok(ids(spec).includes('pt-sel-11'));
  assert.equal(spec.pageInfo.page, spec.pageInfo.pages - 1);
});

test('the kinds row wraps for any number of kinds and never leaves the panel', () => {
  for (const n of [1, 3, 5, 6]) {
    const kinds = Array.from({ length: n }, (_, i) => ({
      kind: 'k' + i,
      button: 'kind-k' + i,
      text: 'Kind number ' + i + ' ›',
      mode: null,
    }));
    const spec = M.roomPageSpec({
      room: { name: 'R' },
      st: { code: 'unaligned', text: 'x' },
      kinds,
      measure,
    });
    assert.deepEqual(audit(spec, 'room', H_ROOM), [], n + ' kinds');
    assert.equal(ids(spec).filter((id) => id.startsWith('kind-')).length, n);
  }
});

test('the Debug switch hides the debug-only entries and nothing else (Room page, no-room page); every id still exists when on', () => {
  const args = { room: { name: 'R' }, st: { code: 'unaligned', text: 'x' }, kinds: [] };
  T.debugUi.set(false);
  const off = ids(M.roomPageSpec(args)),
    nOff = ids(M.noRoomSpec({ kinds: [], measure }));
  T.debugUi.set(true);
  const on = ids(M.roomPageSpec(args)),
    nOn = ids(M.noRoomSpec({ kinds: [], measure }));
  T.debugUi.set(false);
  assert.deepEqual(on.filter((id) => !off.includes(id)).sort(), [
    'page-objects',
    'page-points',
    'page-test',
  ]);
  assert.deepEqual(
    off.filter((id) => !on.includes(id)),
    [],
  );
  const extra = nOn.filter((id) => !nOff.includes(id));
  assert.deepEqual(extra.sort(), [
    'noroom-obj-axes',
    'noroom-obj-cube',
    'noroom-obj-grid',
    'noroom-obj-pillar',
    'noroom-obj-pin',
    'noroom-obj-ruler',
    'noroom-test',
  ]);
  for (const id of ['noroom-new', 'close']) assert.ok(nOff.includes(id), id);
});

test('every button id of the old pages is still there (no interaction change)', () => {
  const room = {
    name: 'R',
    manual: { a: 1 },
    objects: [{ id: 'a', n: 1, kind: 'cube', ref: true }],
    calib: { points: [{}, {}] },
  };
  T.debugUi.set(true);
  try {
    const room1 = ids(
      M.roomPageSpec({
        room,
        st: { code: 'calibrated', text: 'x' },
        hasPlaces: true,
        resetConfirm: false,
        kinds: [{ button: 'kind-fan', text: 'Fan ›' }],
        measure,
      }),
    );
    for (const id of [
      'room-align',
      'room-check',
      'room-recal',
      'room-pin-chats',
      'room-pin-groups',
      'room-unpin',
      'page-objects',
      'page-test',
      'page-points',
      'close',
      'room-hand',
      'room-manual-clear',
      'room-pin-ui',
      'room-reset',
      'page-presets',
      'kind-fan',
    ])
      assert.ok(room1.includes(id), id);
    const armed = ids(
      M.roomPageSpec({ room, st: { code: 'calibrated', text: 'x' }, resetConfirm: true, measure }),
    );
    for (const id of ['reset-menu', 'reset-chats', 'reset-groups', 'reset-all', 'reset-cancel'])
      assert.ok(armed.includes(id), id);
    const w = ids(
      M.roomPageSpec({
        room,
        st: { code: 'calibrated', text: 'x' },
        w: {
          active: true,
          mode: 'align',
          count: 3,
          total: 4,
          result: { residualCm: 1, quality: 'good' },
          far: {},
        },
        measure,
      }),
    );
    for (const id of [
      'wiz-undo',
      'wiz-done',
      'wiz-accept',
      'wiz-redo',
      'wiz-cancel',
      'page-points',
      'wiz-far',
    ])
      assert.ok(w.includes(id), id);
    const obj = ids(M.objectsPageSpec({ room, measure }));
    for (const id of [
      'obj-cube',
      'obj-pin',
      'obj-tip',
      'obj-snap',
      'obj-clear',
      'obj-ref-a',
      'obj-del-a',
      'page-room',
      'page-test',
    ])
      // (close: the old footer button, now only dispatches)
      assert.ok(obj.includes(id), id);
    const test = ids(M.testPageSpec({ room, measure }));
    for (const id of [
      'test-restart-page',
      'test-restart-other',
      'test-remark-a',
      'test-send',
      'page-room',
      'page-objects',
    ])
      assert.ok(test.includes(id), id);
    assert.deepEqual(ids(M.handPageSpec({ measure })).sort(), [
      'hand-cancel',
      'hand-done',
      'hand-reset',
      'page-room',
    ]);
    assert.deepEqual(ids(H.hintSpec({ measure })), ['hint-hand', 'hint-points', 'hint-dismiss']);
    assert.deepEqual(ids(H.hintSpec({ ro: true, measure })), ['hint-points', 'hint-dismiss']);
    assert.deepEqual(ids(A.approxSpec({ measure })).sort(), ['approx-no', 'approx-yes']); // (the primary Yes sits at the right)
  } finally {
    T.debugUi.set(false);
  }
});

test('controls are never shorter than 4 cm (TARGET_CM): the Points select buttons are no longer 32 units', () => {
  const spec = M.pointsPageSpec({
    info: {
      points: [
        { i: 0, label: 'A' },
        { i: 1, label: 'B' },
      ],
      sel: 0,
      wizard: true,
    },
    measure,
  });
  for (const b of spec.buttons) assert.ok(b.h >= T.ctrlMin('room'), `${b.id} ${b.h}`);
});

test('the hint and the approximate-alignment prompt keep their panel size and buttons inside', () => {
  const hint = H.hintSpec({ measure });
  for (const b of hint.buttons) assert.ok(b.x >= 0 && b.x + b.w <= 1024 && b.y + b.h <= 273, b.id);
  const ap = A.approxSpec({ info: { rest: 3, warn: true, mismatchCm: 12.6 }, measure });
  for (const b of ap.buttons) assert.ok(b.x >= 0 && b.x + b.w <= 1024 && b.y + b.h <= 330, b.id);
  assert.match(ap.sub, /differ by 13 cm/);
});

// ---- Confirm button, Preset row, Presets page ----------------------------------------------------------
const PINFO = (n) => ({
  list: [
    { id: 'default', name: 'Default', n: 4, isDefault: true, points: [] },
    {
      id: 'p1',
      name: 'Two',
      n,
      isDefault: false,
      points: Array.from({ length: n }, (_, k) => ({ label: 'P' + k })),
    },
  ],
  sel: 'p1',
  active: 'default',
  canCapture: true,
  confirmDelete: false,
});

test("the Presets page keeps every id and pages the selected preset's points (each point delete is reachable)", () => {
  const first = M.presetsPageSpec({
    room: { name: 'R' },
    st: { text: 'x' },
    info: PINFO(8),
    measure,
  });
  for (const id of [
    'preset-sel-default',
    'preset-sel-p1',
    'preset-use',
    'preset-align',
    'preset-new',
    'preset-add',
    'preset-recap',
    'preset-rename',
    'preset-delete',
    'page-room',
  ])
    assert.ok(ids(first).includes(id), id);
  const total = first.pageInfo.pages;
  assert.ok(total >= 2 && total <= 8, 'pages ' + total);
  const seen = new Set();
  for (let p = 0; p < total; p++) {
    const spec = M.presetsPageSpec({
      room: { name: 'R' },
      st: { text: 'x' },
      info: PINFO(8),
      pageNo: p,
      measure,
    });
    assert.deepEqual(audit(spec, 'room', H_ROOM), [], 'page ' + p);
    ids(spec)
      .filter((id) => id.startsWith('preset-pt-del-'))
      .forEach((id) => seen.add(id));
  }
  assert.equal(seen.size, 8);
  const short = M.presetsPageSpec({
    room: { name: 'R' },
    st: { text: 'x' },
    info: PINFO(3),
    measure,
  });
  assert.ok(!ids(short).some((id) => /preset-pt-(prev|next)/.test(id)) || short.pageInfo.pages > 1);
  // the state of the buttons follows the info: the default cannot be renamed, deleted or extended; an armed delete says so
  const def = M.presetsPageSpec({ info: { ...PINFO(3), sel: 'default' }, measure });
  for (const id of ['preset-rename', 'preset-delete', 'preset-add', 'preset-recap'])
    assert.ok(def.buttons.find((b) => b.id === id).disabled, id);
  const armed = M.presetsPageSpec({ info: { ...PINFO(3), confirmDelete: true }, measure });
  assert.equal(armed.buttons.find((b) => b.id === 'preset-delete').label, 'Delete?'); // the armed look (danger, the confirm word)
  assert.equal(armed.buttons.find((b) => b.id === 'preset-delete').armed, true);
  // two points are the least a preset keeps: no point can be deleted below that
  assert.ok(
    M.presetsPageSpec({ info: PINFO(2), measure })
      .buttons.filter((b) => b.id.startsWith('preset-pt-del-'))
      .every((b) => b.disabled),
  );
});

test('the wizard: the primary Confirm button, the Preset row, and the Presets entry on the Room page', () => {
  const room = { name: 'R', presets: [{ id: 'p0', name: 'Two' }], calib: { points: [{}, {}] } };
  const w = {
    active: true,
    mode: 'align',
    count: 2,
    total: 4,
    approx: { phase: 'on', left: 2, cur: 2, curLabel: 'Mark D', curMoved: true },
  };
  const spec = M.roomPageSpec({ room, st: { code: 'unaligned', text: 'x' }, w, measure });
  const conf = spec.buttons.find((b) => b.id === 'wiz-approx-confirm');
  assert.equal(conf.label, 'Confirm Mark D');
  assert.equal(conf.style, 'primary');
  assert.ok(spec.buttons.some((b) => b.id === 'wiz-preset' && /^Preset: /.test(b.label)));
  assert.equal(
    M.roomPageSpec({
      room,
      st: { code: 'unaligned', text: 'x' },
      w: { ...w, approx: { ...w.approx, curMoved: false } },
      measure,
    }).buttons.find((b) => b.id === 'wiz-approx-confirm').label,
    'Confirm Mark D (as predicted)',
  );
  assert.ok(
    !M.roomPageSpec({
      room,
      st: { text: 'x' },
      w: { ...w, approx: { phase: 'on', left: 0 } },
      measure,
    }).buttons.some((b) => b.id === 'wiz-approx-confirm'),
  );
  assert.ok(
    !M.roomPageSpec({ room: { name: 'R' }, st: { text: 'x' }, w, measure }).buttons.some(
      (b) => b.id === 'wiz-preset',
    ),
  );
  const roomIds = ids(M.roomPageSpec({ room: { name: 'R' }, st: { text: 'x' }, measure }));
  assert.ok(
    roomIds.includes('page-presets') &&
      roomIds.includes('room-recal') &&
      !roomIds.includes('room-more'),
  );
  const cap = M.roomPageSpec({
    room,
    st: { text: 'x' },
    w: { active: true, mode: 'create', count: 3, presetCap: true, presetName: 'Two', labels: [] },
    measure,
  });
  assert.ok(
    cap.rows
      .map((r) => r.text)
      .join(' ')
      .includes('Preset "Two" points: touch each one, then Done (3 of 8)'),
  );
});

test('obj-debug on the Objects and Test pages, label follows the flag, disabled with no objects', async () => {
  const M = await import('../../src/orberad_xr/static/rooms/menuobjects.js');
  const ids = (spec) => [].concat(...(spec.buttons || []).map((b) => b.id));
  const find = (spec, id) => (spec.buttons || []).find((b) => b.id === id);
  const objs = [{ id: 'o1', n: 1, kind: 'cube', ref: true }];
  const o = M.objectsPageSpec({ room: { name: 'R', objects: objs }, debugShown: true });
  // the debug objects are a real switch (on = shown), no ': on / off' label
  assert.equal(find(o, 'obj-debug').widget, 'switch');
  assert.equal(find(o, 'obj-debug').on, true);
  const h = M.testPageSpec({ room: { name: 'R', objects: objs }, debugShown: false });
  assert.equal(find(h, 'obj-debug').on, false);
  assert.equal(
    find(M.objectsPageSpec({ room: { name: 'R', objects: [] } }), 'obj-debug'),
    undefined,
  );
});
