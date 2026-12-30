// The room pages use the widget library: real switches, a quality gauge, tappable rows, one primary per page,
// icon buttons with tips, no ': on / : off' or 'Select' labels, More / Reset states, the help page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { measure } from './fitkit.mjs';
import { fit } from '../../src/orberad_xr/static/ui/audit.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import * as Q from '../../src/orberad_xr/static/kernel/quality.js';
import { roomPageSpec, roomHelpSpec } from '../../src/orberad_xr/static/rooms/menuroom.js';
import { pointsPageSpec } from '../../src/orberad_xr/static/rooms/menuwiz.js';
import { presetsPageSpec, handPageSpec } from '../../src/orberad_xr/static/rooms/menupoints.js';
import {
  objectsPageSpec,
  testPageSpec,
  noRoomSpec,
  RESTARTS,
} from '../../src/orberad_xr/static/rooms/menuobjects.js';
import * as A from '../../src/orberad_xr/static/rooms/approx.js';

const ROOM = {
  name: 'Room A',
  manual: { x: 1 },
  aligned: { residual_cm: 4 },
  objects: [{ id: 'a', n: 1, kind: 'cube', ref: true }],
  calib: { points: [{ label: 'A' }, { label: 'B' }] },
};
const ST = { code: 'calibrated', colour: '#4aa3ff', text: '◎ calibrated 4.0 cm' };
const find = (spec, id) => spec.buttons.find((b) => b.id === id);
const ids = (spec) => spec.buttons.map((b) => b.id);
const PTS = Array.from({ length: 4 }, (_, i) => ({
  i,
  label: 'P' + i,
  use: i % 2 === 0,
  moved: 1.2,
  resid: i * 15,
}));
const PINFO = {
  list: [
    { id: 'default', name: 'Default', n: 4, isDefault: true, points: [] },
    {
      id: 'p1',
      name: 'Two',
      n: 4,
      points: [{ label: 'a' }, { label: 'b' }, { label: 'c' }, { label: 'd' }],
    },
  ],
  sel: 'p1',
  active: 'default',
  canCapture: true,
};
function allSpecs() {
  T.debugUi.set(true);
  const kinds = [
    { kind: 'fan', button: 'kind-fan', text: 'Fan ›', mode: null },
    { kind: 'pot', button: 'kind-pot', text: 'Garden mode', mode: 'garden', active: true },
  ];
  const out = [
    roomPageSpec({ room: ROOM, st: ST, kinds, measure }),
    roomPageSpec({ room: ROOM, st: ST, resetConfirm: true, measure }),
    roomPageSpec({ room: { name: 'x' }, st: { code: 'uncalibrated', text: 'x' }, measure }),
    roomPageSpec({ room: ROOM, st: ST, kinds, modeOn: 'fern', measure }),
    roomPageSpec({ room: ROOM, st: ST, kinds, modeOn: 'garden', measure }),
    roomPageSpec({
      room: ROOM,
      st: ST,
      w: {
        active: true,
        mode: 'align',
        count: 4,
        total: 4,
        result: { residualCm: 12, quality: 'poor', per: [] },
        acceptArmed: true,
        far: { on: true, dist: 0.4 },
      },
      measure,
    }),
    roomPageSpec({
      room: ROOM,
      st: ST,
      w: { active: true, mode: 'create', count: 0, labels: ['a', 'b'], nextType: 1 },
      measure,
    }),
    pointsPageSpec({
      info: {
        points: PTS,
        sel: 1,
        wizard: true,
        mode: 'align',
        labels: ['a'],
        recent: ['b'],
        draft: 'x',
        undo: true,
      },
      measure,
    }),
    pointsPageSpec({ info: { points: PTS }, measure }),
    presetsPageSpec({ room: ROOM, st: ST, info: PINFO, measure }),
    handPageSpec({ room: ROOM, st: ST, measure }),
    objectsPageSpec({ room: ROOM, st: ST, measure }),
    testPageSpec({ room: ROOM, di: { restart: 'page', rows: [] }, measure }),
    noRoomSpec({ kinds, measure }),
    roomHelpSpec({ room: ROOM, st: ST, measure }),
    A.approxSpec({ info: { rest: 3 }, measure }),
  ];
  T.debugUi.set(false);
  return out;
}

