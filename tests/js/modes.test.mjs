// The point xr.modes with the sample mode: the band, the Back levels, the three refusals, `locks`, and an item that
// misbehaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/orberad_xr/static/kinds/modes.js';
import * as points from '../../src/orberad_xr/static/kernel/points.js';
import { sample } from './samplekind.mjs';

function garden(over = {}) {
  points.reset();
  const s = sample();
  points.contribute('xr.modes', s.mode(over), 'plantkit');
  return s;
}

const enter = (st, more = {}) => M.modeStep(st, { t: 'enter', mode: 'garden', now: 1000, ...more });

test('a mode of the point: enter, toggle, exit, and what its item says about it', () => {
  garden();
  assert.deepEqual(M.modeIds(), ['none', 'garden']);
  assert.deepEqual(M.modeStyle('garden'), { colour: '#3ecf6e', chip: 'garden' });
  assert.equal(M.modeReadOnlyOk('garden'), true);
  assert.equal(M.modeLocks('garden'), 'The garden is on');
  assert.equal(M.modeLocks('none'), null);
  assert.equal(M.panelShown('garden', 'plant-page'), true);
  assert.equal(M.panelShown('garden', 'chat'), false);
  assert.equal(M.panelShown('garden', 'menu'), true);
  const on = enter(M.modeInitial());
  assert.deepEqual(on.fx, [{ fx: 'entered', mode: 'garden' }]);
  assert.deepEqual(enter(on.st).fx, [{ fx: 'exited', mode: 'garden', why: 'toggle' }]);
  assert.equal(M.modeStep(on.st, { t: 'exit', now: 1, why: 'done' }).st.mode, 'none');
  assert.equal(M.modeStep(on.st, { t: 'tool', now: 1 }).fx[0].why, 'tool');
  const m = M.modeItem('garden');
  assert.deepEqual([m.keepMenu, m.reopenPage, m.label], [true, true, 'Garden']);
  assert.deepEqual(M.legendFromTable(m.buttons, m.words), ['B/X/Y back, hold recentre · A water']);
});

test('the three refusals come before any mode', () => {
  garden({ readOnly: false });
  for (const [more, text] of [
    [{ ro: true }, 'Read-only device'],
    [{ hand: true }, 'Finish aligning by hand first'],
    [{ wizard: true }, 'Finish the calibration first'],
  ]) {
    const r = enter(M.modeInitial(), more);
    assert.equal(r.st.mode, 'none');
    assert.deepEqual(r.fx, [{ fx: 'toast', text }]);
  }
});

test('Back: a placement stops first, then the levels of the mode, then it is left', () => {
  garden();
  const on = enter(M.modeInitial()).st;
  const back = (more) => M.modeStep(on, { t: 'back', now: 2000, ...more });
  assert.deepEqual(back({ placing: true }).fx, [{ fx: 'stop-placing' }]);
  const up = back({ atRoot: false });
  assert.deepEqual([up.st.mode, up.fx], ['garden', [{ fx: 'up' }]]);
  const out = back({ atRoot: true });
  assert.deepEqual([out.st.mode, out.fx[0].why], ['none', 'back']);
});

test('the band: the label or what band() says, Done, collapse, and Stop with its own id', () => {
  garden();
  const spec = M.bandSpec('garden', { crumbs: ['Bed 2'], placing: true });
  assert.equal(spec.text, 'Garden / Bed 2');
  assert.equal(spec.colour, '#3ecf6e');
  assert.deepEqual(
    spec.buttons.map((b) => b.id),
    ['mode-exit', 'mode-collapse', 'plant-stop'],
  );
  assert.equal(M.bandSpec('garden', { collapsed: true }).buttons[1].label, '+');
  garden({ band: undefined, stopId: undefined });
  const plain = M.bandSpec('garden', { placing: true });
  assert.deepEqual([plain.text, plain.buttons[2].id], ['Garden', 'mode-stop']);
  assert.deepEqual(M.bandSpec('none'), { text: '', colour: '', buttons: [] });
});

for (const fault of ['throw', 'nonsense', 'slow'])
  test(`a mode item that misbehaves (${fault}): the band keeps the label and Back leaves`, async () => {
    const s = garden();
    const on = enter(M.modeInitial()).st;
    s.fault = fault;
    assert.equal(M.bandSpec('garden').text, 'Garden');
    const r = M.modeStep(on, { t: 'back', now: 2000, atRoot: false });
    assert.deepEqual([r.st.mode, r.fx[0].why], ['none', 'back']);
    await new Promise((done) => setTimeout(done, 5)); // an unhandled rejection would fail here
  });
