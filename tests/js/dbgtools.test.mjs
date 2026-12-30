// the Debug > Tools page spec and hosted controller.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/orberad_xr/static/debug/tools.js';
import { layout } from '../../src/orberad_xr/static/ui/ui.js';
import { labelProblems } from '../../src/orberad_xr/static/ui/audit.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { measure } from './fitkit.mjs';

const find = (spec, id) => spec.buttons.find((b) => b.id === id);
const rowText = (spec) => spec.rows.map((r) => String(r.text)).join('\n');
const H = Math.round((T.LW * 0.8) / 1.0);

test('toolsPage: every state has clean labels (idle, learning, probe busy, probe result, no flag)', () => {
  const states = [
    {
      name: 'idle',
      s: {
        hapticLine:
          'R none: hapticActuators 0, vibrationActuator null | L none: hapticActuators 0, vibrationActuator null',
        buttonsLog: [],
        learn: {},
      },
    },
    {
      name: 'learning',
      s: {
        hapticLine: '',
        buttonsLog: ['btn R 5 down -> back, lockUpright [oculus-touch 7b]'],
        learn: { armed: 'back', learned: {} },
      },
    },
    {
      name: 'busy',
      s: {
        hapticLine: '',
        buttonsLog: [],
        learn: { armed: null, learned: {}, note: 'Back = R6' },
        probes: [{ id: 'sample', label: 'Probe', heading: 'Sample probe', busy: true }],
      },
    },
    {
      name: 'result',
      s: {
        hapticLine: '',
        buttonsLog: [],
        learn: {},
        probes: [
          { id: 'sample', label: 'Probe', line: 'Sample probe: helper: no · webxr: no · gum: no' },
        ],
      },
    },
    {
      name: 'no flag',
      s: { hapticLine: '', buttonsLog: [], learn: {} },
    },
  ];
  for (const { name, s } of states) {
    const spec = D.toolsPage(s, measure).spec;
    const ops = layout(spec, { W: T.LW, H, kind: 'debug', measure });
    assert.deepEqual(labelProblems(ops), [], name);
  }
});

test('the Haptics card says plainly when no source has an actuator, and wraps the whole why', async () => {
  const { noHapticsSummary, NO_HAPTICS } =
    await import('../../src/orberad_xr/static/input/hapdiag.js');
  const none =
    'L [x]: gamepad xr-standard 7b, hapticActuators 0, vibrationActuator no | R [x]: gamepad xr-standard 7b, hapticActuators 0, vibrationActuator no';
  assert.equal(noHapticsSummary(none), NO_HAPTICS);
  assert.match(NO_HAPTICS, /no haptic actuators/);
  assert.equal(
    noHapticsSummary('R [x]: gamepad 7b, hapticActuators 1 (pulse), vibrationActuator no'),
    '',
  );
  assert.equal(noHapticsSummary(''), '');
  const T = await import('../../src/orberad_xr/static/debug/tools.js');
  const { measure } = await import('./fitkit.mjs');
  const spec = T.toolsSpec(
    {
      hapticLine: none + '\nhaptic diag R (own) hapticActuators: none (no haptic actuators)',
      buttonsLog: [],
      learn: {},
    },
    measure,
  );
  const texts = JSON.stringify(spec)
    .replace(/"[^"]*":/g, ' ')
    .replace(/[",{}\[\]]+/g, ' ')
    .replace(/\s+/g, ' ');
  for (const w of [
    'This headset exposes no haptic actuators',
    'nothing can vibrate',
    'hapticActuators 0',
  ])
    assert.ok(texts.includes(w), w);
});