test('gauge: good / ok / poor with the tone and an icon, fuller is better, unknown is idle', () => {
  const g = (r) => Q.gauge(r);
  assert.deepEqual(
    [g(0).tone, g(8).tone, g(8.1).tone, g(20).tone, g(20.1).tone],
    ['ok', 'ok', 'warn', 'warn', 'err'],
  );
  assert.deepEqual([g(2).word, g(12).word, g(40).word], ['good', 'ok', 'poor']);
  assert.deepEqual([g(2).sym, g(12).sym, g(40).sym], ['check', 'minus', 'warn']); // never colour alone
  const fr = [0, 4, 8, 12, 20, 30, 80].map((r) => g(r).frac);
  for (let i = 1; i < fr.length; i++) assert.ok(fr[i] <= fr[i - 1], 'monotone ' + fr.join(','));
  assert.ok(fr[0] === 1 && fr.at(-1) >= 0.08 && fr.at(-1) <= 0.4);
  for (const bad of [null, undefined, '', NaN, -1, 'x'])
    assert.deepEqual([g(bad).known, g(bad).tone, g(bad).frac], [false, 'idle', 0]);
  assert.equal(g(1.234).cm, 1.2);
  assert.ok(T.TONE[g(5).tone] && T.ICONS[g(5).sym], 'the tone and icon exist in the theme');
  // the thresholds are the room's own (quality.ROOMQ), also when another table is passed
  assert.equal(Q.gauge(5, { goodCm: 4, okCm: 10 }).word, 'ok');
});

test('the Room page: alignment gauge, real switches for the pins, mode buttons with the selected look, header ? and ×', () => {
  const spec = roomPageSpec({
    room: ROOM,
    st: ST,
    pin: { chats: true, groups: false, ui: true },
    kinds: [
      { kind: 'pot', button: 'kind-pot', text: 'Garden mode', mode: 'garden', active: true },
      { kind: 'fan', button: 'kind-fan', text: 'Fan ›', mode: null },
    ],
    measure,
  });
  const q = find(spec, 'room-quality');
  assert.equal(q.widget, 'navrow');
  assert.match(JSON.stringify(spec), /4 cm residual/);
  assert.match(JSON.stringify(spec), /good/, 'the quality word is drawn');
  for (const id of ['room-pin-chats', 'room-pin-groups', 'room-pin-ui'])
    assert.equal(find(spec, id).widget, 'switch', id);
  assert.deepEqual(
    ['room-pin-chats', 'room-pin-groups', 'room-pin-ui'].map((id) => find(spec, id).on),
    [true, false, true],
  );
  assert.equal(find(spec, 'kind-pot').style, 'sel');
  assert.equal(find(spec, 'kind-fan').style, 'plain');
  assert.equal(
    find(spec, 'kind-pot').label,
    'Garden',
    'the display label drops " mode" and the chevron',
  );
  assert.equal(find(spec, 'room-align').style, 'primary');
  assert.deepEqual(
    ['help', 'close'].map((id) => find(spec, id).widget),
    ['icon', 'icon'],
  );
  assert.ok(
    find(spec, 'help').x > find(spec, 'room-align').x,
    'the header buttons are at the right end',
  );
  // the rare rows are ordinary rows after Modes (no More disclosure)
  assert.equal(find(spec, 'room-more'), undefined);
  for (const id of ['room-recal', 'room-manual-clear', 'room-unpin', 'room-reset', 'page-presets'])
    assert.ok(find(spec, id), id);
  assert.equal(find(spec, 'room-manual-clear').disabled, undefined);
  assert.equal(
    find(roomPageSpec({ room: { ...ROOM, manual: null }, st: ST, measure }), 'room-manual-clear')
      .disabled,
    true,
  );
  // a locking mode on: every control is disabled except its own mode button, and a muted line says how to leave
  const fernKinds = [
    {
      kind: 'fern',
      button: 'kind-fern',
      text: 'Fern care mode',
      mode: 'fern',
      active: true,
    },
    { kind: 'pot', button: 'kind-pot', text: 'Garden mode', mode: 'garden', active: false },
  ];
  const fern = roomPageSpec({
    room: ROOM,
    st: ST,
    kinds: fernKinds,
    modeOn: 'fern',
    modeLock: true,
    modeNote: 'Fern care mode is on: press it again to leave',
    measure,
  });
  assert.equal(find(fern, 'kind-fern').style, 'sel');
  assert.equal(find(fern, 'kind-fern').disabled, undefined);
  assert.equal(find(fern, 'kind-pot').disabled, true);
  for (const id of [
    'room-align',
    'room-check',
    'room-hand',
    'room-recal',
    'room-reset',
    'page-presets',
  ])
    assert.equal(find(fern, id).disabled, true, id);
  // no "press it again" line; Leave mode is there in a locking mode too, enabled, in the same row
  assert.doesNotMatch(fern.rows.map((r) => r.text).join(' '), /press it again to leave/);
  assert.equal(find(fern, 'room-mode-leave').label, 'Leave mode');
  assert.notEqual(find(fern, 'room-mode-leave').disabled, true);
  // any other active mode shows a Leave mode button next to the mode row
  const potKinds = [
    { kind: 'pot', button: 'kind-pot', text: 'Garden mode', mode: 'garden', active: true },
    { kind: 'fan', button: 'kind-fan', text: 'Fan ›', mode: null },
  ];
  const pots = roomPageSpec({ room: ROOM, st: ST, kinds: potKinds, modeOn: 'garden', measure });
  assert.equal(find(pots, 'room-mode-leave').label, 'Leave mode');
  assert.equal(find(pots, 'room-mode-leave').sym, 'close');
});

