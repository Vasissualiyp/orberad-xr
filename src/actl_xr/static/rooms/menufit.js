import { noRoomSpec, objectsPageSpec, testPageSpec } from './menuobjects.js';
import { handPageSpec, presetsPageSpec } from './menupoints.js';
import { H_NOROOM, H_ROOM, roomHelpSpec, roomPageSpec } from './menuroom.js';
import { pointsPageSpec } from './menuwiz.js';
import { fit } from '../ui/audit.js';
import * as T from '../ui/theme.js';

// ---- the fit cases: the worst strings of every page, laid out with the glyph-table measure ---------------------
const LONG_NAME = 'Wmwmwmwm-'.repeat(8).slice(0, 64);

const LONG24 = 'Wmwmwmwm-'.repeat(3).slice(0, 24);

const LAB24 = 'Sample mark number three'; // a realistic 24-character label (the heavy one is for names, which may be cut)

const caseOf = (id, kind, H, build) => ({
  id,
  kind,
  check: (measure) => {
    const spec = build(measure);
    return fit(spec, { H, kind, measure, ux: true }); // tinyIcon / twoPrimary / contrast too
  },
});

const ROOM_CAL = {
  name: LONG_NAME,
  manual: { x: 1 },
  calib: {
    points: [
      { label: 'A', pos: [0, 0, 0], use: true },
      { label: 'B', pos: [1, 0, 0], use: true },
    ],
  },
};

const ST = { code: 'calibrated', colour: '#4aa3ff', text: '◎ calibrated 5.5 cm' };

// registered kinds read like 'Shelves ›' or 'Plants mode'; the worst case is five labels of about 24 characters
const KIND_TEXT = [
  'Plant objects mode more',
  'Garden shelves mode now',
  'Queue of print tasks ›',
  'Fans and radiators ›',
  'Everything else here ›',
];

const KINDS5 = KIND_TEXT.map((text, i) => ({
  kind: 'k' + i,
  button: 'kind-k' + i,
  text,
  mode: i % 2 ? 'm' + i : null,
  active: i === 1,
}));

const PTS12 = Array.from({ length: 12 }, (_, i) => ({
  i,
  label: 'P' + i + ' ' + LONG24 + ' extra-long-name',
  use: i % 2 === 0,
  moved: 12.3,
  resid: 1.2,
}));

const OBJ12 = Array.from({ length: 12 }, (_, i) => ({
  id: 'o' + i,
  n: i + 1,
  kind: 'pillar',
  ref: i % 2 === 0,
}));

const WIZ = {
  active: true,
  labels: [
    'Sample mark, number',
    'Sample mark, right',
    'Mock top-right mark',
    'Made mark (number)',
    'Other: any feature',
  ],
  count: 0,
  nextType: 0,
};

const PRESET_NAME = 'Sample set number 1 with a long name'.slice(0, 32);

const PRESET_INFO = (n, extra = {}) => ({
  list: [
    { id: 'default', name: 'Default', n: 4, isDefault: true, points: [] },
    ...Array.from({ length: 3 }, (_, i) => ({
      id: 'p' + i,
      name: PRESET_NAME,
      n,
      isDefault: false,
      points: Array.from({ length: n }, (_, k) => ({ label: 'Point ' + k + ' ' + LONG24 })),
    })),
  ],
  sel: 'p1',
  active: 'p0',
  canCapture: true,
  confirmDelete: true,
  ...extra,
});

const PRESET_ROOM = { name: LONG_NAME, presets: [{ id: 'p0', name: PRESET_NAME, points: [] }] };

