// the Debug panel. (1) one panel, its tabs are pages of it (debugPress routing); (3) every label of every Debug page is legible:
// painted after anything opaque under it, and >= 4.5:1 against the fill it sits on (audit.labelProblems); the Sets / Shots cards used to be painted
// over their own Name / Attach / Discard; (4) Send report on every page; (2) the old pages opened behind the menu; spawn turns a new panel clear.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  debugSpec,
  reportLine,
  debugPress,
  DEBUG_TABS,
  DEBUG_KIND,
  DEBUG_ALIAS,
} from '../../src/orberad_xr/static/menu/debug.js';
import { tuneSubs, tuneSpec, topicsPage } from '../../src/orberad_xr/static/menu/tuning.js';
import { SHOTS_CFG, setsSpec } from '../../src/orberad_xr/static/menu/movesets.js';
import { PAGES, KEYS, TUNE } from '../../src/orberad_xr/static/tuning/tune.js';
import { layout } from '../../src/orberad_xr/static/ui/ui.js';
import {
  labelPair,
  labelProblems,
  fit,
  paintOrder,
  PANEL_BG,
} from '../../src/orberad_xr/static/ui/audit.js';
import * as SP from '../../src/orberad_xr/static/ui/spawn.js';
import * as D from '../../src/orberad_xr/static/debug/tools.js';
import { measure } from './fitkit.mjs';

const H = Math.round((1024 * 0.8) / 1.0);
const opsOf = (spec, kind) => layout(spec, { W: 1024, H, kind, measure });
const item = (i, o = {}) => ({
  id: 'm' + i,
  name: 'moveset ' + i,
  attach: i % 2 === 0,
  sent: i === 3,
  dur: 9000,
  n: 300,
  bytes: 999,
  at: 1,
  marks: [],
  meta: { aim: 'ray' },
  w: 1280,
  h: 720,
  ...o,
});
const info = {
  build: 'ab12cd3',
  mode: 'ar',
  stats: { p95ms: 12, fpsAvg: 72 },
  inputs: [{ handedness: 'left', mode: 'tracked-pointer', buttons: 7, axes: 4, profiles: ['x'] }],
};

// every page of the Debug panel in the states the headset shows
function debugPages() {
  const out = [];
  const log = Array.from({ length: 40 }, (_, i) => '  ' + i + '.0s err     line ' + i);
  for (const report of [
    null,
    { busy: true },
    { ok: true, text: '2 movesets, 1 shot' },
    { ok: false, text: 'HTTP 403 owner only' },
  ]) {
    for (const rec of [
      { active: false, elapsed: 0, count: 0 },
      { active: true, elapsed: 12000, count: 3 },
    ]) {
      out.push([
        'log',
        'debug',
        debugSpec(
          {
            info,
            all: log,
            summary: '2 slots',
            rec,
            shot: { left: rec.active ? 3 : 0, count: 2 },
            report,
          },
          measure,
        ),
      ]);
    }
  }
  for (const p of PAGES) {
    const n = tuneSubs(p, measure).length;
    for (let s = 0; s < n; s++) {
      const all = Object.fromEntries(
        KEYS.filter((k) => TUNE[k].page === p).map((k) => [k, TUNE[k].max]),
      );
      out.push([
        'tuning ' + p + ' ' + s,
        'tuning',
        tuneSpec(p, s % 2 ? all : {}, s, measure, s === 1, { sets: 2, shots: 1 }).spec,
      ]);
    }
  }
  out.push(['topics', 'tuning', topicsPage({ 'phys.forceAmp': 2 }, 3, { sets: 1 }, measure).spec]);
  for (const [name, cfg] of [
    ['sets', undefined],
    ['shots', SHOTS_CFG],
  ]) {
    const kind = cfg ? 'shots' : 'movesets';
    out.push([name + ' empty', kind, setsSpec({ all: [], page: 0 }, cfg, measure)]);
    out.push([
      name + ' cards',
      kind,
      setsSpec(
        {
          all: Array.from({ length: 7 }, (_, i) => item(i)),
          page: 0,
          counts: { sets: 7, shots: 7 },
        },
        cfg,
        measure,
      ),
    ]);
    out.push([
      name + ' naming',
      kind,
      setsSpec(
        {
          all: Array.from({ length: 3 }, (_, i) => item(i)),
          page: 0,
          naming: 'm1',
          note: 'Named "x"',
        },
        cfg,
        measure,
      ),
    ]);
    out.push([
      name + ' armed',
      kind,
      setsSpec(
        { all: Array.from({ length: 3 }, (_, i) => item(i)), page: 0, arm: 'm2' },
        cfg,
        measure,
      ),
    ]);
  }
  // the Tools page in every state (idle, learning, probe busy, probe result, no flag)
  const toolStates = {
    idle: {
      hapticLine: 'R pulse ok (complete) | L none: hapticActuators 0, vibrationActuator null',
      buttonsLog: [],
      learn: {},
    },
    learning: {
      hapticLine: '',
      buttonsLog: [],
      learn: { armed: 'back', learned: {} },
    },
    'probe busy': {
      hapticLine: '',
      buttonsLog: [],
      learn: { armed: null, learned: {}, note: 'Back = R6' },
      probes: [{ id: 'sample', label: 'Probe', heading: 'Sample probe', busy: true }],
    },
    'probe result': {
      hapticLine: '',
      buttonsLog: [],
      learn: {},
      probes: [
        { id: 'sample', label: 'Probe', line: 'Sample probe: helper: no · webxr: no · gum: no' },
      ],
    },
    'no flag': { hapticLine: '', buttonsLog: [], learn: {} },
  };
  for (const [state, st] of Object.entries(toolStates))
    out.push(['tools ' + state, 'debug', D.toolsPage(st, measure).spec]);
  return out;
}