test('Reset places: the confirm swaps in its rows and Reset all is the armed (danger) look', () => {
  const spec = roomPageSpec({ room: ROOM, st: ST, resetConfirm: true, measure });
  assert.equal(find(spec, 'room-more'), undefined);
  assert.ok(find(spec, 'room-recal'), 'the first rare row stays');
  for (const id of ['reset-menu', 'reset-chats', 'reset-groups', 'reset-all', 'reset-cancel'])
    assert.ok(find(spec, id), id);
  assert.equal(find(spec, 'reset-all').style, 'danger');
  assert.equal(find(spec, 'reset-all').armed, true);
  assert.equal(find(spec, 'reset-cancel').widget, 'icon');
  assert.ok(!find(spec, 'room-reset'), 'the Reset places button gives way to its confirm');
});

test('an uncalibrated room: a "Not calibrated" gauge and the one primary action, full width', () => {
  const spec = roomPageSpec({
    room: { name: 'x' },
    st: { code: 'uncalibrated', text: 'x' },
    measure,
  });
  assert.equal(find(spec, 'room-align').label, 'Calibrate room');
  assert.equal(find(spec, 'room-align').style, 'primary');
  assert.ok(find(spec, 'room-align').w >= 400);
  assert.match(JSON.stringify(spec), /Not calibrated/);
  assert.ok(!find(spec, 'room-check') && !find(spec, 'room-hand'));
});

test('the wizard: step dots, label chips, From afar switch, Accept armed (poor), one primary at a time', () => {
  const w = { active: true, mode: 'align', count: 2, total: 4 };
  const base = roomPageSpec({ room: ROOM, st: ST, w, measure });
  assert.ok(
    base.buttons.some((b) => b.widget === 'steps' && b.n === 4 && b.done === 2 && b.current === 2),
  );
  assert.equal(find(base, 'wiz-far').widget, 'switch');
  assert.equal(find(base, 'wiz-undo').widget, 'icon');
  assert.equal(find(base, 'wiz-cancel').widget, 'icon', 'Cancel is the header ×');
  assert.equal(find(base, 'wiz-done').style, 'primary');
  assert.equal(
    find(base, 'close'),
    undefined,
    'Close is no longer in the wizard (the press still works)',
  );
  const res = { ...w, count: 4, result: { residualCm: 12.3, quality: 'poor', per: [] } };
  const poor = roomPageSpec({ room: ROOM, st: ST, w: res, measure });
  assert.equal(find(poor, 'wiz-accept').style, 'primary');
  assert.equal(find(poor, 'wiz-quality').widget, 'navrow');
  assert.match(JSON.stringify(poor), /12\.3 cm/);
  assert.notEqual(find(poor, 'wiz-done').style, 'primary');
  const armed = roomPageSpec({ room: ROOM, st: ST, w: { ...res, acceptArmed: true }, measure });
  assert.deepEqual(
    [
      find(armed, 'wiz-accept').style,
      find(armed, 'wiz-accept').label,
      find(armed, 'wiz-accept').armed,
    ],
    ['danger', 'Accept again', true],
  );
  const create = roomPageSpec({
    room: ROOM,
    st: ST,
    w: { active: true, labels: ['Mark A', 'Mark B'], nextType: 1, count: 0 },
    measure,
  });
  assert.deepEqual(
    [0, 1].map((i) => find(create, 'wiz-label-' + i).widget),
    ['chip', 'chip'],
  );
  assert.deepEqual(
    [0, 1].map((i) => find(create, 'wiz-label-' + i).on),
    [false, true],
  );
  assert.match(create.rows.map((r) => r.text).join(' '), /fixed corners/);
  assert.match(create.rows.map((r) => r.text).join(' '), /white dot/);
});

