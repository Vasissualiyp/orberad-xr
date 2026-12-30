// Headset diagnostics: the rolling log, input descriptions, the probe note and the lifecycle rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLog,
  describeSource,
  sourceText,
  describeAll,
  inputsKey,
  noteFor,
  shouldRetry,
  REFUSED,
  EARLY_END_MS,
  RETRY_WAIT_MS,
  HIDDEN_END_MS,
  noInputNotice,
  save,
  load,
  buildOf,
  sampleEvery,
  mergePeak,
  cleanLog,
  layersInfo,
} from '../../src/orberad_xr/static/kernel/diag.js';
import {
  crashPending,
  crashStart,
  errText,
  crashMirror,
  CRASH_LINES,
  crashReport,
  crashClean,
  CRASH_KEY,
  perfCreate,
  perfFeed,
  perfLine,
  createGpuTimer,
  countLayer,
} from '../../src/orberad_xr/static/kernel/perf.js';

const src = (over = {}) => ({
  handedness: 'left',
  targetRayMode: 'tracked-pointer',
  profiles: ['oculus-touch-v3', 'generic-trigger-squeeze-thumbstick'],
  gamepad: { buttons: new Array(7), axes: new Array(4) },
  ...over,
});

test('log: relative times, kept at max, subscribers, tail, clear, load of a previous page', () => {
  let t = 1000;
  const log = createLog({ now: () => t, max: 3 });
  const seen = [];
  const off = log.on((r) => seen.push(r.kind));
  log.add('session', 'started');
  t = 3500;
  log.add('inputs', 'L tracked-pointer');
  t = 4000;
  log.add('error', 'x');
  log.add('frame', 'y');
  assert.equal(log.rows().length, 3, 'oldest dropped');
  assert.equal(log.rows()[0].kind, 'inputs');
  assert.deepEqual(seen, ['session', 'inputs', 'error', 'frame']);
  assert.equal(log.rows()[0].t, 2.5);
  assert.match(log.tail(1)[0], /^\s+3\.0s frame\s+y$/);
  off();
  log.add('x', 'z');
  assert.equal(seen.length, 4);
  log.clear();
  assert.deepEqual(log.rows(), []);
  log.load(['a line', 7, 'b line']);
  assert.deepEqual(log.tail(5), ['a line', 'b line'], 'raw lines are printed as they were');
});

test('log: a throwing subscriber cannot break logging; long text is cut', () => {
  const log = createLog({ now: () => 0 });
  log.on(() => {
    throw new Error('boom');
  });
  const row = log.add('k'.repeat(40), 'x'.repeat(1000));
  assert.equal(row.text.length, 240);
  assert.equal(row.kind.length, 12);
  assert.equal(log.rows().length, 1);
});

test('describeSource / sourceText / describeAll: hand or controller, buttons and axes, capped', () => {
  const d = describeSource(src());
  assert.deepEqual(d, {
    handedness: 'left',
    mode: 'tracked-pointer',
    profiles: ['oculus-touch-v3', 'generic-trigger-squeeze-thumbstick'],
    hand: false,
    buttons: 7,
    axes: 4,
  });
  assert.equal(
    sourceText(d),
    'L tracked-pointer 7b 4a [oculus-touch-v3,generic-trigger-squeeze-thumbstick]',
  );
  const h = describeSource({
    handedness: 'right',
    targetRayMode: 'tracked-pointer',
    profiles: ['generic-hand-select'],
    hand: {},
  });
  assert.equal(h.hand, true);
  assert.equal(h.buttons, 0);
  assert.equal(sourceText(h), 'R tracked-pointer hand 0b 0a [generic-hand-select]');
  assert.equal(describeSource(null), null);
  assert.equal(describeSource({}).handedness, 'none');
  assert.equal(
    describeAll([src(), null, src({ handedness: 'right' }), src(), src(), src()]).length,
    4,
  );
  assert.deepEqual(describeAll(undefined), []);
  assert.equal(inputsKey(describeAll([src()])), inputsKey(describeAll([src()])));
  assert.notEqual(inputsKey(describeAll([src()])), inputsKey(describeAll([src(), src()])));
});

