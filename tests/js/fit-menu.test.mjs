// the menu, Debug, Tuning, Movesets / Screenshots pages and the small panels of ctl/: layout, paging, fit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { menuPage, menuSpec, roomRow, menuHelpRows } from '../../src/orberad_xr/static/menu/menu.js';
import {
  ID_TABLE,
  toastSpec,
  roomPromptSpec,
  exitSpec,
  FIT_CASES,
  CTL_CASES,
  toneOfText,
  lockHintSpec,
  lockHintState,
} from '../../src/orberad_xr/static/menu/fit.js';
import {
  debugPage,
  debugSpec,
  logTone,
  armStep,
  tabGo,
} from '../../src/orberad_xr/static/menu/debug.js';
import {
  tuneSubs,
  tuneSpec,
  tunePress,
  stepsOf,
  DETENT_MAX,
  snapTune,
  topicsPage,
  changedIn,
} from '../../src/orberad_xr/static/menu/tuning.js';
import { setsPage, SHOTS_CFG } from '../../src/orberad_xr/static/menu/movesets.js';
import { PAGES, KEYS, TUNE } from '../../src/orberad_xr/static/tuning/tune.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { audit as UI_audit } from '../../src/orberad_xr/static/ui/audit.js';
import { layout } from '../../src/orberad_xr/static/ui/ui.js';
import { measure, LONG, checkCase } from './fitkit.mjs';

const audit = (spec, kind, w, h) => {
  const H = Math.round((1024 * h) / w);
  return UI_audit(layout(spec, { W: 1024, H, kind, measure }), { W: 1024, H, kind });
};
const ids = (spec) => spec.buttons.map((b) => b.id);

test('menu: every id of the old menu is still a button or dispatches, in its place', () => {
  const r = menuPage(
    {
      mode: 'ar',
      aim: 'ray',
      wrist: 'left',
      side: 'front',
      glass: 70,
      room: { label: 'Room  ·  no room  ›', accent: true },
    },
    measure,
  );
  assert.deepEqual(
    ids(r.spec).filter((x) => !x.startsWith('lab-')),
    [
      'help',
      'hide',
      'recenter',
      'bring',
      'motion',
      'debug',
      'side-here',
      'side-front',
      'side-left',
      'side-right',
      'side-behind',
      'side-up',
      'aim-ray',
      'aim-gravity',
      'aim-alyx',
      'glass-bar',
      'wrist-left',
      'wrist-right',
      'page-room',
      'exit',
    ],
  );
  assert.equal(r.overflow, false);
  for (const id of ID_TABLE['xr-menu'].kept) assert.ok(ids(r.spec).includes(id), id);
  const by = Object.fromEntries(r.spec.buttons.map((b) => [b.id, b]));
  assert.ok(
    by.exit.y > by['page-room'].y &&
      by['page-room'].y > by['glass-bar'].y &&
      by['glass-bar'].y > by['aim-ray'].y &&
      by['aim-ray'].y > by['side-here'].y &&
      by['side-here'].y > by.recenter.y,
    'rows top to bottom',
  );
  assert.equal(by['side-front'].on, true);
  assert.equal(by['side-here'].on, false, 'Here is an action, never selected');
  assert.equal(by.exit.style, 'danger');
  assert.equal(by['page-room'].widget, 'navrow');
  assert.equal(by['page-room'].pill.tone, 'warn');
  assert.equal(by.hide.widget, 'icon');
  assert.ok(by.help.tip && by.hide.tip, 'icon-only header buttons have a tip');
  assert.equal(
    r.spec.buttons.filter((b) => b.style === 'primary').length,
    0,
    'no primary: the state is never an emphasis',
  );
});

