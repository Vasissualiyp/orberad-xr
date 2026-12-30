// the haptics table, the per-hand limiter, the actuator detection and the agent / sphere distinction.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENTS,
  HAP,
  pulsesFor,
  kindEvent,
  createLimiter,
  createHaptics,
  METHODS,
} from '../../src/orberad_xr/static/input/haptic.js';
import { playOn, actuatorOf, methodsOf } from '../../src/orberad_xr/static/input/actuator.js';
import { TUNE } from '../../src/orberad_xr/static/tuning/tune.js';

const fakePad = (log, hand) => ({
  hapticActuators: [
    {
      pulse: (v, ms) => {
        log.push({ hand, v, ms });
        return Promise.resolve(true);
      },
    },
  ],
});

test('haptics: every event has a sane row and a Tuning row; defaults on at moderate strength', () => {
  for (const [n, [v, ms, k, gap, min]] of Object.entries(EVENTS)) {
    assert.ok(v > 0 && v <= 1 && ms > 0 && ms <= 80 && k >= 1 && k <= 3 && gap >= 0 && min >= 0, n);
    assert.ok(TUNE['hap.' + n], 'tuning row for ' + n);
    assert.equal(TUNE['hap.' + n].def, v);
  }
  assert.equal(TUNE['hap.on'].def, 1);
  assert.equal(TUNE['hap.gain'].def, 1);
  assert.equal(HAP.carry, 1);
  assert.ok(EVENTS.throw[0] > EVENTS.release[0] && EVENTS.release[0] > EVENTS.hover[0]);
  assert.ok(EVENTS.carry[0] <= 0.05, 'carrying is very light');
  assert.equal(EVENTS.refuse[2], 2, 'a refusal is a double pulse');
});

test('haptics: an agent is a sharp strong double tick, a sphere a soft longer single pulse', () => {
  const a = pulsesFor('agent'),
    s = pulsesFor('sphere');
  assert.equal(a.length, 2);
  assert.equal(s.length, 1);
  assert.ok(a[0].v >= 0.55 && a[0].ms <= 30, JSON.stringify(a));
  assert.ok(s[0].v <= 0.3 && s[0].ms >= 35, JSON.stringify(s));
  assert.ok(a[1].at > a[0].ms, 'two distinct ticks');
  assert.equal(kindEvent('agent'), 'agent');
  assert.equal(kindEvent('group'), 'sphere');
  assert.equal(kindEvent('agent', true), 'grabAgent');
  assert.equal(kindEvent('group', true), 'grabSphere');
  assert.equal(kindEvent('panel'), 'target');
  assert.equal(kindEvent('box', true), 'grab');
  assert.ok(pulsesFor('grabAgent')[0].v > pulsesFor('grabSphere')[0].v);
  assert.ok(pulsesFor('grabSphere')[0].ms > pulsesFor('grabAgent')[0].ms);
});

test('haptics: the master switch, the gain, the per-event intensity and the carry switch', () => {
  assert.deepEqual(pulsesFor('press', { ...HAP, on: 0 }), []);
  assert.equal(pulsesFor('press', { ...HAP, gain: 2 })[0].v, 0.6);
  assert.equal(pulsesFor('throw', { ...HAP, gain: 2 })[0].v, 1, 'clamped to 1');
  assert.equal(pulsesFor('press', { ...HAP, pressV: 0.5 })[0].v, 0.5);
  assert.deepEqual(pulsesFor('press', { ...HAP, pressV: 0 }), [], 'an event at 0 is off');
  assert.deepEqual(pulsesFor('carry', { ...HAP, carry: 0 }), []);
  assert.deepEqual(pulsesFor('nope'), []);
});

