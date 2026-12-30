// Alyx readiness and its one-time log line. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../src/orberad_xr/static/grab/ready.js';

const hand = (name, over = {}) => ({
  hand: name,
  live: true,
  bound: true,
  n: 4,
  spanMs: 50,
  ...over,
});

test('readiness: the missing list in order (aim, model, hands, per live hand bind/samples, fps)', () => {
  assert.deepEqual(R.readiness({}), { ready: false, missing: ['aim', 'model', 'hands'] });
  assert.deepEqual(
    R.readiness({ aim: 'alyx', modelGroups: 1, hands: [], frameMsMedian: 30 }).missing,
    ['hands', 'fps'],
  );
  assert.deepEqual(
    R.readiness({ aim: 'ray', modelGroups: 0, hands: [hand('right')], frameMsMedian: 31 }),
    { ready: false, missing: ['aim', 'model', 'fps'] },
  );
  assert.deepEqual(
    R.readiness({ aim: 'alyx', modelGroups: 1, hands: [hand('right')], frameMsMedian: 10 }),
    { ready: true, missing: [] },
  );
  // a live, unbound hand: bind + samples (both checked independently)
  assert.deepEqual(
    R.readiness({
      aim: 'alyx',
      modelGroups: 1,
      hands: [hand('left', { bound: false, n: 0, spanMs: 0 }), hand('right')],
    }).missing,
    ['bind:left', 'samples:left'],
  );
  // per live hand in the given order, then fps
  assert.deepEqual(
    R.readiness({
      aim: 'alyx',
      modelGroups: 1,
      hands: [
        hand('left', { n: 3, spanMs: 100 }),
        hand('right', { bound: false, n: 4, spanMs: 100 }),
      ],
      frameMsMedian: 25,
    }).missing,
    ['samples:left', 'bind:right'],
  );
  // no entry with live && bound -> 'hands'; a non-live hand adds no bind/samples
  assert.deepEqual(
    R.readiness({
      aim: 'alyx',
      modelGroups: 1,
      hands: [hand('left', { live: false, bound: false, n: 0, spanMs: 0 })],
    }).missing,
    ['hands'],
  );
  // samples needs minSamples AND minSpanMs
  assert.deepEqual(
    R.readiness({ aim: 'alyx', modelGroups: 1, hands: [hand('left', { n: 4, spanMs: 39 })] })
      .missing,
    ['samples:left'],
  );
  assert.deepEqual(
    R.readiness({ aim: 'alyx', modelGroups: 1, hands: [hand('left', { n: 4, spanMs: 40 })] }),
    { ready: true, missing: [] },
  );
  // fps is > frameMs (25 is fine)
  assert.deepEqual(
    R.readiness({ aim: 'alyx', modelGroups: 1, hands: [hand('right')], frameMsMedian: 25 }).missing,
    [],
  );
  assert.deepEqual(
    R.readiness({ aim: 'alyx', modelGroups: 1, hands: [hand('right')], frameMsMedian: 25.1 })
      .missing,
    ['fps'],
  );
});

test('track: the first ready line, durations in ms, nothing missing, no second line while ready, aim reset', () => {
  const t0 = R.createTracker();
  const snap = JSON.stringify(t0);
  // t=0 .. 300: samples:right and fps missing; .. 1000: only fps missing; then ready
  let r = R.track(t0, { ready: false, missing: ['samples:right', 'fps'] }, 0);
  assert.equal(r.line, null);
  assert.equal(JSON.stringify(t0), snap, 'input tracker not mutated');
  let st = r.st;
  assert.equal(st.start, 0);
  assert.deepEqual(st.seen, { 'samples:right': { first: 0, last: 0 }, fps: { first: 0, last: 0 } });
  r = R.track(st, { ready: false, missing: ['samples:right', 'fps'] }, 300);
  assert.equal(r.line, null);
  st = r.st;
  assert.deepEqual(st.seen, {
    'samples:right': { first: 0, last: 300 },
    fps: { first: 0, last: 300 },
  });
  r = R.track(st, { ready: false, missing: ['fps'] }, 1000);
  assert.equal(r.line, null);
  st = r.st;
  assert.deepEqual(st.seen, {
    'samples:right': { first: 0, last: 300 },
    fps: { first: 0, last: 1000 },
  });
  r = R.track(st, { ready: true, missing: [] }, 1000);
  assert.equal(r.line, 'alyx ready after 1.0 s (was missing: samples:right 0.3s, fps 1.0s)');
  st = r.st;
  assert.equal(st.ready, true);
  assert.equal(st.start, 1000);
  assert.deepEqual(st.seen, {});
  // ready again: no second line
  r = R.track(st, { ready: true, missing: [] }, 2000);
  assert.equal(r.line, null);
  assert.equal(r.st.ready, true);
  // fresh tracker that is ready at once: (nothing missing)
  r = R.track(R.createTracker(), { ready: true, missing: [] }, 500);
  assert.equal(r.line, 'alyx ready after 0.0 s (nothing missing)');
  // not ready again while ready: ready becomes false, then a new line after the reset
  r = R.track(st, { ready: false, missing: ['fps'] }, 3000);
  assert.equal(r.line, null);
  assert.equal(r.st.ready, false);
  assert.equal(r.st.start, 1000);
  r = R.track(r.st, { ready: true, missing: [] }, 3500);
  assert.equal(r.line, 'alyx ready after 2.5 s (was missing: fps 0.0s)');
  // aim change resets the tracker with no line
  r = R.track(r.st, { ready: false, missing: ['aim', 'model'] }, 4000);
  assert.equal(r.line, null);
  assert.deepEqual(r.st, R.createTracker());
  r = R.track(r.st, { ready: true, missing: [] }, 4250);
  assert.equal(r.line, 'alyx ready after 0.0 s (nothing missing)');
  assert.equal(r.st.start, 4250);
});