test('the Points page: tappable rows (pt-sel is the row), the editor card for the selected one, a nudge pad, no Select buttons', () => {
  const spec = pointsPageSpec({
    info: {
      points: PTS,
      sel: 1,
      wizard: true,
      mode: 'align',
      labels: ['a'],
      recent: ['b'],
      draft: 'x',
      undo: true,
      far: { on: true, dist: 0.5 },
    },
    measure,
  });
  assert.deepEqual(
    [spec.pageInfo.per, spec.pageInfo.total],
    [2, 4],
    'two rows per page with the editor open',
  );
  for (let i = 0; i < 2; i++) assert.equal(find(spec, 'pt-sel-' + i).widget, 'row', 'pt-sel-' + i);
  assert.equal(find(spec, 'pt-sel-1').on, true);
  assert.equal(find(spec, 'pt-sel-1-pill').tone, 'warn', 'the residual is a coloured pill');
  assert.equal(find(spec, 'pt-sel-0-pill').tone, 'ok');
  for (const a of ['x', 'y', 'z'])
    for (const d of ['+', '-']) assert.equal(find(spec, `pt-nudge-${a}${d}`).widget, 'icon');
  assert.equal(find(spec, 'pt-name-type').widget, 'field');
  assert.equal(find(spec, 'pt-use').widget, 'switch');
  assert.equal(find(spec, 'pt-use').on, false); // point 1 is a reference point
  assert.equal(find(spec, 'pt-back').widget, 'icon');
  assert.equal(find(spec, 'pt-far').widget, 'chip');
  assert.equal(find(spec, 'pt-far').on, true);
  // trailing buttons are before the row they sit on (first-match hit testing gives them priority)
  const none = pointsPageSpec({ info: { points: PTS, wizard: true }, measure });
  assert.ok(
    !ids(none).some((id) => /^pt-(nudge|name|use|del|goto|replace)/.test(id)),
    'nothing selected: no disabled editor',
  );
  assert.ok(none.rows.some((r) => /Tap a point to edit it/.test(r.text)));
  assert.ok(
    !ids(pointsPageSpec({ info: { points: PTS, sel: 0, wizard: false }, measure })).some((id) =>
      /^pt-nudge|^pt-replace/.test(id),
    ),
    'no nudge pad or re-place outside the wizard',
  );
});

test('Presets: rows with an in-use pill, the delete is the armed look when pressed once', () => {
  const spec = presetsPageSpec({ room: ROOM, st: ST, info: PINFO, measure });
  assert.equal(find(spec, 'preset-sel-p1').widget, 'row');
  assert.equal(find(spec, 'preset-sel-default-pill').label, 'in use');
  assert.equal(find(spec, 'preset-new').widget, 'icon');
  assert.equal(find(spec, 'preset-align').style, 'primary');
  assert.equal(find(spec, 'preset-delete').armed, undefined);
  assert.equal(
    find(
      presetsPageSpec({ room: ROOM, st: ST, info: { ...PINFO, confirmDelete: true }, measure }),
      'preset-delete',
    ).label,
    'Delete?',
  );
  assert.equal(find(spec, 'preset-pt-del-0').widget, 'icon');
});

