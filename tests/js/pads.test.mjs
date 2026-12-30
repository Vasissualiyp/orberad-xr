// The gamepad snapshot of the probe report.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../src/orberad_xr/static/input/pads.js';

test('gamepad snapshot is plain facts', () => {
  const s = G.snapshot({
    pads: [
      null,
      {
        id: 'pad-a\u0001',
        mapping: 'xr-standard',
        buttons: new Array(7),
        axes: [0, 0, 0, 0],
        connected: true,
      },
    ],
    sources: [
      {
        handedness: 'left',
        profiles: ['example-touch'],
        gamepad: { mapping: 'xr-standard', buttons: new Array(7) },
      },
      null,
    ],
    when: 'session',
  });
  assert.equal(s.pads.length, 1);
  assert.equal(s.pads[0].buttons, 7);
  assert.equal(s.pads[0].axes, 4);
  assert.equal(s.sources[0].hand, 'left');
  assert.match(G.text(s), /xr-standard/);
  assert.equal(G.text(G.snapshot({})), 'navigator.getGamepads: none; input sources: none');
});
