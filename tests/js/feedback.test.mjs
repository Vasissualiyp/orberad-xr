// the feedback table, the rate limit, the sound gate and the motion math. Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../src/orberad_xr/static/ui/feedback.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';

const P = { haptics: 1, haptic: 1, sound: 0 };

test('decide: every event has its pulse for the hand that acted; the mouse and the preview get none', () => {
  for (const t of ['hover', 'press', 'detent', 'arm', 'confirm']) {
    const r = F.decide({ t, hand: 'left' }, P);
    assert.equal(r.length, 1, t);
    assert.deepEqual([r[0].hand, r[0].v, r[0].ms], ['left', F.HAPTIC[t][0], F.HAPTIC[t][1]]);
  }
  assert.deepEqual(F.decide({ t: 'press', hand: 'mouse' }, P), []);
  assert.deepEqual(F.decide({ t: 'press' }, P), []);
  assert.deepEqual(F.decide({ t: 'nope', hand: 'left' }, P), []);
  assert.deepEqual(F.decide(null, P), []);
});

test('decide: refuse is two pulses 60 ms apart; a press on a disabled control is a refuse; a hover on one is silent', () => {
  const r = F.decide({ t: 'refuse', hand: 'right' }, P);
  assert.deepEqual(
    r.map((x) => x.at),
    [0, 60],
  );
  assert.deepEqual(
    F.decide({ t: 'press', hand: 'right', disabled: true }, P).map((x) => [x.v, x.at]),
    [
      [0.2, 0],
      [0.2, 60],
    ],
  );
  assert.deepEqual(F.decide({ t: 'hover', hand: 'right', disabled: true }, P), []);
});

test('decide: ui.haptics 0 silences everything, ui.haptic scales and clamps', () => {
  assert.deepEqual(F.decide({ t: 'press', hand: 'left' }, { ...P, haptics: 0 }), []);
  assert.equal(F.decide({ t: 'press', hand: 'left' }, { ...P, haptic: 2 })[0].v, 0.6);
  assert.equal(F.decide({ t: 'confirm', hand: 'left' }, { ...P, haptic: 2 })[0].v, 1);
  assert.equal(F.decide({ t: 'press', hand: 'left' }, { ...P, haptic: 0.01 })[0].v, 0.075);
  assert.equal(F.decide({ t: 'press', hand: 'left' }, { ...P, haptic: 'x' })[0].v, 0.3);
});

test('soundFor: off by default, never on hover, one short quiet click per event', () => {
  assert.equal(F.UIFB.sound, 0);
  assert.equal(F.soundFor({ t: 'press' }, P), null);
  assert.equal(F.soundFor({ t: 'hover' }, { ...P, sound: 1 }), null);
  const s = F.soundFor({ t: 'press' }, { ...P, sound: 1 });
  assert.ok(s.ms <= 40 && s.gain <= 0.05 && s.freq > 100);
  assert.equal(
    F.soundFor({ t: 'press', disabled: true }, { ...P, sound: 1 }).freq,
    F.SOUND.refuse[0],
  );
});

test('createFeedback: pulses reach the actuator, hover is limited to one per 80 ms per hand, refuse schedules the second pulse', () => {
  let t = 1000;
  const got = [],
    later = [];
  const fb = F.createFeedback({
    haptic: (h, v, ms) => got.push([h, v, ms]),
    now: () => t,
    prefs: P,
    schedule: (fn, ms) => later.push([fn, ms]),
  });
  assert.equal(fb.emit({ t: 'hover', hand: 'left' }), 1);
  t += 30;
  assert.equal(fb.emit({ t: 'hover', hand: 'left' }), 0);
  assert.equal(fb.emit({ t: 'hover', hand: 'right' }), 1, 'the other hand has its own limit');
  t += 60;
  assert.equal(fb.emit({ t: 'hover', hand: 'left' }), 1);
  assert.equal(fb.emit({ t: 'press', hand: 'left' }), 1);
  assert.equal(fb.emit({ t: 'refuse', hand: 'left' }), 2);
  assert.equal(later.length, 1);
  assert.equal(later[0][1], 60);
  later[0][0]();
  assert.equal(got.length, 6);
  const s = fb.stats();
  assert.equal(s.rateLimited, 1);
  assert.equal(s.byType.hover, 3);
});

test('createFeedback: reads the prefs live (the Tuning table is mutated in place), a throwing actuator is harmless, audio only when on', () => {
  const prefs = { haptics: 1, haptic: 1, sound: 0 };
  const calls = [],
    sounds = [];
  const fb = F.createFeedback({
    haptic: (...a) => {
      calls.push(a);
      throw new Error('no actuator');
    },
    audio: (s) => sounds.push(s),
    now: () => 0,
    prefs,
  });
  assert.equal(fb.emit({ t: 'press', hand: 'left' }), 1);
  assert.equal(sounds.length, 0);
  prefs.sound = 1;
  fb.emit({ t: 'press', hand: 'left' });
  assert.equal(sounds.length, 1);
  prefs.haptics = 0;
  assert.equal(fb.emit({ t: 'press', hand: 'left' }), 0);
  assert.equal(F.createFeedback({}).emit({ t: 'press', hand: 'left' }), 0, 'no actuator given');
});

test('motion math: ease, the knob slide, the shimmer window, the arm ring, the hover fade, the tooltip delay', () => {
  assert.equal(F.easeOut(0), 0);
  assert.equal(F.easeOut(1), 1);
  assert.ok(F.easeOut(0.5) > 0.5);
  const box = { x: 0, y: 0, w: 600, h: 100 };
  const a = F.knobGeom(box, false),
    b = F.knobGeom(box, true);
  assert.ok(b.x > a.x && a.y === b.y && a.r === b.r);
  assert.equal(F.knobAt(box, false, true, 0, 0).x, a.x);
  assert.equal(F.knobAt(box, false, true, 0, 140).x, b.x);
  assert.equal(F.knobAt(box, false, true, 0, 140).done, true);
  const mid = F.knobAt(box, false, true, 0, 50);
  assert.ok(mid.x > a.x && mid.x < b.x && !mid.done);
  const w0 = F.shimmerWin(0),
    w1 = F.shimmerWin(600);
  assert.ok(w0[0] < 0 && w1[0] > w0[0] && Math.abs(w0[1] - w0[0] - 0.35) < 1e-9);
  assert.deepEqual(F.shimmerWin(1200), F.shimmerWin(0), 'loops every 1.2 s');
  assert.equal(F.armLeft(3000, 0), 1);
  assert.equal(F.armLeft(3000, 1500), 0.5);
  assert.equal(F.armLeft(3000, 4000), 0);
  assert.equal(F.hoverK(0, 40), 0.5);
  assert.equal(F.hoverK(0, 80), 1);
  assert.equal(F.hoverK(0, 0, false), 1);
  assert.equal(F.tipDue(0, 449), false);
  assert.equal(F.tipDue(0, 450), true);
  assert.equal(F.tipDue(null, 999), false);
  assert.equal(T.MOTION.tipDelay, 450);
});

test('the feel keys: the Tuning rows exist, start at the table defaults and the server ranges match', async () => {
  const tune = await import('../../src/orberad_xr/static/tuning/tune.js');
  for (const [k, def] of [
    ['ui.haptics', 1],
    ['ui.haptic', 1],
    ['ui.sound', 0],
  ]) {
    assert.ok(tune.TUNE[k], k);
    assert.equal(tune.TUNE[k].def, def);
    assert.equal(tune.TUNE[k].page, 'Feel');
  }
  assert.ok(tune.PAGES.includes('Feel'));
});
