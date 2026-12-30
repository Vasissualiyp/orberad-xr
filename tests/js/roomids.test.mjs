// Every id of the room pages is still there. `ID_TABLE.<page>.kept` must be drawn by some state of that page's builder
// (a matrix of the worst states below); `retired` ids are accepted by the press handlers (tests/e2e/test_rooms.py presses them all).
import test from 'node:test';
import assert from 'node:assert/strict';
import { measure } from './fitkit.mjs';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { roomPageSpec } from '../../src/orberad_xr/static/rooms/menuroom.js';
import { pointsPageSpec } from '../../src/orberad_xr/static/rooms/menuwiz.js';
import { presetsPageSpec, handPageSpec } from '../../src/orberad_xr/static/rooms/menupoints.js';
import {
  objectsPageSpec,
  testPageSpec,
  noRoomSpec,
  ID_TABLE,
} from '../../src/orberad_xr/static/rooms/menuobjects.js';

const ROOM = {
  name: 'Room A',
  manual: { x: 1 },
  aligned: { residual_cm: 3 },
  objects: [
    { id: 'a', n: 1, kind: 'cube', ref: true },
    { id: 'b', n: 2, kind: 'pin' },
  ],
  calib: { points: [{ label: 'A' }, { label: 'B' }] },
  presets: [{ id: 'p0', name: 'Two', points: [] }],
};
const ST = { code: 'unaligned', colour: '#8b93a3', text: '○ not aligned' };
const KINDS = [
  { kind: 'fan', button: 'kind-fan', text: 'Fan ›', mode: null },
  { kind: 'fern', button: 'kind-fern', text: 'Fern care mode', mode: 'fern', active: true },
];
const PTS = Array.from({ length: 4 }, (_, i) => ({
  i,
  label: 'P' + i,
  use: i % 2 === 0,
  moved: 1.2,
  resid: 2,
}));
const PINFO = {
  list: [
    { id: 'default', name: 'Default', n: 4, isDefault: true, points: [] },
    {
      id: 'p1',
      name: 'Two',
      n: 4,
      points: Array.from({ length: 4 }, (_, k) => ({ label: 'P' + k })),
    },
  ],
  sel: 'p1',
  active: 'default',
  canCapture: true,
};
const W = { active: true, labels: ['a', 'b'], nextType: 0 };
const ap = { active: true, mode: 'align', count: 2, total: 4 };

function states() {
  const out = { room: [], points: [], presets: [], hand: [], objects: [], test: [], noroom: [] };
  for (const debug of [false, true]) {
    T.debugUi.set(debug);
    const push = (k, spec) => out[k].push(...spec.buttons.map((b) => b.id));
    for (const resetConfirm of [false, true])
      push(
        'room',
        roomPageSpec({ room: ROOM, st: ST, kinds: KINDS, resetConfirm, hasPlaces: true, measure }),
      );
    push(
      'room',
      roomPageSpec({
        room: ROOM,
        st: ST,
        kinds: KINDS,
        modeOn: 'garden',
        hasPlaces: true,
        measure,
      }),
    );
    push(
      'room',
      roomPageSpec({ room: ROOM, st: ST, kinds: KINDS, modeOn: 'fern', hasPlaces: true, measure }),
    );
    for (const w of [
      W,
      { ...W, count: 3 },
      { ...ap, approx: { phase: 'ask' } },
      { ...ap, approx: { phase: 'on', left: 2, cur: 2 } },
      {
        ...ap,
        result: { residualCm: 12, quality: 'poor', per: [] },
        acceptArmed: true,
        far: { on: true, dist: 0.4 },
      },
      { ...ap, count: 4 },
      { active: true, mode: 'check' },
    ]) {
      push('room', roomPageSpec({ room: ROOM, st: ST, w: { far: {}, ...w }, measure }));
    }
    for (const sel of [null, 1])
      push(
        'points',
        pointsPageSpec({
          info: {
            points: PTS,
            sel,
            wizard: true,
            mode: 'create',
            labels: ['a', 'b'],
            recent: ['c'],
            draft: 'x',
            undo: true,
            armed: 1,
          },
          measure,
        }),
      );
    push(
      'points',
      pointsPageSpec({
        info: {
          points: PTS,
          sel: null,
          wizard: false,
          learn: { text: 'Learned offsets: P2 from 5 runs (spread 4.5 cm)' },
        },
        measure,
      }),
    );
    push(
      'presets',
      presetsPageSpec({ room: ROOM, st: ST, info: { ...PINFO, confirmDelete: true }, measure }),
    );
    push('hand', handPageSpec({ room: ROOM, st: ST, measure }));
    const MANY = {
      ...ROOM,
      objects: Array.from({ length: 12 }, (_, i) => ({
        id: 'o' + i,
        n: i + 1,
        kind: 'pillar',
        ref: true,
      })),
    };
    push('objects', objectsPageSpec({ room: ROOM, st: ST, placing: 'cube', measure }));
    push('objects', objectsPageSpec({ room: MANY, st: ST, measure }));
    push('test', testPageSpec({ room: MANY, di: { restart: 'page', rows: [] }, measure }));
    push(
      'points',
      pointsPageSpec({
        info: {
          points: Array.from({ length: 12 }, (_, i) => ({ i, label: 'P' + i })),
          sel: 0,
          wizard: true,
          draft: 'x',
          labels: ['a'],
        },
        measure,
      }),
    );
    push(
      'presets',
      presetsPageSpec({
        room: ROOM,
        st: ST,
        info: {
          ...PINFO,
          list: [
            PINFO.list[0],
            {
              ...PINFO.list[1],
              n: 8,
              points: Array.from({ length: 8 }, (_, k) => ({ label: 'P' + k })),
            },
          ],
        },
        measure,
      }),
    );
    push('noroom', noRoomSpec({ kinds: KINDS, measure }));
  }
  T.debugUi.set(false);
  return out;
}

test('ID_TABLE: every kept id of every room page is drawn by some state of its builder', () => {
  const seen = states();
  for (const [page, { kept }] of Object.entries(ID_TABLE)) {
    assert.ok(seen[page], page + ' has a state matrix');
    for (const pat of kept) {
      const re = new RegExp('^' + pat + '$');
      assert.ok(
        seen[page].some((id) => re.test(id)),
        `${page}: ${pat} is drawn`,
      );
    }
  }
});

test('ID_TABLE: patterns are anchored regex strings and a retired id is never also kept on the same page', () => {
  for (const [page, { kept, retired }] of Object.entries(ID_TABLE)) {
    for (const p of [...kept, ...retired])
      assert.doesNotThrow(() => new RegExp('^' + p + '$'), page + ' ' + p);
    for (const r of retired) assert.ok(!kept.includes(r), page + ' ' + r);
  }
});