test('menu: the segmented rows follow the state; Glass is a stepped bar with a default mark and its value in the label', () => {
  const by = (s) => Object.fromEntries(menuSpec(s, measure).buttons.map((b) => [b.id, b]));
  const a = by({ aim: 'alyx', wrist: 'right', glass: 40 });
  assert.equal(a['aim-alyx'].on, true);
  assert.equal(a['aim-ray'].on, false);
  assert.equal(a['wrist-right'].on, true);
  assert.equal(a['wrist-left'].on, false);
  assert.equal(a['glass-bar'].widget, 'slider');
  assert.equal(a['glass-bar'].steps, 10);
  assert.equal(a['glass-bar'].value, 0.4);
  assert.equal(a['glass-bar'].valueText, '40 %');
  assert.equal(a['glass-bar'].def, 0.7);
  assert.equal(by({ aim: 'bogus' })['aim-ray'].on, true, 'an unknown aim is Ray');
  assert.equal(by({ glass: 250 })['glass-bar'].value, 1);
});

test('menu: Motion and Debug are tiles in the selected look while on; the room row is optional and parsed from the state label', () => {
  const by = (s) => Object.fromEntries(menuSpec(s, measure).buttons.map((b) => [b.id, b]));
  assert.equal(by({ motion: false }).motion.on, true);
  assert.equal(by({ motion: true }).motion.on, false);
  assert.equal(by({ debugOn: true }).debug.on, true);
  assert.equal(by({ debugOn: false }).debug.on, false);
  assert.ok(!('page-room' in by({})));
  const rr = roomRow({ label: 'Room  ·  Sample · aligned  ›' });
  assert.deepEqual(
    [rr.title, rr.sub, rr.pill.text, rr.pill.tone],
    ['Room', 'Sample', 'aligned', 'ok'],
  );
  assert.equal(roomRow({ label: 'Room  ·  Sample · not aligned  ›' }).pill.tone, 'warn');
  assert.equal(
    roomRow({ label: 'Room  ·  Sample · not calibrated  ›' }).pill.text,
    'not calibrated',
  );
  assert.equal(roomRow({ label: 'Room  ·  no room  ›' }).pill.text, 'no room');
  assert.equal(
    menuSpec({ room: { label: 'Room  ·  no room  ›' }, mode: 'ar' }, measure).buttons.find(
      (b) => b.id === 'page-room',
    ).pill.tone,
    'warn',
  );
});

test('menu: help is a page of its own with a glyph row per line and a way back; the old five lines are gone from the main page', () => {
  const main = menuSpec({ mode: 'ar', aim: 'gravity' }, measure);
  assert.ok(
    !main.rows.some((r) => /Trigger|Grip|stick/i.test(r.text)),
    'no help paragraph on the main page',
  );
  const h = menuPage({ mode: 'ar', aim: 'alyx', wrist: 'right', help: true }, measure);
  assert.equal(h.overflow, false);
  assert.deepEqual(
    (h.spec.icons || []).map((i) => i.name),
    ['btn-trigger', 'btn-grip', 'btn-stickclick', 'btn-grip', 'btn-ax'],
  );
  assert.ok(ids(h.spec).includes('help-back') && ids(h.spec).includes('hide'));
  assert.equal(menuHelpRows('ray', 'left').length, 5);
  assert.match(menuHelpRows('ray', 'right')[4].text, /right wrist/);
  assert.deepEqual(audit(h.spec, 'menu', 0.8, 0.78), []);
});

test('menu: the notice is a warn card, not red body text; the lite flag is a chip', () => {
  const s = menuSpec(
    { mode: 'vr', notice: 'No controllers or hands detected', lite: true },
    measure,
  );
  assert.equal(s.banner, null);
  assert.ok(
    s.rows.some(
      (r) => r.text === 'No controllers or hands detected' && r.colour === T.TONE.warn.fg,
    ),
  );
  assert.equal(s.chip.text, 'lite');
});