test('noteFor: one line within the server limit of 200 characters, with the facts that matter', () => {
  const inputs = describeAll([src(), src({ handedness: 'right', hand: {} })]);
  const note = noteFor({
    mode: 'ar',
    ms: 45300,
    endedBy: 'user',
    inputs,
    errors: 2,
    lastErr: 'x'.repeat(500),
  });
  assert.ok(note.length <= 200);
  assert.match(note, /^ar 45s; end user; in l:tracked-pointer,r:hand; err 2 x+/);
  assert.equal(
    noteFor({ mode: 'vr', ms: 800, endedBy: 'runtime', inputs: [] }),
    'vr 1s; end runtime; in none',
  );
  assert.ok(noteFor({}).length > 0);
});

test("shouldRetry: only an early end that is not the user's and only once", () => {
  assert.equal(shouldRetry({ ms: 300, attempt: 0, userEnded: false }), true);
  assert.equal(shouldRetry({ ms: 1499, attempt: 0, userEnded: false }), true);
  assert.equal(shouldRetry({ ms: 1500, attempt: 0, userEnded: false }), false);
  assert.equal(shouldRetry({ ms: 300, attempt: 1, userEnded: false }), false);
  assert.equal(shouldRetry({ ms: 300, attempt: 0, userEnded: true }), false);
  assert.match(
    REFUSED,
    /refused the session twice\. Quit the browser completely and reopen it, or restart the headset\.$/,
  );
  assert.equal(EARLY_END_MS, 1500);
  assert.equal(RETRY_WAIT_MS, 800);
  assert.equal(HIDDEN_END_MS, 2000);
});

test('noInputNotice: nothing before 3 s or while any slot has a pose; otherwise says what was seen', () => {
  assert.equal(noInputNotice({ ms: 2999, sources: [], live: 0 }), null);
  assert.equal(noInputNotice({ ms: 5000, sources: [], live: 1 }), null);
  assert.equal(
    noInputNotice({ ms: 3000, sources: [], live: 0 }),
    'No controllers or hands detected. The session reports no input sources.',
  );
  const n = noInputNotice({
    ms: 4000,
    sources: describeAll([src({ handedness: 'none', targetRayMode: 'gaze' })]),
    live: 0,
  });
  assert.match(n, /^No controllers or hands detected\. Seen: - gaze 7b 4a/);
});

test('save / load: the last 60 lines through a store; a broken or missing store is an empty log', () => {
  const mem = new Map();
  const store = { setItem: (k, v) => mem.set(k, v), getItem: (k) => mem.get(k) ?? null };
  const lines = Array.from({ length: 100 }, (_, i) => 'line ' + i);
  assert.equal(save(store, lines), true);
  const back = load(store);
  assert.equal(back.length, 60);
  assert.equal(back[59], 'line 99');
  assert.deepEqual(load({ getItem: () => '{bad' }), []);
  assert.deepEqual(
    load({
      getItem: () => {
        throw new Error('denied');
      },
    }),
    [],
  );
  assert.equal(
    save(
      {
        setItem: () => {
          throw new Error('quota');
        },
      },
      ['x'],
    ),
    false,
  );
  assert.deepEqual(load({ getItem: () => JSON.stringify([1, 'a', null]) }), ['a']);
});

test('buildOf: the build id from the served module URL', () => {
  assert.equal(buildOf('https://x.example/static/b/0123abcd9f/boot.js'), '0123abcd9f');
  assert.equal(buildOf('http://127.0.0.1:8000/static/boot.js'), 'dev');
  assert.equal(buildOf(undefined), 'dev');
  assert.ok(
    noteFor({ mode: 'vr', ms: 1000, build: '0123abcd9f' }).startsWith('build 0123abcd9f; vr 1s'),
  );
});

test('sampleEvery: 1 Hz for the first 30 s of a session, then every 5 s', () => {
  assert.equal(sampleEvery(0), 1000);
  assert.equal(sampleEvery(29999), 1000);
  assert.equal(sampleEvery(30000), 5000);
});

