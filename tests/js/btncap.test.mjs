// Capture buttons (log only): edges logged with hand, raw index, name guess and the held ms; selects; timer; report.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/orberad_xr/static/ui/btncap.js';
import { fit } from '../../src/orberad_xr/static/ui/audit.js';
import { measure } from './fitkit.mjs';

test('capStep logs down / up edges per hand with the held ms and a name guess; D-pad on axes too', () => {
  let st = C.capStart(1000);
  assert.equal(st.on, true);
  assert.equal(st.until, 1000 + C.CAP.ms);
  let r = C.capStep(st, 'right', new Set([5]), null, 1100);
  assert.deepEqual(r.lines, ['cap R 5 down (B)']);
  r = C.capStep(r.st, 'right', [5, 3], null, 1150);
  assert.deepEqual(r.lines, ['cap R 3 down (stick click)']);
  r = C.capStep(r.st, 'right', [], null, 1400);
  assert.deepEqual(r.lines.sort(), ['cap R 3 up 250 ms (stick click)', 'cap R 5 up 300 ms (B)']);
  r = C.capStep(r.st, 'left', [4], 'left', 1500);
  assert.deepEqual(r.lines, ['cap L 4 down (X)', 'cap L dpad-left down (D-pad left (axes))']);
  r = C.capStep(r.st, 'left', [], null, 1620);
  assert.equal(r.lines.length, 2);
  assert.equal(r.st.n, 4);
  r = C.capStep(r.st, 'left', [14], null, 1700);
  assert.deepEqual(r.lines, ['cap L 14 down (D-pad left)']);
  r = C.capStep(r.st, 'left', [9], null, 1800);
  assert.deepEqual(r.lines, ['cap L 9 down (?)', 'cap L 14 up 100 ms (D-pad left)']);
  // the old state is never mutated
  assert.equal(st.n, 0);
  // off: nothing
  assert.deepEqual(C.capStep(C.capOff(), 'right', [5], null, 1).lines, []);
});

test('capSelect, capTick (timer), capStop (held buttons named), capText and capReport', () => {
  let st = C.capStart(0);
  let r = C.capSelect(st, 'right', false);
  assert.deepEqual(r.lines, ['cap R select (trigger) swallowed']);
  st = C.capStep(r.st, 'left', [1], null, 500).st;
  assert.equal(C.capText(st, 9000), 'Capturing buttons (log only) · 21 s left · 2 presses');
  assert.equal(C.capTick(st, C.CAP.ms - 1).stopped, false);
  const t = C.capTick(st, C.CAP.ms);
  assert.equal(t.stopped, true);
  assert.equal(t.st.on, false);
  assert.equal(t.st.why, 'timer');
  assert.match(t.lines[0], /^cap stop \(timer\) after 30 s, 2 presses, still held L1$/);
  assert.equal(C.capText(t.st, 0), '');
  const s2 = C.capStop(C.capSelect(C.capStart(0), 'left', true).st, 'stop button', 4200);
  assert.match(s2.lines[0], /^cap stop \(stop button\) after 4 s, 1 presses$/);
  const rep = C.capReport(s2.st);
  assert.ok(
    rep.startsWith('cap start (30 s, log only) | cap L select (trigger) on Stop | cap stop'),
    rep,
  );
  let big = C.capStart(0);
  for (let i = 0; i < 200; i++) big = C.capStep(big, 'right', i % 2 ? [] : [5], null, i * 10).st;
  assert.ok(big.lines.length <= C.CAP.maxLines);
  assert.ok(C.capReport(big).length <= C.CAP.reportChars);
  assert.equal(C.capStop(C.capOff(), 'x', 0).stopped, false);
});

test('the indicator panel fits and has a Stop button', () => {
  const st = C.capStep(C.capStart(0), 'right', [5], null, 100).st;
  const spec = C.capSpec(st, 2000, measure);
  const ids = (spec.buttons || []).map((b) => b.id);
  assert.ok(ids.includes('cap-stop'), JSON.stringify(ids));
  const H = Math.round((1024 * C.CAP_PANEL.h) / C.CAP_PANEL.w);
  assert.deepEqual(fit(spec, { H, kind: 'room-prompt', measure }), []);
  assert.deepEqual(fit(C.capSpec(C.capOff(), 0, measure), { H, kind: 'room-prompt', measure }), []);
});
