import test from 'node:test';
import assert from 'node:assert/strict';
import { roomHint, roomPromptStep } from '../../src/orberad_xr/static/rooms/prompt.js';

const room = (extra = {}) => ({ id: 'r', name: 'Sample', calib: { points: [{}, {}] }, ...extra });
const NOW = Date.parse('2026-01-04T12:00:00Z');

test('hint: aligned shows the stored residual and age', () => {
  const h = roomHint(
    room({ aligned: { residual_cm: 3.8, at: '2026-01-01T12:00:00Z' } }),
    'calibrated',
    NOW,
  );
  assert.equal(h.state, 'aligned');
  assert.match(h.text, /Sample: align now\?/);
  assert.match(h.text, /aligned 4 cm, 3 d ago/);
  assert.equal(h.align, 'Align now');
});
test('hint: not aligned, not calibrated, no room', () => {
  assert.match(roomHint(room(), 'unaligned', NOW).text, /not aligned/);
  assert.match(roomHint({ name: 'X' }, 'unaligned', NOW).text, /not calibrated/);
  assert.equal(roomHint(null, 'unaligned', NOW), null);
});
test('prompt state machine: once per launch, never with a wizard/mode/no room/preview, closes on other alignment', () => {
  const base = {
    open: false,
    done: false,
    room: room(),
    preview: false,
    wizard: false,
    mode: 'none',
  };
  assert.equal(roomPromptStep(base), 'show');
  assert.equal(roomPromptStep({ ...base, done: true }), 'none');
  assert.equal(roomPromptStep({ ...base, room: null }), 'none');
  assert.equal(roomPromptStep({ ...base, preview: true }), 'none');
  assert.equal(roomPromptStep({ ...base, wizard: true }), 'none');
  assert.equal(roomPromptStep({ ...base, mode: 'sample' }), 'none');
  assert.equal(roomPromptStep({ ...base, open: true, done: true }), 'none');
  assert.equal(roomPromptStep({ ...base, open: true, done: true, wizard: true }), 'close');
  assert.equal(roomPromptStep({ ...base, open: true, done: true, mode: 'smart' }), 'close');
});