test('every label of every Debug page is painted on top and reads >= 4.5:1 on its fill', () => {
  const bad = [];
  let n = 0;
  for (const [name, kind, spec] of debugPages()) {
    const ops = opsOf(spec, kind);
    n += ops.filter((o) => o.t === 'button' && labelPair(o)).length;
    for (const p of labelProblems(ops)) bad.push(name + ': ' + p);
  }
  assert.deepEqual(bad, []);
  assert.ok(n > 400, 'labels checked: ' + n);
});

test('the Debug > Tools page fits the Log page height in its states and its labels are clean', () => {
  const states = [
    {
      hapticLine: 'R pulse ok (complete) | L none: hapticActuators 0, vibrationActuator null',
      buttonsLog: [],
      learn: {},
    },
    {
      hapticLine: '',
      buttonsLog: [],
      learn: { armed: 'back', learned: {} },
    },
    {
      hapticLine: '',
      buttonsLog: [],
      learn: { armed: null, learned: {}, note: 'Back = R6' },
      probes: [{ id: 'sample', label: 'Probe', heading: 'Sample probe', busy: true }],
    },
    {
      hapticLine: '',
      buttonsLog: [],
      learn: {},
      probes: [
        { id: 'sample', label: 'Probe', line: 'Sample probe: helper: no · webxr: no · gum: no' },
      ],
    },
    { hapticLine: '', buttonsLog: [], learn: {} },
    // the capture button in both states
    {
      hapticLine: '',
      buttonsLog: ['cap R 5 up 120 ms (B)'],
      learn: {},
      capture: { on: true, text: 'Capturing buttons (log only) · 21 s left · 3 presses' },
    },
  ];
  for (const st of states) {
    const r = D.toolsPage(st, measure);
    assert.equal(r.overflow, false);
    assert.deepEqual(fit(r.spec, { H: Math.round(1024 * 0.8), kind: 'debug', measure }), []);
  }
});

test('the Sets / Shots card is placed after its buttons (the hit test finds them first) but painted before them', () => {
  for (const cfg of [undefined, SHOTS_CFG]) {
    const spec = setsSpec({ all: [item(0), item(1)], page: 0 }, cfg, measure);
    const ops = opsOf(spec, cfg ? 'shots' : 'movesets').filter((o) => o.t === 'button');
    const idx = (id) => ops.findIndex((o) => o.id === id);
    assert.ok(
      idx('card:m0') > idx('name:m0') &&
        idx('card:m0') > idx('attach:m0') &&
        idx('card:m0') > idx('discard:m0'),
      'layout order',
    );
    const painted = paintOrder(ops).map((o) => o.id);
    for (const b of ['name:m0', 'attach:m0', 'discard:m0', 'card:m0-pill'])
      assert.ok(painted.indexOf('card:m0') < painted.indexOf(b), b + ' painted after its card');
    // the old order (as laid out) is what the check flags: the card's opaque box over the labels
    const old = ops.map((o) => ({ ...o, container: false }));
    assert.ok(
      labelProblems(old).some((p) => p.startsWith('covered name:m0 by card:m0')),
      'the checker sees the old bug',
    );
  }
});

test("labelPair / labelProblems: a light-on-light label fails, disabled ones are exempt, the tones are the painters'", () => {
  const op = (o) => ({
    t: 'button',
    id: 'x',
    box: { x: 0, y: 0, w: 100, h: 60 },
    shown: 'X',
    lines: ['X'],
    ...o,
  });
  assert.deepEqual(labelProblems([op({ style: 'plain' })]), []);
  assert.deepEqual(labelProblems([op({ widget: 'chip', on: true })]), []);
  const T = { ...op({ style: 'plain' }) };
  assert.equal(labelPair({ ...T, widget: 'tabs', on: false }).bg, PANEL_BG);
  // a fake light pair: text colour = fill
  const pair = labelPair(op({ widget: 'card' }));
  assert.ok(pair && pair.fg !== pair.bg);
  assert.deepEqual(
    labelProblems([op({ style: 'plain' }), op({ id: 'cover', widget: 'card', container: false })]),
    ['covered x by cover'],
  );
  assert.deepEqual(labelProblems([op({ style: 'plain', disabled: true })]), []);
});