test('mergePeak: every source seen is kept with its largest counts, at most 4', () => {
  const l = {
    handedness: 'left',
    mode: 'tracked-pointer',
    hand: false,
    buttons: 4,
    axes: 2,
    profiles: ['a'],
  };
  let peak = mergePeak([], [l]);
  peak = mergePeak(peak, []); // a sample with nothing (end of session) keeps the peak
  assert.equal(peak.length, 1);
  peak = mergePeak(peak, [
    { ...l, buttons: 7, axes: 4 },
    { ...l, handedness: 'right' },
  ]);
  assert.deepEqual(
    peak.map((x) => [x.handedness, x.buttons, x.axes]),
    [
      ['left', 7, 4],
      ['right', 4, 2],
    ],
  );
  peak = mergePeak(peak, [
    { ...l, hand: true },
    { ...l, mode: 'gaze' },
    { ...l, mode: 'screen' },
  ]);
  assert.equal(peak.length, 4);
});

test('cleanLog: 60 lines of 160 chars, no control characters, no query strings, tokens masked', () => {
  const lines = Array.from({ length: 70 }, (_, i) => 'line ' + i);
  const out = cleanLog(lines);
  assert.equal(out.length, 60);
  assert.equal(out[0], 'line 10');
  const [a] = cleanLog([
    'err \u0007 at https://h.example/api/x?token=abc#frag and ' +
      'Z'.repeat(40) +
      ' ' +
      'y'.repeat(300),
  ]);
  assert.ok(!/[\u0000-\u001f]/.test(a));
  assert.ok(a.includes('https://h.example/api/x') && !a.includes('token=abc'));
  assert.ok(!a.includes('Z'.repeat(40)));
  assert.ok(a.length <= 160);
});

// the probe reports whether compositor quad layers exist (feature detection only)
test('layersInfo: XRWebGLBinding / createQuadLayer / XRQuadLayer / the layers feature', () => {
  function B() {}
  B.prototype.createQuadLayer = () => null;
  function Q() {}
  assert.deepEqual(
    layersInfo(
      { enabledFeatures: ['local-floor', 'layers'], renderState: { layers: [] } },
      { XRWebGLBinding: B, XRQuadLayer: Q },
    ),
    { binding: true, create_quad: true, quad_layer: true, feature: true, render_layers: true },
  );
  assert.deepEqual(layersInfo({ enabledFeatures: ['local'], renderState: {} }, {}), {
    binding: false,
    create_quad: false,
    quad_layer: false,
    feature: false,
    render_layers: false,
  });
  assert.equal(layersInfo(null, {}).feature, false);
});

// a simulated crash: the page marks the session, mirrors its log and error, and dies (no clean end); the next load
// finds the record and reports it; a clean end leaves nothing
const memStore = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    m,
  };
};
test('crash mirror: unclean run -> a report with the whole error on the next load; a clean end -> nothing', () => {
  const st = memStore();
  assert.equal(crashPending(st), null);
  crashStart(st, { build: 'abc123', mode: 'ar', now: 1000 });
  const lines = Array.from({ length: 260 }, (_, i) => 'line ' + i);
  let err;
  try {
    null.x;
  } catch (e) {
    err = errText({ error: e });
  }
  assert.ok(
    err.message.includes('null') && err.stack.length > 20 && err.message.length > 30,
    JSON.stringify(err),
  );
  assert.ok(crashMirror(st, lines, { err, now: 4000 }));
  // the page dies here: no crashClean. The next load:
  const rec = crashPending(st);
  assert.ok(
    rec && rec.lines.length === CRASH_LINES && rec.lines[rec.lines.length - 1] === 'line 259',
  );
  const rep = crashReport(rec);
  assert.match(rep.note, /previous session ended without a clean exit/);
  assert.equal(rep.mode, 'ar');
  assert.equal(rep.log.length, 60);
  assert.equal(rep.crash.message, err.message, 'the whole message, not 60 chars');
  assert.equal(rep.crash.stack, err.stack);
  assert.equal(rep.crash.lines, CRASH_LINES);
  assert.equal(rep.crash.last, 4000);
  crashClean(st);
  assert.equal(crashPending(st), null);
  // a clean run: start, mirror, clean -> nothing on the next load; a mirror without a start writes nothing
  crashStart(st, { build: 'b', mode: 'vr' });
  crashMirror(st, ['x']);
  crashClean(st);
  assert.equal(crashPending(st), null);
  assert.equal(crashMirror(st, ['y']), false);
  st.setItem(CRASH_KEY, '{bad json');
  assert.equal(crashPending(st), null);
  assert.deepEqual(errText({ reason: 'plain string' }), { message: 'plain string', stack: '' });
});

