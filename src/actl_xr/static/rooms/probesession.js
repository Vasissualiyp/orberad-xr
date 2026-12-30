import { createSourceStats } from '../kernel/diag.js';
import { post } from '../kernel/net.js';
import {
  ROOM_FEATURES,
  apiPresence,
  msgOf,
  raceTimeout,
  reportInputs,
  reportLog,
  roomsBlock,
  sessionInit,
  stageInfo,
  tryCalls,
} from './probe.js';

// The 'Probe AR features' button: one 6 s immersive-ar session (vr when no ar), tryCalls on frame 30,
// ends itself and posts /api/x/xr/probe with the rooms block.
export async function runProbeSession(xr, mode, { log, onDone } = {}) {
  let xrs = xr || null;
  if (!xrs || typeof xrs.requestSession !== 'function') {
    const nav =
      typeof navigator !== 'undefined' &&
      navigator.xr &&
      typeof navigator.xr.requestSession === 'function'
        ? navigator.xr
        : null;
    if (nav) xrs = nav;
  }
  const logAdd = (kind, text) => {
    try {
      if (log && typeof log.add === 'function') log.add(kind, text);
    } catch {
      /* ignore */
    }
  };
  const nowFn = () =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const msg = (e, max = 120) => msgOf(e, max);

  let labelEl = null;
  if (typeof document !== 'undefined') {
    try {
      labelEl = document.createElement('p');
      labelEl.setAttribute('data-testid', 'xr-probe-running');
      labelEl.textContent = 'Probe running… 6 s';
      const host = document.getElementById('xr-start') || document.body;
      if (host) host.append(labelEl);
    } catch {
      labelEl = null;
    }
  }
  const removeLabel = () => {
    try {
      if (labelEl && labelEl.parentNode) labelEl.parentNode.removeChild(labelEl);
    } catch {
      /* ignore */
    }
    labelEl = null;
  };

  let arSup = true,
    vrSup = true;
  if (xrs && typeof xrs.isSessionSupported === 'function') {
    try {
      arSup = !!(await xrs.isSessionSupported('immersive-ar'));
    } catch {
      arSup = false;
    }
    try {
      vrSup = !!(await xrs.isSessionSupported('immersive-vr'));
    } catch {
      vrSup = false;
    }
  }
  const wantVr = mode === 'vr' || !arSup;
  const sessionMode = wantVr ? 'immersive-vr' : 'immersive-ar';
  const reportMode = wantVr ? 'vr' : 'ar';
  const t0 = nowFn();
  const tried = [];
  let session = null;

  if (!xrs || typeof xrs.requestSession !== 'function') {
    tried.push({ call: 'requestSession', ok: false, ms: 0, err: 'absent' });
  } else {
    const opts = sessionInit(
      { requiredFeatures: ['local-floor'], optionalFeatures: [] },
      { room: null, probe: true },
    );
    const ta = nowFn();
    try {
      session = await xrs.requestSession(sessionMode, opts);
    } catch (e) {
      tried.push({
        call: 'requestSession',
        ok: false,
        ms: Math.max(0, Math.round(nowFn() - ta)),
        err: msg(e),
      });
      const tb = nowFn();
      try {
        session = await xrs.requestSession(sessionMode, {
          optionalFeatures: ['local-floor', 'anchors'],
        });
        tried.push({
          call: 'requestSession(retry)',
          ok: true,
          ms: Math.max(0, Math.round(nowFn() - tb)),
          err: '',
        });
      } catch (e2) {
        tried.push({
          call: 'requestSession(retry)',
          ok: false,
          ms: Math.max(0, Math.round(nowFn() - tb)),
          err: msg(e2),
        });
        session = null;
      }
    }
  }

  const baseReport = (extra) => {
    const out = {
      ua: (typeof navigator !== 'undefined' && navigator.userAgent) || '',
      xr: !!xrs,
      vr: vrSup,
      ar: arSup,
      mode: reportMode,
      ...extra,
    };
    return out;
  };
  const postReport = async (report) => {
    let response = null,
      error = null;
    try {
      response = await post('/api/x/xr/probe', { report });
    } catch (e) {
      error = e;
      logAdd('error', 'probe report: ' + msg(e, 160));
    }
    const result = { ok: !error, report, response, error };
    removeLabel();
    try {
      if (typeof onDone === 'function') onDone(result);
    } catch (e) {
      try {
        console.error(e);
      } catch {
        /* ignore */
      }
    }
    return result;
  };

  if (!session) {
    const report = baseReport({
      blend: null,
      spaces: { local: true, 'local-floor': false, 'bounded-floor': false, unbounded: false },
      features: [],
      inputs: [],
      note: 'probe refused',
      rooms: roomsBlock({
        requested: ROOM_FEATURES.slice(),
        granted: [],
        api: apiPresence(null, null),
        tried,
        stage: null,
        resets: 0,
        emulated: false,
        tip: { grip: false, fingertip: false },
        room: null,
        drift: [],
        restart: null,
      }),
    });
    const tail = reportLog(log);
    if (tail) report.log = tail;
    logAdd('session', 'probe refused');
    return postReport(report);
  }

  logAdd('session', 'probe started ' + sessionMode);
  let refSpace = null;
  try {
    refSpace = await session.requestReferenceSpace('local-floor');
  } catch {
    try {
      refSpace = await session.requestReferenceSpace('local');
    } catch {
      refSpace = null;
    }
  }
  let boundedSpace = null;
  if (typeof session.requestReferenceSpace === 'function') {
    try {
      const bs = await raceTimeout(session.requestReferenceSpace('bounded-floor'), 1000);
      if (bs && 'boundsGeometry' in bs) boundedSpace = bs;
    } catch {
      boundedSpace = null;
    }
  }

  let resets = 0;
  const onReset = () => {
    resets = Math.min(1000, resets + 1);
    logAdd('probe', 'reference space reset');
  };
  if (refSpace && typeof refSpace.addEventListener === 'function') {
    try {
      refSpace.addEventListener('reset', onReset);
    } catch {
      /* unsupported */
    }
  }

  let frames = 0,
    lastFrame = null,
    emulated = false,
    grip = false,
    fingertip = false;
  const srcStats = createSourceStats();
  let startedCalls = false,
    callPromise = null,
    callResults = null;
  let ended = false,
    finishPromise = null,
    resolveDone = null;
  const donePromise = new Promise((resolve) => {
    resolveDone = resolve;
  });
  let rafId = null,
    timer = null;

  const sampleSources = () => {
    let sources = [];
    try {
      sources = session.inputSources ? Array.from(session.inputSources) : [];
    } catch {
      sources = [];
    }
    for (const s of sources) {
      if (!s) continue;
      try {
        if (s.gripSpace) grip = true;
      } catch {
        /* ignore */
      }
      try {
        const hand = s.hand;
        if (hand) {
          if (typeof hand.get === 'function' && hand.get('index-finger-tip')) fingertip = true;
          else if (typeof hand.has === 'function' && hand.has('index-finger-tip')) fingertip = true;
        }
      } catch {
        /* ignore */
      }
    }
  };

  const kickCalls = (frame) => {
    if (startedCalls) return;
    startedCalls = true;
    callPromise = tryCalls(session, frame || null, refSpace, {
      now: () => nowFn(),
      timeoutMs: 1500,
    })
      .then((list) => {
        callResults = list;
        return list;
      })
      .catch(() => {
        callResults = [];
        return [];
      });
  };

  const finish = (callEnd) => {
    if (finishPromise) return finishPromise;
    finishPromise = (async () => {
      ended = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (rafId != null && typeof session.cancelAnimationFrame === 'function') {
        try {
          session.cancelAnimationFrame(rafId);
        } catch {
          /* ignore */
        }
      }
      if (refSpace && typeof refSpace.removeEventListener === 'function') {
        try {
          refSpace.removeEventListener('reset', onReset);
        } catch {
          /* ignore */
        }
      }
      if (typeof session.removeEventListener === 'function') {
        try {
          session.removeEventListener('end', onSessionEnd);
        } catch {
          /* ignore */
        }
      }
      let stage = null;
      if (boundedSpace && lastFrame) {
        try {
          const pose =
            typeof lastFrame.getPose === 'function'
              ? lastFrame.getPose(boundedSpace, refSpace)
              : null;
          stage = stageInfo(boundedSpace, pose);
        } catch {
          stage = null;
        }
      }
      const api = apiPresence(session, lastFrame || {});
      sampleSources();
      logAdd('inputs', 'end ' + srcStats.line());
      if (!startedCalls) kickCalls(lastFrame);
      if (callEnd) {
        try {
          if (typeof session.end === 'function') await session.end();
        } catch {
          /* already over */
        }
      }
      let list = callResults;
      if (!list && callPromise) {
        const raced = await Promise.race([
          callPromise,
          new Promise((resolve) => setTimeout(() => resolve(null), 2000)),
        ]);
        list = Array.isArray(raced) ? raced : callResults || [];
      }
      if (!Array.isArray(list)) list = [];
      const enabled = Array.isArray(session.enabledFeatures)
        ? session.enabledFeatures.map(String)
        : [];
      const granted = enabled.filter((f) => ROOM_FEATURES.includes(f)).slice(0, 16);
      const report = baseReport({
        blend: session.environmentBlendMode || null,
        spaces: {
          local: true,
          'local-floor': enabled.includes('local-floor'),
          'bounded-floor': enabled.includes('bounded-floor'),
          unbounded: enabled.includes('unbounded'),
        },
        features: enabled.map((f) => f.slice(0, 40)).slice(0, 12),
        // read while frames ran: after session.end() the list is always empty
        inputs: srcStats.rows().length ? srcStats.report() : reportInputs(session),
        note: (
          'probe ' +
          reportMode +
          ' ' +
          Math.max(0, Math.round((nowFn() - t0) / 1000)) +
          's ' +
          srcStats.line()
        ).slice(0, 200),
        rooms: roomsBlock({
          requested: ROOM_FEATURES.slice(),
          granted,
          api,
          tried: tried.concat(Array.isArray(list) ? list : []),
          stage,
          resets,
          emulated,
          tip: { grip, fingertip },
          room: null,
          drift: [],
          restart: null,
        }),
      });
      const tail = reportLog(log);
      if (tail) report.log = tail;
      logAdd('session', 'probe ended, ' + (Array.isArray(list) ? list.length : 0) + ' calls');
      const result = await postReport(report);
      if (resolveDone) resolveDone(result);
      return result;
    })();
    return finishPromise;
  };

  const onSessionEnd = () => {
    finish(false);
  };
  if (typeof session.addEventListener === 'function') {
    try {
      session.addEventListener('end', onSessionEnd);
    } catch {
      /* ignore */
    }
  }

  const scheduleNext = () => {
    if (ended || typeof session.requestAnimationFrame !== 'function') return;
    try {
      rafId = session.requestAnimationFrame(onFrame);
    } catch {
      /* timer ends the session */
    }
  };
  const onFrame = (time, frame) => {
    if (ended) return;
    frames++;
    if (frame) {
      lastFrame = frame;
      if (refSpace && typeof frame.getViewerPose === 'function') {
        try {
          const pose = frame.getViewerPose(refSpace);
          if (pose && pose.emulatedPosition === true) emulated = true;
          if (pose && Array.isArray(pose.views)) {
            for (const v of pose.views) if (v && v.emulatedPosition === true) emulated = true;
          }
        } catch {
          /* tracking lost */
        }
      }
    }
    sampleSources();
    if (frame) srcStats.sample(session, frame, refSpace);
    if (frames === 30) kickCalls(frame);
    if (frames === 1 && !(session.inputSources && session.inputSources.length))
      logAdd('inputs', 'frame 1: no input sources yet');
    if (frames === 1 || frames === 30) {
      // the grip/ray spaces a first frame can answer for (no pose = the tip falls back to the ray)
      try {
        logAdd('inputs', 'frame ' + frames + ' ' + srcStats.line());
      } catch {
        /* ignore */
      }
    }
    if (nowFn() - t0 >= 6000) {
      finish(true);
      return;
    }
    scheduleNext();
  };

  timer = setTimeout(() => {
    finish(true);
  }, 6000);
  scheduleNext();
  return donePromise;
}