test('debug: tabs, one footer row (transport + the log icons), as many log lines as fit; the readouts come first', () => {
  const all = Array.from({ length: 400 }, (_, i) => 'log line ' + i);
  const r = debugPage(
    {
      info: { build: 'abc1234', mode: 'ar' },
      all,
      scroll: 0,
      summary: '2 slots',
      rec: { active: false, elapsed: 0, count: 2 },
      shot: { left: 0, count: 0 },
    },
    measure,
  );
  assert.deepEqual(
    ids(r.spec)
      .filter((x) => !x.endsWith('-n'))
      .sort(),
    [
      'bare',
      'clear',
      'close',
      'down',
      'log',
      'mark',
      'record',
      'report',
      'report-row',
      'report-state',
      'sets',
      'shot',
      'shots',
      'tools',
      'tuning',
      'up',
    ].sort(),
  );
  for (const id of ID_TABLE['xr-debug'].kept) assert.ok(ids(r.spec).includes(id), id);
  assert.ok(r.lines >= 3 && r.lines <= 14, 'lines ' + r.lines);
  assert.equal(r.overflow, false);
  assert.ok(/^build abc1234/.test(r.spec.rows[0].text), 'the build id is the first readout');
  const logRows = r.spec.rows.filter((x) => /^log line/.test(x.text));
  assert.equal(logRows.length, r.lines);
  assert.equal(logRows.at(-1).text, 'log line 399', 'the tail');
  assert.deepEqual(
    debugPage({ info: {}, all, scroll: 0, rec: { active: false, elapsed: 0, count: 2 } }, measure)
      .spec.buttons.filter((b) => b.widget === 'tabs')
      .map((b) => [b.id, b.on, b.count]),
    [
      ['log', true, undefined],
      ['tuning', false, undefined],
      ['sets', false, 2],
      ['shots', false, undefined],
      ['tools', false, undefined],
    ],
  );
  assert.deepEqual(audit(r.spec, 'debug', 1.0, 0.8), []);
  const r2 = debugPage({ info: {}, all, scroll: 20 }, measure);
  assert.equal(r2.spec.rows.filter((x) => /^log line/.test(x.text)).at(-1).text, 'log line 379');
  assert.ok(r2.spec.buttons.find((b) => b.id === 'mark').disabled, 'Mark waits for a recording');
});

test('debug: a recording and a countdown change the labels, the tones and the header pill; log lines are tinted by category', () => {
  const s = debugSpec(
    {
      info: {},
      all: ['  1.0s err     boom', '  2.0s space   fine', '  3.0s frame gap 900'],
      rec: { active: true, elapsed: 59000, count: 3 },
      shot: { left: 10, count: 1 },
    },
    measure,
  );
  const by = Object.fromEntries(s.buttons.map((b) => [b.id, b]));
  assert.equal(by.record.label, 'Stop 59 s');
  assert.equal(by.record.style, 'danger');
  assert.equal(by.mark.disabled, false);
  assert.equal(by.shot.label, 'Shot 10');
  assert.equal(by.shot.style, 'danger');
  assert.equal(by.sets.count, 3);
  assert.equal(by.shots.count, 1);
  assert.equal(s.chip.text, 'REC 59 s');
  const col = (t) => s.rows.find((r) => r.text.includes(t)).colour;
  assert.equal(col('boom'), T.TONE.err.fg);
  assert.equal(col('fine'), '#b8c0d0');
  assert.equal(col('gap'), T.TONE.warn.fg);
  assert.equal(logTone('  1.0s crash   x'), 'err');
  assert.equal(logTone('plain'), null);
});