test('haptics: the limiter keeps a hand from spamming while the ray sweeps, per hand and per event', () => {
  const L = createLimiter();
  assert.ok(L.allow('right', 'agent', 0.6, 0));
  assert.ok(!L.allow('right', 'agent', 0.6, 50), 'same event within its minMs');
  assert.ok(L.allow('left', 'agent', 0.6, 50), 'the other hand is free');
  assert.ok(L.allow('right', 'agent', 0.6, 200));
  // a weaker pulse right after a stronger one on the same hand is dropped; a stronger one is not
  const M = createLimiter();
  assert.ok(M.allow('right', 'throw', 0.7, 1000));
  assert.ok(!M.allow('right', 'release', 0.3, 1010));
  assert.ok(M.allow('right', 'pull', 0.8, 1012));
  assert.ok(M.allow('right', 'release', 0.3, 1100));
});

test('haptics: the driver pulses the hand involved, hover fires on ENTER only, never throws', () => {
  const log = [],
    lines = [];
  let t = 0;
  const hx = createHaptics({
    padOf: (h) => fakePad(log, h),
    log: (k, l) => lines.push(l),
    now: () => t,
    schedule: (fn) => fn(),
  });
  assert.equal(hx.emit('press', 'right'), 1);
  assert.deepEqual(
    log.map((x) => x.hand),
    ['right'],
  );
  assert.equal(hx.emit('press', 'mouse'), 0, 'no controller, nothing');
  log.length = 0;
  t = 1000;
  assert.equal(hx.hover('left', { kind: 'agent', id: 'a1' }), 2);
  t = 1300;
  assert.equal(hx.hover('left', { kind: 'agent', id: 'a1' }), 0, 'still the same target: nothing');
  assert.equal(hx.hover('left', { kind: 'group', id: 'g1' }), 1);
  assert.deepEqual(
    log.map((x) => [x.hand, x.v, x.ms]),
    [
      ['left', 0.6, 25],
      ['left', 0.6, 25],
      ['left', 0.25, 40],
    ],
  );
  t = 1700;
  hx.hover('left', null);
  log.length = 0;
  t = 2000;
  assert.equal(
    hx.hover('left', { kind: 'group', id: 'g1' }),
    1,
    'left and came back = a new enter',
  );
  // a pad without actuators, a throwing actuator: no throw out of the driver
  const bad = createHaptics({
    padOf: () => ({
      hapticActuators: [
        {
          pulse: () => {
            throw new Error('x');
          },
        },
      ],
    }),
    now: () => 0,
  });
  assert.doesNotThrow(() => bad.emit('press', 'right'));
  const none = createHaptics({ padOf: () => null, now: () => 0 });
  assert.doesNotThrow(() => none.emit('grab', 'left'));
  assert.equal(none.stats().none, 1);
  // vibrationActuator fallback
  const fx = [];
  assert.equal(
    playOn(
      {
        vibrationActuator: {
          effects: ['dual-rumble'],
          playEffect: (k, o) => {
            fx.push([k, o.duration, o.strongMagnitude]);
            return Promise.resolve('complete');
          },
        },
      },
      0.4,
      20,
    ),
    'rumble',
  );
  assert.deepEqual(fx, [['dual-rumble', 20, 0.4]]);
});

test('haptics: the actuator of each controller is logged once at session start', () => {
  const lines = [];
  const hx = createHaptics({
    padOf: () => null,
    log: (k, l) => lines.push(k + ' ' + l),
    now: () => 0,
  });
  const L = { hand: 'left', inputSource: { handedness: 'left', gamepad: fakePad([], 'left') } };
  const R = {
    hand: 'right',
    inputSource: { handedness: 'right', gamepad: { hapticActuators: [] } },
  };
  hx.frame([L, R]);
  hx.frame([L, R]);
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines[0], /haptic left: hapticActuators\[1\] pulse/);
  assert.match(lines[1], /haptic right: no actuator/);
  assert.equal(actuatorOf(null).line, 'no gamepad');
});

test('haptics: carry pulses are light, periodic and stop with the carry switch', () => {
  const log = [];
  let t = 0;
  const prefs = { ...HAP };
  const hx = createHaptics({ padOf: (h) => fakePad(log, h), now: () => t, prefs });
  for (t = 0; t < 1000; t += 16) hx.frame([], ['right']);
  assert.ok(log.length >= 5 && log.length <= 8, log.length);
  assert.ok(log.every((x) => x.hand === 'right' && x.v <= 0.05));
  prefs.carry = 0;
  log.length = 0;
  for (; t < 2000; t += 16) hx.frame([], ['right']);
  assert.equal(log.length, 0);
});