export const FIT_CASES = [
  caseOf('room-uncalibrated', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: { name: LONG_NAME },
      st: { code: 'uncalibrated', colour: '#8b93a3', text: '○ not calibrated' },
      kinds: KINDS5,
      measure,
    }),
  ),
  caseOf('room-aligned-5kinds', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      pin: { chats: true, groups: true, ui: true },
      hasPlaces: true,
      kinds: KINDS5,
      measure,
    }),
  ),
  caseOf('room-unaligned-places', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: { code: 'unaligned', colour: '#8b93a3', text: '○ not aligned' },
      hasPlaces: true,
      kinds: KINDS5,
      measure,
    }),
  ),
  caseOf('room-reset-armed', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      hasPlaces: true,
      resetConfirm: true,
      kinds: KINDS5,
      measure,
    }),
  ),
  caseOf('room-help', 'room', H_ROOM, (measure) =>
    roomHelpSpec({ room: ROOM_CAL, st: ST, measure }),
  ),
  {
    id: 'room-all',
    kind: 'room',
    check: (measure) => {
      T.debugUi.set(true);
      try {
        return fit(
          roomPageSpec({
            room: ROOM_CAL,
            st: ST,
            pin: { chats: true, groups: true, ui: true },
            hasPlaces: true,
            kinds: KINDS5,
            measure,
          }),
          { H: H_ROOM, kind: 'room', measure, ux: true },
        );
      } finally {
        T.debugUi.set(false);
      }
    },
  },
  caseOf('room-read-only', 'room', H_ROOM, (measure) =>
    roomPageSpec({ room: ROOM_CAL, st: ST, lock: true, kinds: KINDS5, measure }),
  ),
  caseOf('wizard-create-labels', 'room', H_ROOM, (measure) =>
    roomPageSpec({ room: ROOM_CAL, st: ST, w: WIZ, measure }),
  ),
  caseOf('wizard-create-next', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      w: { ...WIZ, count: 3, nextLabel: LONG_NAME },
      measure,
    }),
  ),
  caseOf('wizard-align-result', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      w: {
        active: true,
        mode: 'align',
        count: 8,
        total: 8,
        result: {
          residualCm: 12.3,
          quality: 'poor',
          per: Array.from({ length: 8 }, (_, i) => ({
            label: 'Point-' + i + '-' + LONG24.slice(0, 12),
            cm: 12.34,
          })),
        },
        acceptArmed: true,
        far: { on: true, dist: 12.34 },
      },
      measure,
    }),
  ),
  caseOf('wizard-approx', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      w: { active: true, mode: 'align', count: 2, total: 8, approx: { phase: 'on', left: 6 } },
      measure,
    }),
  ),
  caseOf('wizard-approx-ask', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      w: { active: true, mode: 'align', count: 2, total: 8, approx: { phase: 'ask' } },
      measure,
    }),
  ),
  caseOf('room-locking-mode-on', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      pin: { chats: true, groups: true, ui: true },
      hasPlaces: true,
      kinds: KINDS5,
      modeOn: 'm1',
      modeLock: true,
      modeNote: 'Plant objects mode is on: press it again to leave',
      measure,
    }),
  ),
  caseOf('room-mode-leave', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      hasPlaces: true,
      kinds: KINDS5.map((k, i) => (i === 1 ? { ...k, active: true } : k)),
      modeOn: 'm1',
      measure,
    }),
  ),
  caseOf('wizard-check', 'room', H_ROOM, (measure) =>
    roomPageSpec({ room: ROOM_CAL, st: ST, w: { active: true, mode: 'check', count: 0 }, measure }),
  ),
  caseOf('wizard-remark-long', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      w: { active: true, mode: 'remark', remarkLabel: 'W'.repeat(40) },
      measure,
    }),
  ),
  caseOf('points-12', 'room', H_ROOM, (measure) =>
    pointsPageSpec({
      info: {
        points: PTS12,
        sel: 5,
        wizard: true,
        mode: 'align',
        armed: 5,
        draft: LONG_NAME,
        voice: true,
        labels: Array.from({ length: 5 }, (_, i) => LAB24.slice(0, 24 - i)),
        recent: Array.from({ length: 5 }, (_, i) => LAB24.slice(i)),
        far: { on: true, dist: 12.5 },
        undo: true,
        residualCm: 12.3,
        quality: 'poor',
      },
      measure,
    }),
  ),
  caseOf('points-12-last', 'room', H_ROOM, (measure) =>
    pointsPageSpec({ info: { points: PTS12, sel: 11, wizard: true, draft: 'x' }, measure }),
  ),
  caseOf('points-learned', 'room', H_ROOM, (measure) =>
    pointsPageSpec({
      info: {
        points: PTS12.slice(0, 4),
        sel: null,
        wizard: false,
        learn: {
          text: 'Learned offsets: Mark B from 5 runs (spread 4.5 cm) · Item from 1 run (spread 0 cm)',
        },
      },
      measure,
    }),
  ),
  caseOf('points-none', 'room', H_ROOM, (measure) =>
    pointsPageSpec({ info: { points: [], wizard: false }, measure }),
  ),
  caseOf('objects-12', 'room', H_ROOM, (measure) =>
    objectsPageSpec({
      room: { name: LONG_NAME, objects: OBJ12 },
      st: ST,
      placing: 'cube',
      tip: true,
      snap: false,
      measure,
    }),
  ),
  caseOf('objects-12-page2', 'room', H_ROOM, (measure) =>
    objectsPageSpec({ room: { name: LONG_NAME, objects: OBJ12 }, st: ST, pageNo: 1, measure }),
  ),
  caseOf('test-12-refs', 'room', H_ROOM, (measure) =>
    testPageSpec({
      room: { name: LONG_NAME, objects: OBJ12.map((o) => ({ ...o, ref: true })) },
      di: {
        restart: 'headset',
        rows: OBJ12.map((o) => ({
          id: o.id,
          cm: 123.45,
          deg: 359.9,
          via: 'plane-anchor-estimate-long',
        })),
      },
      w: { active: true, mode: 'remark', remarkId: 'o1' },
      measure,
    }),
  ),
  caseOf('objects-12-debug-hidden', 'room', H_ROOM, (measure) =>
    objectsPageSpec({
      room: { name: LONG_NAME, objects: OBJ12 },
      st: ST,
      debugShown: false,
      measure,
    }),
  ),
  caseOf('test-12-refs-debug-hidden', 'room', H_ROOM, (measure) =>
    testPageSpec({
      room: { name: LONG_NAME, objects: OBJ12.map((o) => ({ ...o, ref: true })) },
      debugShown: false,
      measure,
    }),
  ),
  caseOf('test-empty', 'room', H_ROOM, (measure) =>
    testPageSpec({ room: { name: 'x', objects: [] }, measure }),
  ),
  caseOf('presets-4-lists-8-points', 'room', H_ROOM, (measure) =>
    presetsPageSpec({ room: { name: LONG_NAME }, st: ST, info: PRESET_INFO(8), measure }),
  ),
  caseOf('presets-last-page', 'room', H_ROOM, (measure) =>
    presetsPageSpec({
      room: { name: LONG_NAME },
      st: ST,
      info: PRESET_INFO(8),
      pageNo: 7,
      measure,
    }),
  ),
  caseOf('presets-default-only-locked', 'room', H_ROOM, (measure) =>
    presetsPageSpec({
      room: { name: 'x' },
      st: ST,
      lock: true,
      info: {
        list: [
          {
            id: 'default',
            name: 'Default',
            n: 4,
            isDefault: true,
            points: [{ label: 'A' }, { label: 'B' }, { label: 'C' }, { label: 'D' }],
          },
        ],
        sel: 'default',
        active: 'default',
        canCapture: false,
      },
      measure,
    }),
  ),
  caseOf('wizard-approx-confirm', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: { ...ROOM_CAL, ...PRESET_ROOM },
      st: ST,
      w: {
        active: true,
        mode: 'align',
        count: 2,
        total: 8,
        approx: { phase: 'on', left: 6, cur: 2, curLabel: LONG24, curMoved: false },
      },
      measure,
    }),
  ),
  caseOf('wizard-align-preset-row', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: { ...ROOM_CAL, ...PRESET_ROOM },
      st: ST,
      w: {
        active: true,
        mode: 'align',
        count: 8,
        total: 8,
        result: { residualCm: 5.5, quality: 'good', per: [] },
      },
      measure,
    }),
  ),
  caseOf('wizard-preset-capture', 'room', H_ROOM, (measure) =>
    roomPageSpec({
      room: ROOM_CAL,
      st: ST,
      w: { ...WIZ, presetCap: true, presetName: PRESET_NAME, count: 3 },
      measure,
    }),
  ),
  caseOf('hand-99', 'room', H_ROOM, (measure) =>
    handPageSpec({
      room: { name: LONG_NAME },
      st: ST,
      info: { moved: 99, cm: 123.4, deg: 359.9 },
      measure,
    }),
  ),
  caseOf('noroom-plain', 'noroom', H_NOROOM, (measure) => noRoomSpec({ kinds: KINDS5, measure })),
  caseOf('noroom-note-120', 'noroom', H_NOROOM, (measure) =>
    noRoomSpec({ note: 'x'.repeat(120), kinds: KINDS5, measure }),
  ),
  caseOf('noroom-travel-unsupported', 'noroom', H_NOROOM, (measure) =>
    noRoomSpec({ travel: true, supported: false, lock: true, kinds: KINDS5, measure }),
  ),
  {
    id: 'noroom-debug-on',
    kind: 'noroom',
    check: (measure) => {
      T.debugUi.set(true);
      try {
        const spec = noRoomSpec({ note: 'x'.repeat(120), kinds: KINDS5.slice(0, 3), measure });
        return fit(spec, { H: H_NOROOM, kind: 'noroom', measure, ux: true });
      } finally {
        T.debugUi.set(false);
      }
    },
  },
];