test('tuning: every page and sub-screen fits with every value changed; prev/next are always there; no slider is lost', () => {
  for (const p of PAGES) {
    const keys = KEYS.filter((k) => TUNE[k].page === p);
    const subs = tuneSubs(p, measure);
    assert.deepEqual(subs.flat(), keys, p + ': every slider on exactly one screen, in order');
    const all = Object.fromEntries(keys.map((k) => [k, TUNE[k].max]));
    subs.forEach((sub, i) => {
      const t = tuneSpec(p, all, i, measure);
      assert.equal(t.overflow, false, `${p} ${i}`);
      assert.deepEqual(t.keys, sub);
      assert.deepEqual(audit(t.spec, 'tuning', 1.0, 0.8), [], `${p} ${i}`);
      for (const k of sub)
        for (const part of ['dec', 'inc', 'reset'])
          assert.ok(ids(t.spec).includes(`t:${k}:${part}`), k + part);
      for (const id of ['prev', 'next', 'resetAll', 'copy', 'close'])
        assert.ok(ids(t.spec).includes(id), id);
    });
  }
  assert.ok(
    tuneSubs('Throw', measure).length >= 2,
    'a page with 10 sliders is split (they used to draw under the footer)',
  );
});

test('tuning: the sub-screens do not re-flow when a value changes, and the title says which screen', () => {
  const p = 'Throw';
  const a = tuneSubs(p, measure),
    n = a.length;
  const t = tuneSpec(p, {}, 1, measure);
  assert.match(t.spec.title, new RegExp(`Tuning · ${p} \\(2/${n}\\)`));
  assert.deepEqual(tuneSubs(p, measure), a);
  assert.equal(tuneSpec('Aim', {}, 0, measure).spec.title, 'Tuning · Aim');
  assert.equal(tuneSpec(p, {}, 99, measure).sub, n - 1, 'a screen index is clamped');
});

test('tunePress still maps ids to values / nav (unchanged behaviour)', () => {
  assert.deepEqual(tunePress('prev', {}), { nav: 'prev' });
  assert.equal(tunePress('t:nope:inc', {}).nav, null);
  const r = tunePress('t:alyx.coneDeg:inc', {});
  assert.equal(r.changed, 'alyx.coneDeg');
  assert.ok(r.values['alyx.coneDeg'] > TUNE['alyx.coneDeg'].def);
});

test('sets: one card per item (thumbnail, name, sub, pill, Name / Attach / Discard); tabs; the pager only when paged; paging by what fits', () => {
  const mk = (i) => ({
    id: 'm' + i,
    attach: i % 2 === 0,
    sent: i === 1,
    name: 'moveset ' + i + ' ' + LONG.name,
    dur: 59000,
    n: 1234,
    marks: [1],
    meta: { aim: 'ray' },
  });
  const r = setsPage(
    { all: Array.from({ length: 12 }, (_, i) => mk(i)), page: 1, counts: { sets: 12, shots: 2 } },
    SHOTS_CFG && {
      ...SHOTS_CFG,
      kind: 'movesets',
      own: 'sets',
      other: 'shots',
      cardSub: (m) => m.dur / 1000 + ' s',
    },
    measure,
  );
  assert.ok(r.per >= 2 && r.per <= 5, 'per ' + r.per);
  assert.equal(r.pages, Math.ceil(12 / r.per));
  assert.equal(r.page, 1);
  const got = ids(r.spec);
  for (const id of ['prev', 'next', 'other', 'close', 'log', 'tuning', 'sets'])
    assert.ok(got.includes(id), id);
  for (const k of ['name:', 'attach:', 'discard:'])
    assert.equal(got.filter((x) => x.startsWith(k)).length, r.per, k);
  assert.ok(got.includes('name:m' + r.per), 'page 2 starts at its first item');
  assert.equal(r.spec.chip.text, `2 / ${r.pages}`);
  const by = Object.fromEntries(r.spec.buttons.map((b) => [b.id, b]));
  assert.equal(by['card:m' + r.per].static, true, 'a card is a container: it does not press');
  assert.equal(by['tab-n'], undefined);
  assert.equal(by.sets.on, true);
  assert.equal(by.sets.count, 12);
  assert.equal(by.other.count, 2, 'the sibling tab keeps the old id');
  assert.deepEqual(audit(r.spec, 'movesets', 1.0, 0.8), []);
  assert.equal(
    setsPage({ all: [], page: 9 }, SHOTS_CFG, measure).page,
    0,
    'a page past the end is clamped',
  );
  const one = setsPage(
    { all: Array.from({ length: 2 }, (_, i) => mk(i)), page: 5 },
    undefined,
    measure,
  );
  assert.equal(one.page, 0);
  assert.ok(!ids(one.spec).includes('prev'), 'no pager for one page');
  assert.equal(one.spec.chip, null);
});