// ---- method detection, fallback, minimum pulse, handedness fallback and the probe line ----

test('haptics: methodsOf detects pulse / rumble / trigger / navpad and none', () => {
  const by = (pad, navPads = null, hand = null) =>
    Object.fromEntries(methodsOf(pad, navPads, hand).map((m) => [m.how, m.ok]));
  const pulse = by({ hapticActuators: [{ pulse: () => Promise.resolve(true) }] });
  assert.deepEqual(
    [pulse.pulse, pulse.rumble, pulse.trigger, pulse.navpad],
    [true, false, false, false],
  );
  const rumble = by({
    vibrationActuator: { effects: ['dual-rumble'], playEffect: () => Promise.resolve('complete') },
  });
  assert.deepEqual(
    [rumble.pulse, rumble.rumble, rumble.trigger, rumble.navpad],
    [false, true, false, false],
  );
  const trigger = by({
    vibrationActuator: {
      effects: ['trigger-rumble'],
      playEffect: () => Promise.resolve('complete'),
    },
  });
  assert.deepEqual(
    [trigger.pulse, trigger.rumble, trigger.trigger, trigger.navpad],
    [false, false, true, false],
  );
  const none = by({});
  assert.deepEqual(
    [none.pulse, none.rumble, none.trigger, none.navpad],
    [false, false, false, false],
  );
  const nav = [
    {
      id: 'Headset Left Controller',
      vibrationActuator: { playEffect: () => Promise.resolve('complete') },
    },
    {
      id: 'Headset Right Controller',
      vibrationActuator: { playEffect: () => Promise.resolve('complete') },
    },
  ];
  assert.equal(by({}, nav, 'left').navpad, true);
  assert.equal(by({}, nav, 'right').navpad, true);
  assert.equal(by({}, [{ id: 'Xbox Left', vibrationActuator: null }], 'left').navpad, false);
  const m = methodsOf({ hapticActuators: [null, { pulse: () => Promise.resolve(true) }] }, []);
  assert.equal(m.find((x) => x.how === 'pulse').ok, true, 'the first k with pulse');
  assert.deepEqual(METHODS, ['pulse', 'rumble', 'trigger', 'navpad']);
});

test('haptics: a rejected pulse falls back to rumble on the next pulse and logs next rumble', async () => {
  const calls = [],
    lines = [];
  let t = 0;
  const pad = {
    hapticActuators: [{ pulse: () => Promise.reject(new Error('invalid-parameter')) }],
    vibrationActuator: {
      effects: ['dual-rumble'],
      playEffect: (type, o) => {
        calls.push([type, o.duration, o.strongMagnitude]);
        return Promise.resolve('complete');
      },
    },
  };
  const hx = createHaptics({ padOf: () => pad, log: (k, l) => lines.push(l), now: () => t });
  hx.emit('press', 'right');
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(
    lines.some((l) => /haptic R: pulse -> invalid-parameter, next rumble/.test(l)),
    lines.join('\n'),
  );
  t = 500;
  hx.emit('press', 'right');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls, [['dual-rumble', HAP.minMs, 0.3]]);
  assert.equal(hx.stats().methods.right.chosen, 'rumble');
  assert.ok(
    hx.stats().methods.right.tried.includes('pulse') &&
      hx.stats().methods.right.failed.includes('pulse'),
  );
});

