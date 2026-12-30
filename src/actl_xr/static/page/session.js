import * as pads from '../input/pads.js';
import {
  describeAll,
  inputsKey,
  layersInfo,
  mergePeak,
  sampleEvery,
  save,
  sourceText,
} from '../kernel/diag.js';
import * as net from '../kernel/net.js';
import {
  CRASH_LINES,
  MIRROR_MS,
  crashClean,
  crashMirror,
  crashPending,
  crashReport,
  crashStart,
  errText,
} from '../kernel/perf.js';
import { BUILD, CLOSED_MSG, S, crashStore, setMsg, sleep, store } from './boot.js';
import { renderDiag } from './hello.js';
import { collectExtra, renderProbe } from './probe.js';
import * as xrvis from '../scene/vis.js';

export function captureXrInfo(xrSession, refType) {
  const features = Array.isArray(xrSession.enabledFeatures)
    ? Array.from(xrSession.enabledFeatures).map(String).slice(0, 12)
    : [];
  const info = {
    blend: xrSession.environmentBlendMode || null,
    features,
    spaces: {
      local: true,
      'local-floor': refType === 'local-floor',
      'bounded-floor': features.includes('bounded-floor'),
      unbounded: false,
    },
    inputs: [],
    peak: [],
    layers: layersInfo(xrSession),
  };
  S.log.add(
    'session',
    'layers ' +
      Object.entries(info.layers)
        .map(([k, v]) => k + '=' + (v ? 'yes' : 'no'))
        .join(' '),
  );
  let lastKey = '';
  const refresh = (why) => {
    let srcs = [];
    try {
      srcs = xrSession.inputSources ? Array.from(xrSession.inputSources) : [];
    } catch {
      srcs = [];
    }
    info.inputs = describeAll(srcs);
    info.peak = mergePeak(info.peak, info.inputs);
    const key = inputsKey(info.inputs);
    if (key !== lastKey || why === 'change') {
      lastKey = key;
      S.log.add(
        'inputs',
        (why === 'change' ? 'change: ' : '') +
          (info.inputs.length ? info.inputs.map(sourceText).join(' | ') : 'none'),
      );
    }
    S.sess = {
      ...(S.sess || {}),
      blend: info.blend,
      features: info.features,
      spaces: info.spaces,
      peak: info.peak,
      layers: info.layers,
    };
    S.xrInfo = info;
  };
  try {
    S.pads = pads.snapshot({ ...pads.live(xrSession && xrSession.inputSources), when: 'session' });
    S.log.add('gamepads', pads.text(S.pads));
  } catch {
    /* no gamepad API */
  }
  S.log.add(
    'session',
    `started ${S.mode}: blend ${info.blend}, ref ${refType}, features ${features.join(',') || '-'}`,
  );
  const onChange = () => refresh('change');
  try {
    xrSession.addEventListener('inputsourceschange', onChange);
  } catch {
    /* ignore */
  }
  // 1 Hz for the first 30 s (the headset's sources may appear late), then every 5 s; the peak list is what the probe reports
  const t0 = Date.now();
  const schedule = () => {
    S.tick = setTimeout(
      () => {
        refresh('tick');
        schedule();
      },
      sampleEvery(Date.now() - t0),
    );
  };
  schedule();
  S.refreshInputs = () => refresh('end');
  S.detachInputs = () => {
    if (S.tick) {
      clearTimeout(S.tick);
      S.tick = null;
    }
    try {
      xrSession.removeEventListener('inputsourceschange', onChange);
    } catch {
      /* gone */
    }
  };
  S.sess = { mode: S.mode, blend: info.blend, features, spaces: info.spaces, peak: [] };
  refresh('start');
  return info;
}

// visibility, tracking, resets and the bounds of the play space go to the log and the probe; the session survives a
// 'hidden' / 'visible-blurred' spell untouched and the controller re-syncs once the runtime shows it again
export function watchVisibility(scene, xrSession) {
  try {
    const w = xrvis.createWatch({ log: S.log });
    S.vis = w;
    w.attach(xrSession, {
      resume: (info) => {
        if (S.ctl && typeof S.ctl.resume === 'function') S.ctl.resume(info);
      },
    });
    S.log.add(
      'vis',
      'session ' +
        (xrSession.visibilityState || '?') +
        ', page ' +
        (typeof document !== 'undefined' ? document.visibilityState : '?'),
    );
    try {
      w.watchSpace(scene.renderer.xr.getReferenceSpace(), 'floor space');
    } catch {
      /* none */
    }
    const granted = Array.from(xrSession.enabledFeatures || []).map(String);
    if (!granted.includes('bounded-floor')) {
      w.bounds(null, 'not granted');
      return;
    }
    Promise.resolve()
      .then(() => xrSession.requestReferenceSpace('bounded-floor'))
      .then((bs) => {
        if (S.vis !== w) return;
        let pts = null;
        try {
          pts = bs && bs.boundsGeometry;
        } catch {
          pts = null;
        }
        w.bounds(pts, 'granted');
        w.watchSpace(bs, 'bounded-floor');
      })
      .catch((e) => {
        if (S.vis === w) w.bounds(null, 'refused: ' + ((e && e.message) || e));
      });
  } catch (e) {
    S.log.add('vis', 'watch failed: ' + ((e && e.message) || e));
  }
}