test('sets: Discard shows the two-press ring (armed look, a Discard? word); Name shows a recording; the pill says attached / sent / not attached', () => {
  const m = { id: 'a', name: 'moveset 1', attach: true, dur: 1000, n: 5 };
  const by = (s) =>
    Object.fromEntries(
      setsPage(
        { all: [m, { ...m, id: 'b', attach: false }, { ...m, id: 'c', sent: true }], ...s },
        undefined,
        measure,
      ).spec.buttons.map((b) => [b.id, b]),
    );
  assert.equal(by({})['discard:a'].widget, 'icon');
  const armed = by({ arm: 'a' });
  assert.equal(armed['discard:a'].armed, true);
  assert.equal(armed['discard:a'].style, 'danger');
  assert.equal(armed['discard:b'].armed, undefined);
  assert.equal(by({ naming: 'a' })['name:a'].label, 'Stop: name');
  const pill = (x) =>
    setsPage({ all: [{ ...m, ...x }] }, undefined, measure).spec.buttons.find(
      (b) => b.id === 'card:a-pill',
    );
  assert.deepEqual(
    [pill({}), pill({ attach: false }), pill({ sent: true })].map((b) => [b.label, b.tone]),
    [
      ['attached', 'info'],
      ['not attached', 'idle'],
      ['sent', 'ok'],
    ],
  );
  assert.equal(by({})['attach:a'].on, true);
  assert.equal(by({})['attach:b'].on, false);
});

test('sets: the empty state is an icon with a title, one line and the tabs', () => {
  const r = setsPage({ all: [], counts: { sets: 0, shots: 0 } }, SHOTS_CFG, measure);
  assert.ok(r.spec.icons.some((i) => i.id === 'empty-icon'));
  assert.ok(r.spec.rows.some((x) => x.text === 'No screenshots yet'));
  assert.ok(ids(r.spec).includes('shots') && ids(r.spec).includes('other'));
  assert.ok(
    r.spec.rows.every((x) => x.x + measure(x.text, x.size, x.weight, x.family) <= 1024 - 24),
  );
});

test('armStep: the first press arms for the window, a second inside it fires, another id or a late press arms again', () => {
  const a = armStep(null, 'x', 1000, 3000);
  assert.deepEqual(a, { arm: { id: 'x', until: 4000 }, fire: false });
  assert.deepEqual(armStep(a.arm, 'x', 3999), { arm: null, fire: true });
  assert.equal(armStep(a.arm, 'x', 4000).fire, false);
  assert.equal(armStep(a.arm, 'y', 2000).fire, false);
  assert.equal(armStep(a.arm, 'y', 2000).arm.id, 'y');
});

test('tabGo: the own tab does nothing, the others go through showTab (or the old openers)', () => {
  const calls = [];
  assert.equal(tabGo({ showTab: (n) => calls.push(n) }, 'log', 'log'), false);
  assert.equal(tabGo({ showTab: (n) => calls.push(n) }, 'log', 'shots'), true);
  assert.deepEqual(calls, ['shots']);
  const old = [];
  assert.equal(
    tabGo({ openTuning: () => old.push('t'), openMovesets: () => old.push('s') }, 'log', 'tuning'),
    true,
  );
  assert.equal(
    tabGo({ openTuning: () => old.push('t'), openMovesets: () => old.push('s') }, 'log', 'sets'),
    true,
  );
  assert.equal(tabGo({}, 'log', 'shots'), false);
  assert.deepEqual(old, ['t', 's']);
});

