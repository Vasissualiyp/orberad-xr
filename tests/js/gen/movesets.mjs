// Writes fixtures/movesets/NAME.json (a moveset as input/rec.js stores it) and NAME.expect.json (what the
// replay checks at its marks) from made-up head and hand paths: a head that stands still and hands that
// hold still or go round small circles. Nothing here was recorded on a headset.
//
//   node tests/js/gen/movesets.mjs
import { writeFileSync } from 'node:fs';
import { ENC, FIELDS, encodeRows, packFrame } from '../../../src/orberad_xr/static/input/rec.js';

const out = new URL('../fixtures/movesets/', import.meta.url);
const RATE = 30;
const AT = (k) => Math.round((k * 1000) / RATE);

const HEAD = { pos: [0, 1.6, 0], yaw: 0 };
const REST = { left: [-0.25, 1.2, -0.35], right: [0.25, 1.2, -0.35] };
const STICK_BTN = 3; // the gamepad button of a thumbstick click

// a small circle of radius r about the rest place, one turn in `period` ms; r = 0 holds still
function handAt(side, t, { r = 0, period = 4000 } = {}) {
  const a = (2 * Math.PI * t) / period + (side === 'left' ? 0 : Math.PI);
  const [x, y, z] = REST[side];
  return [x + r * Math.cos(a), y + r * Math.sin(a), z];
}

// what one controller reads: `click` presses the stick, `push` deflects it, `lost` has no pose
function controller(pos, { click = false, push = 0 } = {}) {
  const buttons = Array.from({ length: 7 }, (_, i) => ({
    pressed: i === STICK_BTN && click,
    value: 0,
  }));
  return { src: 'grip', pos, rot: [0, 0, 0, 1], buttons, stick: { x: push, y: 0 } };
}

// rows for `ms` milliseconds; hands(t) -> {left, right} (a missing one has no pose in that row)
function rows(ms, hands) {
  const list = [];
  for (let k = 0; AT(k) <= ms; k++)
    list.push(packFrame(AT(k), { head: HEAD, hands: hands(AT(k)) }));
  return list;
}

function moveset(id, name, list, marks) {
  return {
    device: 'synth',
    dur: list[list.length - 1][0],
    enc: ENC,
    fields: FIELDS,
    id,
    marks,
    meta: { aim: 'ray', mode: 'vr' },
    name,
    rate: RATE,
    t0: 1700000000000,
    ts: '2026-01-01T00:00:00+00:00',
    frames: encodeRows(list),
  };
}

function write(name, set, expect) {
  // one row of the movement per line: the file stays short and a change shows as the rows it touched
  const { frames, ...head } = set;
  const body = JSON.stringify(head).slice(0, -1);
  const lines = frames.map((f) => JSON.stringify(f)).join(',\n');
  writeFileSync(new URL(name + '.json', out), `${body},"frames":[\n${lines}\n]}\n`);
  writeFileSync(new URL(name + '.expect.json', out), JSON.stringify(expect, null, 1) + '\n');
}

const MOCK = { ar: false, live: true, vr: true, xr: true };
const HIDE_MENU = "window.__xr.press('xr-menu', 'hide')";

// the pill sits 6 cm above the wrist of the source i (0 left, 1 right) within `near` metres
const onWrist = (i, near) =>
  `(() => { const w = window.__xr.wrist(), p = (window.__xrmockPoses || [])[${i}]; ` +
  'if (!w || !w.visible) return false; if (!p) return true; ' +
  `return Math.hypot(w.pos[0] - p[12], w.pos[1] - 0.06 - p[13], w.pos[2] - p[14]) < ${near}; })()`;