test('the 5 s summary has gpu (null when no timer query), upload, deferredPerS and the layers; perfLine shows them when present', () => {
  const run = (parts) => {
    const acc = perfCreate();
    let out = null;
    for (let i = 0; i < 6; i++) out = perfFeed(acc, 1000 + i * 1000, parts(i), 16) || out;
    return out;
  };
  const none = run(() => ({ update: 1, physics: 1, scene: 1, render: 3, work: 6 }));
  assert.equal(none.gpu, null);
  assert.equal(none.upload, 0);
  assert.equal(none.deferredPerS, 0);
  assert.equal(none.layers, null);
  assert.ok(
    !/gpu|upload /.test(perfLine({ ...none, upload: undefined })),
    'a summary without the new parts prints as before',
  );
  const layers = { fleet: { meshes: 40, calls: 12 }, panels: { meshes: 3, calls: 3 }, room: null };
  const full = run((i) => ({
    update: 1,
    physics: 1,
    scene: 1,
    render: 3,
    upload: 2,
    work: 8,
    gpu: i % 2 ? 4 : null,
    deferred: 1,
    layers,
  }));
  assert.equal(full.upload, 2);
  assert.equal(full.gpu, 4);
  assert.ok(full.deferredPerS > 0);
  assert.deepEqual(full.layers, layers);
  const line = perfLine(full);
  assert.match(line, /upload 2/);
  assert.match(line, /gpu 4/);
  assert.match(line, /deferred\/s/);
  assert.match(line, /fleet 40\/12 panels 3\/3 room -/);
  assert.match(perfLine({ ...full, gpu: null }), /upload 2/);
  assert.ok(!/gpu/.test(perfLine({ ...full, gpu: null })));
});

test('the GPU timer is null-safe, samples every Nth frame and reads back later', () => {
  assert.equal(createGpuTimer(null).available, false);
  assert.equal(createGpuTimer({ getExtension: () => null }).available, false);
  const t0 = createGpuTimer({ getExtension: () => null });
  assert.equal(t0.begin(), false);
  t0.end();
  assert.equal(t0.take(), null);
  let ready = false,
    disjoint = false,
    made = 0,
    began = 0;
  const gl = {
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    getExtension: () => ({ TIME_ELAPSED_EXT: 7, GPU_DISJOINT_EXT: 8 }),
    createQuery: () => ({ id: ++made }),
    beginQuery: () => {
      began++;
    },
    endQuery() {},
    deleteQuery() {},
    getQueryParameter: (q, p) => (p === 1 ? ready : 2500000),
    getParameter: () => disjoint,
  };
  const t = createGpuTimer(gl, { every: 2 });
  assert.ok(t.available);
  assert.equal(t.begin(), false); // frame 1: not due
  assert.equal(t.begin(), true);
  t.end(); // frame 2: a query
  assert.equal(t.begin(), false);
  assert.equal(t.take(), null, 'not finished yet');
  ready = true;
  t.begin(); // polls the finished query
  assert.equal(t.take(), 2.5);
  assert.equal(t.take(), null, 'taken once');
  assert.equal(began, 2, 'the poll frame was also due and started the next query');
  ready = false;
  t.begin();
  t.begin();
  t.end();
  ready = true;
  disjoint = true;
  t.begin();
  assert.equal(t.take(), null, 'a disjoint timer gives null');
});

test('countLayer counts visible meshes and instanced calls only', () => {
  const m = (extra = {}) => ({ isMesh: true, visible: true, children: [], ...extra });
  const root = {
    visible: true,
    children: [
      m(),
      m({ visible: false }),
      m({ isInstancedMesh: true, count: 0 }),
      m({ isInstancedMesh: true, count: 5 }),
      { visible: true, children: [m(), { isLine: true, visible: true, children: [] }] },
    ],
  };
  assert.deepEqual(countLayer([root]), { meshes: 4, calls: 4 });
  assert.deepEqual(countLayer([]), { meshes: 0, calls: 0 });
  assert.deepEqual(countLayer([{ visible: false, children: [m()] }]), { meshes: 0, calls: 0 });
});