test('every Debug page has Send report in its header; the Log page also a labelled row with the result', () => {
  for (const [name, kind, spec] of debugPages()) {
    const ids = spec.buttons.map((b) => b.id);
    assert.ok(ids.includes('report'), name + ' has the header Send report');
    assert.ok(
      opsOf(spec, kind).some((o) => o.id === 'report' && o.box.y < 112),
      name + ': in the header',
    );
  }
  const s = debugSpec({ info, all: [], report: { ok: false, text: 'HTTP 403' } }, measure);
  const row = s.buttons.find((b) => b.id === 'report-row');
  assert.equal(row.label, 'Send report');
  assert.equal(row.style, 'primary');
  const st = s.buttons.find((b) => b.id === 'report-state');
  assert.equal(st.label, 'Report failed: HTTP 403');
  assert.ok(st.static, 'the result is a label, never pressed');
  assert.equal(
    debugSpec({ info, all: [], report: { busy: true } }, measure).buttons.find(
      (b) => b.id === 'report-row',
    ).label,
    'Sending…',
  );
  assert.match(
    reportLine({ ok: true, text: '1 moveset, 0 shots' }).text,
    /^Report sent · 1 moveset/,
  );
  assert.equal(reportLine({ ok: false }).tone, 'err');
});

test("debugPress: tabs swap the page, the own tab stays, other = the sibling, report and close are the panel's", () => {
  assert.deepEqual(debugPress('log', 'tuning'), { act: 'show', tab: 'tuning' });
  assert.deepEqual(debugPress('tuning', 'tuning'), { act: 'stay' });
  assert.deepEqual(debugPress('sets', 'other'), { act: 'show', tab: 'shots' });
  assert.deepEqual(debugPress('shots', 'other'), { act: 'show', tab: 'sets' });
  assert.deepEqual(debugPress('shots', 'sets'), { act: 'show', tab: 'sets' });
  assert.deepEqual(debugPress('log', 'report'), { act: 'report' });
  assert.deepEqual(debugPress('sets', 'report-row'), { act: 'report' });
  assert.deepEqual(debugPress('tuning', 'close'), { act: 'close' });
  assert.deepEqual(debugPress('tuning', 't:phys.forceAmp:dec'), { act: 'page' });
  assert.deepEqual(debugPress('log', 'other'), { act: 'page' });
  assert.deepEqual(debugPress('log', 'tools'), { act: 'show', tab: 'tools' });
  assert.deepEqual(debugPress('tools', 'tools'), { act: 'stay' });
  assert.deepEqual(debugPress('tools', 'pr-sample'), { act: 'page' });
  assert.ok(DEBUG_TABS.includes('tools'));
  assert.equal(DEBUG_KIND.tools, 'debug');
  assert.deepEqual(Object.values(DEBUG_ALIAS).sort(), ['sets', 'shots', 'tuning']);
});

// the headset layout of before: the menu 14 deg / 0.95 m / -0.22, the Tuning page 28 deg / 1.2 m, Sets 0 deg / 1.1 m, Shots 14 deg / 1.1 m
const eye = [0, 1.6, 0];
const at = (yawDeg, d, dy) => {
  const y = (yawDeg * Math.PI) / 180,
    pos = [-Math.sin(y) * d, eye[1] + dy, -Math.cos(y) * d];
  return { pos, rot: [0, Math.sin(y / 2), 0, Math.cos(y / 2)] };
};
test('spawn: the old Debug pages opened behind the headset menu; clearTurn turns each clear of it', () => {
  const menu = { pos: at(14, 0.95, -0.22).pos, w: 0.8, h: 0.78 };
  for (const [name, pl] of [
    ['tuning', at(28, 1.2, -0.05)],
    ['sets', at(0, 1.1, -0.1)],
    ['shots', at(14, 1.1, -0.1)],
  ]) {
    const cand = { pos: pl.pos, w: 1.0, h: 0.8 };
    assert.ok(
      SP.overlaps(SP.angularBox(eye, cand), SP.angularBox(eye, menu)),
      name + ' was behind the menu',
    );
    const r = SP.clearTurn(eye, cand, [menu]);
    assert.ok(r.turn !== 0 && r.hits.length === 1, name);
    assert.ok(
      !SP.overlaps(SP.angularBox(eye, { ...cand, pos: r.pos }), SP.angularBox(eye, menu)),
      name + ' clear',
    );
    assert.ok(
      Math.abs(Math.hypot(r.pos[0], r.pos[2]) - Math.hypot(pl.pos[0], pl.pos[2])) < 1e-9,
      'same distance',
    );
    assert.equal(r.pos[1], pl.pos[1]);
  }
  assert.equal(
    SP.clearTurn(eye, { pos: at(-60, 1.25, -0.05).pos, w: 1.0, h: 0.8 }, [menu]).turn,
    0,
    'a clear spot stays',
  );
  assert.ok(
    ['debug', 'tuning', 'movesets', 'shots'].every(SP.isSpawnKind),
    'the Debug kinds are spawn kinds',
  );
});