function cleanupScene() {
  if (S.cleanup) {
    try {
      S.cleanup();
    } catch {
      /* ignore */
    }
    S.cleanup = null;
  }
  if (S.ctl && typeof S.ctl.dispose === 'function') {
    try {
      S.ctl.dispose();
    } catch {
      /* ignore */
    }
  }
  if (S.scene) {
    try {
      S.scene.dispose();
    } catch {
      /* ignore */
    }
  }
  S.scene = null;
  S.ctl = null;
  S.helloState = null;
  if (typeof window !== 'undefined' && window.__xr) {
    try {
      delete window.__xr;
    } catch {
      window.__xr = undefined;
    }
  }
  if (typeof document !== 'undefined') {
    const c = document.getElementById('xr-canvas');
    if (c) c.hidden = true;
    document.body.classList.remove('xr-preview');
  }
  S.ready = false;
}

// the crash mirror (diag.crash*): marked at a session's start, refreshed every 3 s and on hide, cleared on a clean end
function mirrorCrash() {
  const st = crashStore();
  if (st && S.crashOn) crashMirror(st, S.log.tail(CRASH_LINES), { err: S.lastErrFull || null });
}

export function crashBegin() {
  const st = crashStore();
  if (!st) return;
  crashStart(st, { build: BUILD, mode: S.hello ? 'hello' : S.mode });
  S.crashOn = true;
  clearInterval(S.crashTimer);
  S.crashTimer = setInterval(mirrorCrash, MIRROR_MS);
}

function crashEnd() {
  S.crashOn = false;
  clearInterval(S.crashTimer);
  S.crashTimer = null;
  const st = crashStore();
  if (st) crashClean(st);
}

// the previous run died without a clean end: upload what it mirrored as a probe report, then forget it
export async function reportCrash() {
  const st = crashStore();
  const rec = st ? crashPending(st) : null;
  if (!rec) return;
  try {
    await net.api.probe({
      ...crashReport(rec),
      ua: (typeof navigator !== 'undefined' && navigator.userAgent) || '',
    });
    S.log.add(
      'page',
      'previous session ended without a clean exit: reported (' +
        ((rec.err && rec.err.message) || 'no error caught') +
        ')',
    );
  } catch (e) {
    S.log.add('error', 'crash report: ' + ((e && e.message) || e));
  }
  crashClean(st);
}

export function persistLog() {
  const st = store();
  if (st) save(st, S.log.tail(60));
}

// The one place a session is released. Idempotent: the 'end' event, Exit, pagehide and the early-failure path all come here.
export function onXrEnd(xrSession, by) {
  if (S.endHandled) return;
  if (S.xrSession && xrSession && S.xrSession !== xrSession) return;
  S.endHandled = true;
  const ms = S.startedAt ? Date.now() - S.startedAt : 0;
  S.endedBy = S.endedBy || by || 'runtime';
  if (S.refreshInputs) {
    try {
      S.refreshInputs();
    } catch {
      /* ignore */
    }
  }
  if (S.detachInputs) {
    try {
      S.detachInputs();
    } catch {
      /* ignore */
    }
    S.detachInputs = null;
  }
  S.sess = { ...(S.sess || {}), ms };
  if (S.vis) {
    try {
      S.sess.vis = S.vis.line().slice(0, 400);
      S.vis.detach();
    } catch {
      /* ignore */
    }
  }
  crashEnd();
  const extra = collectExtra();
  try {
    if (S.scene) {
      const st = S.scene.stats();
      S.sess.fps = st.fpsAvg;
      S.sess.p95 = st.p95ms;
    }
  } catch {
    /* ignore */
  }
  S.lastExtra = extra;
  S.log.add('session', `ended after ${(ms / 1000).toFixed(1)} s by ${S.endedBy}`);
  cleanupScene();
  S.xrSession = null;
  S.vis = null;
  S.refreshInputs = null;
  if (S.hiddenTimer) {
    clearTimeout(S.hiddenTimer);
    S.hiddenTimer = null;
  }
  persistLog();
  if (S.table && S.caps && S.session) renderProbe(S.table, S.caps, S.session, extra);
  renderDiag();
  setMsg(
    CLOSED_MSG +
      (S.endedBy === 'user' || S.endedBy === 'exit' ? '' : ' (' + S.endedBy + ')') +
      '. Enter AR or VR to go back in.',
    'closed',
  );
  focusEnter();
}

