// the play-space walk out: session visibility, tracking, resets and bounds are logged; the session is kept and re-synced.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../../src/orberad_xr/static/scene/vis.js';

function fakeSession(state = 'visible') {
  const ls = {};
  return {
    visibilityState: state,
    enabledFeatures: ['local-floor'],
    addEventListener(t, fn) {
      (ls[t] ||= []).push(fn);
    },
    removeEventListener(t, fn) {
      ls[t] = (ls[t] || []).filter((f) => f !== fn);
    },
    fire(t, e = {}) {
      for (const f of ls[t] || []) f(e);
    },
    count: (t) => (ls[t] || []).length,
    to(s) {
      this.visibilityState = s;
      this.fire('visibilitychange');
    },
  };
}
const mkLog = () => {
  const rows = [];
  return { rows, add: (k, m) => rows.push(k + ' ' + m) };
};

test('hiddenEndMs: 2 s while the session is visible, 10 min while the runtime has the view', () => {
  assert.equal(V.hiddenEndMs('visible'), 2000);
  assert.equal(V.hiddenEndMs(undefined), 2000);
  assert.equal(V.hiddenEndMs('hidden'), V.HIDDEN_RUNTIME_MS);
  assert.equal(V.hiddenEndMs('visible-blurred'), V.HIDDEN_RUNTIME_MS);
  assert.ok(V.HIDDEN_RUNTIME_MS >= 60000);
});

test('hidden -> visible: logged with durations, resume called once with the away time, never on blurred', () => {
  let t = 0;
  const log = mkLog(),
    xs = fakeSession(),
    resumes = [];
  const w = V.createWatch({ log, now: () => t });
  w.attach(xs, { resume: (r) => resumes.push(r) });
  t = 1000;
  xs.to('hidden');
  t = 9000;
  xs.to('visible');
  assert.deepEqual(resumes, [{ from: 'hidden', ms: 8000 }]);
  t = 10000;
  xs.to('visible-blurred');
  t = 10500;
  xs.to('visible-blurred'); // no change: nothing
  assert.equal(resumes.length, 1, 'blurred is not a resume');
  t = 13000;
  xs.to('visible');
  assert.equal(resumes.length, 2);
  assert.ok(log.rows.some((r) => r === 'vis session visible -> hidden after 1 s'));
  assert.ok(log.rows.some((r) => r === 'vis session hidden -> visible after 8 s'));
  const s = w.state();
  assert.equal(s.changes, 4);
  assert.equal(s.hiddenMs, 8000);
  assert.equal(s.blurredMs, 3000);
  assert.equal(s.resumes, 2);
  assert.match(w.line(), /^session visible changes 4 hidden 8 s blurred 3 s resumes 2 /);
});

test('a session that starts hidden is noted; detach removes every listener and stops resumes', () => {
  const xs = fakeSession('hidden'),
    log = mkLog(),
    resumes = [];
  const w = V.createWatch({ log, now: () => 0 });
  w.attach(xs, { resume: (r) => resumes.push(r) });
  assert.equal(w.state().vis, 'hidden');
  assert.ok(log.rows.some((r) => /\(at start\)/.test(r)));
  assert.equal(xs.count('visibilitychange'), 1);
  assert.equal(xs.count('inputsourceschange'), 1);
  w.detach();
  assert.equal(xs.count('visibilitychange'), 0);
  assert.equal(xs.count('inputsourceschange'), 0);
  xs.to('visible');
  assert.equal(resumes.length, 0);
});

test('tracking: short dips are counted, a loss >= 1 s is logged with its length, emulated likewise', () => {
  let t = 0;
  const log = mkLog();
  const w = V.createWatch({ log, now: () => t });
  const ok = { emulatedPosition: false },
    emu = { emulatedPosition: true };
  w.frame(ok);
  t = 100;
  w.frame(null);
  t = 300;
  w.frame(ok); // 200 ms dip
  assert.equal(w.state().dips, 1);
  assert.equal(w.state().lost, 0);
  t = 1000;
  w.frame(null);
  t = 1500;
  w.frame(null);
  t = 2100;
  w.frame(null);
  assert.equal(w.state().lost, 1);
  t = 2300;
  w.frame(null);
  assert.equal(w.state().lost, 1, 'logged once');
  t = 4000;
  w.frame(emu);
  assert.ok(log.rows.includes('vis tracking lost (session visible)'));
  assert.ok(log.rows.includes('vis tracking back after 3 s lost'));
  t = 5500;
  w.frame(emu);
  t = 6000;
  w.frame(ok);
  assert.equal(w.state().emulated, 1);
  assert.ok(log.rows.includes('vis tracking back after 2 s emulated'));
  assert.equal(V.poseState(null), 'lost');
  assert.equal(V.poseState(emu), 'emulated');
  assert.equal(V.poseState(ok), 'ok');
});

test('reference-space resets, bounds, page visibility and input changes land in the log and the probe line', () => {
  const log = mkLog(),
    xs = fakeSession();
  const w = V.createWatch({ log, now: () => 0 });
  w.attach(xs);
  const space = fakeSession();
  w.watchSpace(space, 'floor space');
  space.fire('reset', { transform: { position: { x: 0.5, y: 0, z: -1 } } });
  assert.ok(log.rows.includes('vis floor space reset by 0.50,0.00,-1.00 (session visible)'));
  assert.match(w.line(), /bounds unasked/);
  w.bounds(
    [
      { x: -1, z: -1.5 },
      { x: 1, z: -1.5 },
      { x: 1, z: 1.5 },
      { x: -1, z: 1.5 },
    ],
    'granted',
  );
  assert.match(w.line(), /bounds 4pt 2x3/);
  w.bounds(null, 'not granted');
  assert.match(w.line(), /bounds none/);
  xs.fire('inputsourceschange', { added: [], removed: [{}, {}] });
  assert.ok(log.rows.includes('vis inputs +0 -2 (session visible, pose ok)'));
  w.doc('hidden', false);
  w.doc('hidden', true);
  assert.match(w.line(), /page hidden 1 kept 1/);
  assert.match(w.line(), /resets 1/);
  assert.deepEqual(V.boundsInfo([]), { n: 0, w: 0, d: 0 });
  assert.equal(V.boundsInfo(null), null);
});

test('a throwing resume is logged, not thrown', () => {
  const log = mkLog(),
    xs = fakeSession('hidden');
  const w = V.createWatch({ log, now: () => 0 });
  w.attach(xs, {
    resume: () => {
      throw new Error('boom');
    },
  });
  xs.to('visible');
  assert.ok(log.rows.some((r) => r === 'vis resume failed: boom'));
});