test('toast, room prompt and exit pill specs', () => {
  const t = toastSpec(['a', 'b']);
  assert.equal(t.variant, 'toast');
  assert.equal(t.banner, null);
  assert.equal(t.sub, 'b');
  const rp = roomPromptSpec({ state: 'unaligned', prompt: 'Room X is not aligned.' }, measure);
  assert.deepEqual(ids(rp), ['calibrate', 'later']);
  assert.equal(rp.buttons[0].label, 'Align now');
  assert.equal(
    roomPromptSpec({ state: 'uncalibrated', prompt: 'p' }, measure).buttons[0].label,
    'Calibrate now',
  );
  assert.ok(
    rp.buttons.every((b) => b.h >= T.ctrlMin('room-prompt')),
    'the small panel gets taller buttons, not sub-4 cm targets',
  );
  assert.equal(exitSpec().buttons[0].id, 'exit');
});

test('FIT_CASES of menu/fit: every case runs and is clean', () => {
  assert.ok(FIT_CASES.length > 60);
  for (const c of FIT_CASES.concat(CTL_CASES)) assert.deepEqual(checkCase(c), [], c.id);
});

test('tuning: every slider is a bar with fine - / + and a reset; steps give detents, the default has a mark, a changed value is flagged', () => {
  const k = 'alyx.coneDeg',
    r = TUNE[k];
  const t = tuneSpec('Alyx pull', { [k]: 40 }, 0, measure);
  const by = Object.fromEntries(t.spec.buttons.map((b) => [b.id, b]));
  assert.equal(by[`t:${k}:bar`].widget, 'slider');
  assert.equal(by[`t:${k}:bar`].value, (40 - r.min) / (r.max - r.min));
  assert.equal(by[`t:${k}:bar`].def, (r.def - r.min) / (r.max - r.min));
  assert.equal(by[`t:${k}:bar`].steps, undefined, 'a 55-step range has no ticks');
  const few = KEYS.find((x) => stepsOf(x) <= DETENT_MAX && stepsOf(x) > 2);
  const fs = tuneSubs(TUNE[few].page, measure).findIndex((c) => c.includes(few));
  assert.equal(
    tuneSpec(TUNE[few].page, {}, fs, measure).spec.buttons.find((b) => b.id === `t:${few}:bar`)
      .steps,
    stepsOf(few),
  );
  assert.equal(by[`t:${k}:reset`].disabled, false);
  assert.equal(
    t.spec.buttons.find((b) => b.id === 't:alyx.tiltDeg:reset').disabled,
    true,
    'nothing to reset',
  );
  assert.match(
    t.spec.rows.map((x) => x.text).join(' '),
    /Alyx pull cone \(deg\) · 40 \(default 25\)/,
  );
  assert.equal(t.spec.chip.text, '1 changed');
  assert.equal(tuneSpec('Alyx pull', {}, 0, measure).spec.chip.text, 'defaults');
  // a long range has no detent ticks (and so no detent haptic): no `steps` on the bar
  const big = KEYS.find((x) => stepsOf(x) > DETENT_MAX);
  assert.ok(big, 'there is a key with many steps');
  assert.equal(
    tuneSpec(
      TUNE[big].page,
      {},
      tuneSubs(TUNE[big].page, measure).findIndex((c) => c.includes(big)),
      measure,
    ).spec.buttons.find((b) => b.id === `t:${big}:bar`).steps,
    undefined,
  );
  for (const id of ['prev', 'next', 'close'])
    assert.equal(t.spec.buttons.find((b) => b.id === id).widget, 'icon', id + ' is a header icon');
  assert.equal(t.spec.buttons.find((b) => b.id === 'topics').sym, 'grid');
  assert.deepEqual(
    t.spec.buttons.filter((b) => b.widget === 'tabs').map((b) => b.id),
    ['log', 'tuning', 'sets', 'shots', 'tools'],
  );
});