// After a session the Enter buttons work at once (a fresh canvas, context and renderer are made on the next press); focus the one used.
function focusEnter() {
  if (typeof document === 'undefined') return;
  const id = S.mode === 'ar' ? 'xr-enter-ar' : S.mode === 'vr' ? 'xr-enter-vr' : 'xr-preview';
  const b = document.querySelector(`[data-testid="${id}"]`);
  if (b && !b.disabled) {
    try {
      b.focus();
    } catch {
      /* not focusable */
    }
  }
}

// Ask the session to end and wait (a second at most) for the runtime to say so; if it stays silent the page lets go anyway.
export async function endSession(by = 'exit') {
  const xs = S.xrSession;
  if (!xs) {
    if (S.scene) {
      S.endedBy = by;
      S.endHandled = true;
      S.log.add('session', 'preview closed (' + by + ')');
      cleanupScene();
      persistLog();
      renderDiag();
      setMsg(CLOSED_MSG + '. Enter AR or VR to go back in.', 'closed');
      focusEnter();
    }
    return;
  }
  S.userEnded = true;
  S.endedBy = S.endedBy || by;
  const done = new Promise((res) => {
    try {
      xs.addEventListener('end', () => res(true), { once: true });
    } catch {
      res(false);
    }
  });
  try {
    await xs.end();
  } catch (e) {
    S.log.add('error', 'end(): ' + ((e && e.message) || e));
  }
  await Promise.race([done, sleep(1000)]);
  if (!S.endHandled) onXrEnd(xs, by);
}

function endNow(by) {
  // synchronous variant for pagehide/unload: no time to wait
  const xs = S.xrSession;
  if (!xs) return;
  S.userEnded = true;
  S.endedBy = S.endedBy || by;
  try {
    xs.end();
  } catch {
    /* already over */
  }
  try {
    onXrEnd(xs, by);
  } catch {
    /* ignore */
  }
}

export function pageListeners() {
  if (typeof window === 'undefined' || S.listeners.length) return;
  const on = (t, fn, target = window) => {
    target.addEventListener(t, fn);
    S.listeners.push(() => target.removeEventListener(t, fn));
  };
  on('pagehide', () => endNow('pagehide'));
  on('beforeunload', () => endNow('beforeunload'));
  // A page hidden for 2 s ends the session (it was left in the background), but while the session itself is not 'visible'
  // the runtime has the view (the headset's Room View outside the playspace, the system menu), so the page waits (vis.hiddenEndMs)
  on(
    'visibilitychange',
    () => {
      const xs = S.xrSession;
      if (S.vis && xs) S.vis.doc(document.visibilityState, false);
      if (document.visibilityState === 'hidden') {
        if (S.hiddenTimer || !xs) return;
        const at = Date.now();
        let told = false;
        const check = () => {
          S.hiddenTimer = null;
          if (document.visibilityState !== 'hidden' || !S.xrSession) return;
          const xv = S.xrSession.visibilityState,
            limit = xrvis.hiddenEndMs(xv),
            held = Date.now() - at;
          if (held >= limit) {
            S.log.add(
              'session',
              'page hidden for ' +
                Math.round(held / 1000) +
                ' s (session ' +
                (xv || '?') +
                '): ending the session',
            );
            endNow('hidden');
            return;
          }
          if (!told) {
            told = true;
            if (S.vis) S.vis.doc('hidden', true);
            else S.log.add('session', 'page hidden, session ' + xv + ': kept');
          }
          S.hiddenTimer = setTimeout(check, Math.min(xrvis.HIDDEN_END_MS, limit - held));
        };
        S.hiddenTimer = setTimeout(check, xrvis.HIDDEN_END_MS);
      } else if (S.hiddenTimer) {
        clearTimeout(S.hiddenTimer);
        S.hiddenTimer = null;
      }
    },
    document,
  );
  // the whole message and stack are kept (the log line is cut at 240 chars, the probe's at 160) and mirrored at once
  const keepErr = (e, prefix) => {
    S.errors++;
    const t = errText(e);
    S.lastErr = t.message;
    S.lastErrFull = t;
    const top = (t.stack.split('\n').find((l) => /:\d+:\d+/.test(l)) || '').trim();
    S.log.add(
      'error',
      prefix +
        t.message +
        (e && e.filename ? ' @' + String(e.filename).split('/').pop() + ':' + e.lineno : '') +
        (top ? ' | ' + top : ''),
    );
    mirrorCrash();
  };
  on('error', (e) => keepErr(e, ''));
  on('unhandledrejection', (e) => keepErr(e, 'unhandled: '));
  on('pagehide', () => mirrorCrash());
  on('visibilitychange', () => mirrorCrash(), document);
}