test('Objects and Persistence test: kind buttons with shapes, switches, icon row actions, the restart picker is one segmented track', () => {
  const o = objectsPageSpec({
    room: ROOM,
    st: ST,
    placing: 'pin',
    tip: true,
    snap: false,
    measure,
  });
  assert.equal(find(o, 'obj-pin').style, 'sel');
  assert.equal(find(o, 'obj-cube').sym, 'cube');
  assert.deepEqual(
    ['obj-tip', 'obj-snap', 'obj-debug'].map((id) => find(o, id).widget),
    ['switch', 'switch', 'switch'],
  );
  assert.deepEqual(
    ['obj-tip', 'obj-snap'].map((id) => find(o, id).on),
    [true, false],
  );
  assert.equal(find(o, 'obj-ref-a').on, true);
  assert.equal(find(o, 'obj-del-a').widget, 'icon');
  const t = testPageSpec({
    room: ROOM,
    di: { restart: 'headset', rows: [{ id: 'a', cm: 1.5, deg: 1, via: 'plane' }] },
    measure,
  });
  const seg = RESTARTS.map((k) => find(t, 'test-restart-' + k));
  assert.ok(seg.every((b) => b.widget === 'seg'));
  assert.deepEqual(
    seg.map((b) => b.on),
    [false, false, true, false, false],
  );
  assert.deepEqual([seg[0].segPos, seg[2].segPos, seg[4].segPos], ['first', 'mid', 'last']);
  assert.ok(
    t.rows.some((r) => r.role === 'mono' && r.text.startsWith('1   cube')),
    'the drift row keeps its mono format',
  );
  assert.equal(find(t, 'test-send').style, 'primary');
});

test('the no-room page is an empty state with the one primary; the hand page has glyph rows and the primary Done', () => {
  const n = noRoomSpec({ kinds: [], measure });
  assert.ok(
    (n.icons || []).some((i) => i.name === 'room'),
    'the empty-state icon',
  );
  assert.equal(find(n, 'noroom-new').style, 'primary');
  assert.ok(n.rows.some((r) => r.text === 'No room yet'));
  assert.equal(find(noRoomSpec({ busy: true, kinds: [], measure }), 'noroom-new').busy, true);
  const h = handPageSpec({ room: ROOM, st: ST, info: { moved: 2, cm: 1.5, deg: 3 }, measure });
  assert.deepEqual(
    (h.icons || []).filter((i) => i.id.startsWith('help-')).map((i) => i.name),
    ['btn-grip', 'btn-grip', 'btn-grip'],
  );
  assert.equal(find(h, 'hand-done').style, 'primary');
  assert.match(h.rows.map((r) => r.text).join(' '), /moved 2 objects/);
});

test('the help page: controller glyph rows and a back button that is the header ‹', () => {
  const h = roomHelpSpec({ room: ROOM, st: ST, measure });
  assert.ok(
    (h.icons || []).filter((i) => i.id.startsWith('help-')).every((i) => /^btn-/.test(i.name)),
  );
  assert.equal(find(h, 'close').sym, 'back');
});

test('rules of the redesign on every room page: one primary, no ": on" / ": off" / "Select" / "press again" labels, icon-only buttons have a tip', () => {
  for (const [i, spec] of allSpecs().entries()) {
    const prim = spec.buttons.filter((b) => b.style === 'primary' && !b.disabled && !b.static);
    assert.ok(prim.length <= 1, `spec ${i}: ${prim.map((b) => b.id)}`);
    for (const b of spec.buttons) {
      assert.ok(!/: (on|off)$/i.test(b.label || ''), `${b.id} "${b.label}"`);
      assert.ok(!/^Selected?$/i.test(b.label || ''), `${b.id} "${b.label}"`);
      assert.ok(!/press again/i.test(b.label || ''), `${b.id} "${b.label}"`);
      if (b.widget === 'icon' && !b.static) assert.ok(b.tip, `${b.id} has a tip`);
    }
  }
});

test('the approximate-alignment prompt: an icon, Yes primary at the right, No with its icon', () => {
  const s = A.approxSpec({ info: { rest: 3 }, measure });
  assert.equal(s.sym, 'target');
  assert.ok(find(s, 'approx-yes').x > find(s, 'approx-no').x);
  assert.deepEqual([find(s, 'approx-yes').sym, find(s, 'approx-no').sym], ['check', 'close']);
  assert.equal(find(s, 'approx-yes').style, 'primary');
});

test('audit with the opt-in ux codes (tinyIcon, twoPrimary, contrast) is empty on every room page', () => {
  const H = { room: 1050, noroom: 704 };
  for (const [i, spec] of allSpecs().entries()) {
    const kind = spec.kind,
      h = kind === 'room' && spec.buttons.some((b) => b.id === 'approx-yes') ? 330 : H[kind];
    assert.deepEqual(fit(spec, { H: h, kind, measure, ux: true }), [], 'spec ' + i);
  }
});