test('tuning: the Reset all button wears the armed look while its ring runs; it is the only danger style on the page', () => {
  const by = (v, armed) =>
    Object.fromEntries(tuneSpec('Aim', v, 0, measure, armed).spec.buttons.map((b) => [b.id, b]));
  assert.equal(by({ 'aim.x': 1 }, true).resetAll.label, 'Reset?');
  assert.equal(by({ 'aim.x': 1 }, true).resetAll.armed, true);
  assert.equal(by({}, false).resetAll.style, 'ghost');
  assert.equal(by({ 'alyx.coneDeg': 40 }, false).resetAll.label, 'Reset all');
});

test('tunePress: the new set form snaps to the key step and clamps; the old seg form still works', () => {
  const k = 'alyx.coneDeg',
    r = TUNE[k];
  assert.equal(tunePress(`t:${k}:set:33.4`, {}).values[k], 33);
  assert.equal(tunePress(`t:${k}:set:999`, {}).values[k], r.max);
  assert.equal(tunePress(`t:${k}:set:-5`, {}).values[k], r.min);
  assert.equal(
    tunePress(`t:${k}:set:${r.def}`, { [k]: 40 }).values[k],
    undefined,
    'the default is not stored',
  );
  assert.equal(tunePress(`t:${k}:seg:9`, {}).values[k], r.max);
  assert.equal(tunePress('t:phys.forceAmp:set:0.35', {}).values['phys.forceAmp'], 0.35);
  assert.equal(snapTune(k, 'x'), null);
  assert.equal(snapTune('nope', 1), null);
});

test('tuning topics: a chip per topic, the current one selected, a dot where something changed; Topics and Back are the same id', () => {
  const p = topicsPage({ 'alyx.coneDeg': 40 }, 3, { sets: 2 }, measure);
  assert.equal(p.overflow, false);
  const topics = p.spec.buttons.filter((b) => /^topic-\d+$/.test(b.id));
  assert.equal(topics.length, PAGES.length);
  assert.equal(topics[3].on, true);
  assert.equal(topics[0].on, false);
  assert.ok(topics[0].dot && !topics[1].dot, 'only Alyx pull has a changed value');
  assert.equal(changedIn('Alyx pull', { 'alyx.coneDeg': 40 }), 1);
  assert.ok(p.spec.buttons.some((b) => b.id === 'topics' && b.sym === 'back'));
  assert.deepEqual(audit(p.spec, 'tuning', 1.0, 0.8), []);
});

test('toast: one line is a tone pill (words guess the tone); several lines stay plain; the lock strip is static chips with the controller glyphs', () => {
  assert.equal(toneOfText('Saved "moveset 1"'), 'ok');
  assert.equal(toneOfText('Too short: nothing saved'), 'warn');
  assert.equal(toneOfText('Upload failed'), 'err');
  assert.equal(toneOfText('Hello'), 'info');
  const one = toastSpec(['Saved "x"']);
  assert.equal(one.variant, 'toast');
  assert.equal(one.tone, 'ok');
  assert.ok(one.sym);
  assert.equal(toastSpec(['a'], { tone: 'err' }).tone, 'err');
  assert.equal(toastSpec(['a'], { plain: true }).tone, undefined);
  const lk = lockHintSpec({ t: true }, true, measure);
  assert.deepEqual(
    lk.buttons.map((b) => b.id),
    ['lock-state', 'lock-upright', 'lock-facing'],
  );
  assert.deepEqual(
    lk.buttons.map((b) => b.sym || null),
    [null, 'btn-by', 'btn-ax'],
  );
  assert.ok(
    lk.buttons.every((b) => b.static),
    'hints are not buttons',
  );
  assert.deepEqual(
    lk.buttons.map((b) => b.on),
    [true, true, false],
  );
  assert.match(lk.buttons[0].label, /upright/);
  assert.equal(lockHintSpec({}, false, measure).buttons.length, 1);
  assert.match(lockHintState({}, false), /vertical/);
});