// ---- a single short stick click toggles the menu; a pushed or a long one does not ------------------------
{
  const PRESS = {
    'left-click': { side: 'left', at: 1023, ms: 120 },
    'right-click': { side: 'right', at: 3102, ms: 120 },
    'pushed-click': { side: 'left', at: 5181, ms: 120, push: 0.8 },
    hold: { side: 'left', at: 6765, ms: 1500 },
  };
  const hands = (t) => {
    const h = {};
    for (const side of ['left', 'right']) {
      const p = Object.values(PRESS).find((x) => x.side === side && t >= x.at && t < x.at + x.ms);
      h[side] = controller(handAt(side, t), { click: !!p, push: p?.push || 0 });
    }
    return h;
  };
  const marks = [
    [1023, 'left-click'],
    [2079, 'after-left'],
    [3102, 'right-click'],
    [4158, 'after-right'],
    [5181, 'pushed-click'],
    [6237, 'after-pushed'],
    [6765, 'hold'],
    [9207, 'after-hold'],
  ];
  const hidden = (at) => ({ at, js: 'window.__xr.menu().hidden', want: true });
  write(
    'menu-one-stick-click',
    moveset('synthmenu1', 'menu one stick click', rows(9504, hands), marks),
    {
      about:
        'a single short click of either stick toggles the menu; a pushed or a long one does not',
      mock: MOCK,
      quirks: { handSources: [true, true] },
      setup: ['window.__xr.menu().hide()'],
      checks: [
        hidden('left-click'),
        { at: 'after-left', js: '!window.__xr.menu().hidden', want: true },
        hidden('after-right'),
        hidden('after-pushed'),
        hidden('after-hold'),
        {
          at: 'after-hold',
          js: "window.__xr.log(300).some(l => l.includes('recenter'))",
          want: true,
        },
        {
          at: 'after-hold',
          js: "window.__xr.log(300).filter(l => l.includes('menu (one stick click')).length",
          want: 2,
        },
      ],
    },
  );
}

// ---- the Exit pill stays visible and rides a moving left wrist -------------------------------------------
{
  // single rows without a pose of the left controller (a one-frame dropout)
  const LOST = new Set([40, 90, 91, 180].map(AT));
  const hands = (t) => {
    const h = { right: controller(handAt('right', t, { r: 0.08 })) };
    if (!LOST.has(t)) h.left = controller(handAt('left', t, { r: 0.12, period: 5000 }));
    return h;
  };
  const marks = Array.from({ length: 16 }, (_, i) => [495 * (i + 1), 'wrist-' + (i + 1)]);
  write('exit-pill-wrist', moveset('synthpill1', 'exit pill wrist', rows(8283, hands), marks), {
    about: 'the Exit pill is never hidden and rides a moving wrist',
    mock: MOCK,
    quirks: { handSources: [true, true], none: [[3000, 0, 1500]] },
    setup: [HIDE_MENU],
    checks: marks.flatMap(([, at]) => [
      { at, js: '!!((window.__xr.wrist() || {}).visible)', want: true },
      { at, js: onWrist(0, 0.2), want: true },
    ]),
  });
}

// ---- new sources, pure hands and a handedness of 'none' never put the pill on the right controller --------
{
  const hands = (t) => ({
    left: controller(handAt('left', t, { r: 0.08 })),
    right: controller(handAt('right', t, { r: 0.08 })),
  });
  const marks = Array.from({ length: 40 }, (_, i) => [297 * (i + 1), 't-' + (i + 1)]);
  // the marks at which both sources tell their hands and have for a while (the quirks below are on the same
  // clock): there the pill must ride the left wrist. They depend on the quirk times and the mark spacing.
  const TOLD = [4, 5, 6, 15, 16, 17, 28, 29, 30, 39, 40];
  write('hand-switch', moveset('synthswitch1', 'hand switch', rows(12276, hands), marks), {
    about:
      "source renewals in swapped slots, pure hands and handedness 'none' never move the pill to the right",
    mock: MOCK,
    quirks: {
      handSources: [true, true],
      renew: [[2000, { swap: true }, 1500]],
      handMode: [[6000, 1500]],
      none: [[9000, 0, 1500]],
    },
    setup: [HIDE_MENU],
    checks: marks.flatMap(([, at], i) => [
      {
        at,
        js:
          '(() => { const w = window.__xr.wrist(), p = (window.__xrmockPoses || [])[1]; ' +
          'if (!w || !w.visible) return false; if (!p) return true; ' +
          'return Math.hypot(w.pos[0] - p[12], w.pos[1] - 0.06 - p[13], w.pos[2] - p[14]) > 0.15; })()',
        want: true,
      },
      ...(TOLD.includes(i + 1)
        ? [
            {
              at,
              js: onWrist(0, 0.1).replace('if (!p) return true; ', 'if (!p) return false; '),
              want: true,
            },
          ]
        : []),
    ]),
  });
}
