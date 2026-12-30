// haptic diagnostics: facts per source, every method tried with its exact outcome, nothing silent.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../../src/orberad_xr/static/input/hapdiag.js';

const wait = (r) => r(); // no real waiting
const mkSrc = (hand, gp) => ({ handedness: hand, profiles: ['oculus-touch-v3'], gamepad: gp });
test('facts: no gamepad, empty actuators, and a full one', () => {
  assert.match(H.factsLine(H.factsOf(mkSrc('right', null))), /R \[oculus-touch-v3\]: no gamepad/);
  const f = H.factsOf(
    mkSrc('left', {
      mapping: 'xr-standard',
      buttons: [1, 2],
      hapticActuators: [],
      vibrationActuator: null,
    }),
  );
  assert.equal(f.actuators, 0);
  assert.equal(f.vibration, false);
  assert.match(H.factsLine(f), /hapticActuators 0, vibrationActuator no/);
  const g = H.factsOf(
    mkSrc('left', {
      mapping: 'xr-standard',
      buttons: [1],
      hapticActuators: [{ type: 'vibration', pulse() {} }],
      vibrationActuator: { effects: ['dual-rumble'], playEffect() {} },
    }),
  );
  assert.match(H.factsLine(g), /hapticActuators 1 \(vibration\), vibrationActuator dual-rumble/);
  assert.equal(H.sourcesLine([]), 'no input sources');
});
test('the verbose test logs every method with outcome and timing, fresh source each time, own hand then the other', async () => {
  let t = 0;
  const log = [];
  let reads = 0;
  const pads = {
    right: {
      hapticActuators: [{ pulse: () => Promise.resolve(true) }],
      vibrationActuator: {
        effects: ['dual-rumble'],
        playEffect: (n) =>
          n === 'dual-rumble'
            ? Promise.resolve('complete')
            : Promise.reject(
                Object.assign(new Error('not supported'), { name: 'NotSupportedError' }),
              ),
      },
    },
    left: { hapticActuators: [], vibrationActuator: null },
  };
  const sources = () => {
    reads++;
    return [mkSrc('left', pads.left), mkSrc('right', pads.right)];
  };
  const lines = await H.runDiag('right', {
    sources,
    log: (x) => log.push(x),
    now: () => (t += 7),
    wait,
  });
  assert.ok(reads >= 2, 'sources fetched fresh per hand');
  const text = log.join('\n');
  assert.match(text, /R \(own\) pulse\[0\]: resolved true \(\d+ ms\)/);
  assert.match(text, /R \(own\) dual-rumble: resolved complete/);
  assert.match(text, /R \(own\) trigger-rumble: rejected NotSupportedError: not supported/);
  assert.match(text, /L \(other hand\)[^\n]*(no hapticActuators|hapticActuators: none)/);
  assert.match(text, /L \(other hand\) vibrationActuator: none/);
  assert.ok(
    log.findIndex((l) => /R \(own\)/.test(l)) < log.findIndex((l) => /L \(other hand\)/.test(l)),
  );
  assert.ok(H.summaryOf(lines).length > 20);
});
test('a missing source and a hanging call both say so', async () => {
  const log = [];
  const hang = {
    hapticActuators: [{ pulse: () => new Promise(() => {}) }],
    vibrationActuator: null,
  };
  const lines = await H.runDiag('left', {
    sources: () => [mkSrc('left', hang)],
    log: (x) => log.push(x),
    now: () => 0,
    wait: (r, ms) => setTimeout(r, ms > 1000 ? 30 : 0),
  });
  assert.ok(lines.some((l) => /no answer/.test(l)));
  assert.ok(lines.some((l) => /no input source for this hand/.test(l)));
});
test('errName is bounded and never throws', () => {
  assert.equal(H.errName(null), 'error');
  assert.ok(H.errName({ name: 'X', message: 'y'.repeat(500) }).length <= 100);
});