test('haptics: minMs / minV raise a press but not hover / carry', () => {
  const log = [];
  let t = 0;
  const hx = createHaptics({ padOf: (h) => fakePad(log, h), now: () => t, schedule: (fn) => fn() });
  hx.emit('press', 'right');
  assert.deepEqual([log[0].v, log[0].ms], [0.3, HAP.minMs], 'press 15 ms is raised to minMs');
  t = 1000;
  log.length = 0;
  assert.equal(hx.emit('hover', 'right'), 1);
  assert.deepEqual([log[0].v, log[0].ms], [0.08, 8], 'hover stays faint and short');
  t = 2000;
  log.length = 0;
  const quiet = createHaptics({
    padOf: (h) => fakePad(log, h),
    now: () => t,
    schedule: (fn) => fn(),
  });
  quiet.raw('right', 0.01, 2, 'low');
  assert.deepEqual([log[0].v, log[0].ms], [HAP.minV, HAP.minMs], 'raw low pulses are raised too');
  assert.ok(TUNE['hap.minMs'] && TUNE['hap.minV'], 'the two new HAP constants have Tuning rows');
  assert.equal(TUNE['hap.minMs'].def, 25);
  assert.equal(TUNE['hap.minV'].def, 0.12);
});

test('haptics: padOf fallback takes the session source with that handedness', () => {
  const log = [];
  const leftPad = fakePad(log, 'left');
  const other = fakePad(log, 'right');
  const sources = [
    { handedness: 'left', gamepad: leftPad },
    { handedness: 'right', gamepad: other },
  ];
  const hx = createHaptics({ padOf: () => null, sources: () => sources, now: () => 0 });
  hx.emit('press', 'left');
  assert.equal(log.length, 1);
  assert.deepEqual([log[0].hand, log[0].v], ['left', 0.3]);
  // a stale pad object (not in sources) also falls back to the session's source of that hand
  const stale = fakePad([], 'right');
  const hx2 = createHaptics({
    padOf: (hand) => (hand === 'right' ? stale : null),
    sources: () => sources,
    now: () => 0,
  });
  hx2.emit('press', 'right');
  assert.equal(
    log.filter((x) => x.hand === 'right' && x.v === 0.3).length,
    1,
    'used the session right pad',
  );
});

test('haptics: line() reports the chosen method and its result per hand, or none with the pad shape', async () => {
  const lines = [];
  const right = fakePad([], 'right');
  right.hapticActuators[0].pulse = () => Promise.resolve('complete');
  const none = { hapticActuators: [] };
  const hx = createHaptics({
    padOf: (h) => (h === 'right' ? right : none),
    log: (k, l) => lines.push(l),
    now: () => 0,
  });
  hx.emit('press', 'right');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(
    hx.line(),
    'R pulse ok (complete) | L none: hapticActuators 0, vibrationActuator null',
  );
  hx.test('right', 'pulse');
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(
    lines.some((l) => /haptic test R pulse: complete/.test(l)),
    lines.join('\n'),
  );
});

test('haptics: an empty effects list is unknown (rumble is tried), and the Debug test forces an effect the list does not name', async () => {
  const calls = [],
    lines = [];
  const pad = {
    hapticActuators: [],
    vibrationActuator: {
      effects: [],
      playEffect: (type, o) => {
        calls.push([type, o.duration]);
        return Promise.resolve('complete');
      },
    },
  };
  const m = Object.fromEntries(methodsOf(pad, []).map((x) => [x.how, x.ok]));
  assert.equal(m.rumble, true, 'effects [] = unknown: rumble is offered');
  const hx = createHaptics({ padOf: () => pad, log: (k, l) => lines.push(l), now: () => 0 });
  hx.emit('press', 'right');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls[0], ['dual-rumble', HAP.minMs]);
  // a pad that lists only dual-rumble: Test right with `trigger` still calls playEffect('trigger-rumble') and logs the answer
  const calls2 = [],
    lines2 = [];
  const pad2 = {
    vibrationActuator: {
      effects: ['dual-rumble'],
      playEffect: (type) => {
        calls2.push(type);
        return type === 'trigger-rumble'
          ? Promise.reject(Object.assign(new Error('x'), { name: 'NotSupportedError' }))
          : Promise.resolve('complete');
      },
    },
  };
  const hx2 = createHaptics({ padOf: () => pad2, log: (k, l) => lines2.push(l), now: () => 0 });
  assert.equal(hx2.test('right', 'trigger'), true);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls2, ['trigger-rumble']);
  assert.ok(
    lines2.some((l) => /haptic test R trigger: NotSupportedError/.test(l)),
    lines2.join('\n'),
  );
});
