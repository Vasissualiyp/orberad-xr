// The boundary: what the runtime does to a running session when the user walks out of the play space. On the headset
// SteamVR turns on Room View (the cameras) outside the playspace and the immersive app is no longer drawn; what WebXR reports for
// that (visibilitychange, a lost or emulated viewer pose, a reference-space reset) was unknown, so every one of them is logged and
// summed into one probe line (`vis`). The session is kept through all of them: nothing is torn down while the runtime has the view,
// and the scene is re-synced when it gives the view back.

// How long a hidden PAGE may stay hidden before the session is ended (the page's rule from the start: a page left in the background
// must give the session back). While the session itself is not 'visible' the runtime has the view (Room View, the system menu, the
// boundary), so the page waits for it much longer instead of ending the session it will want back.
export const HIDDEN_END_MS = 2000;

export const HIDDEN_RUNTIME_MS = 10 * 60 * 1000;

export const TRACK_LOST_MS = 1000; // a pose missing or emulated for this long is logged as lost (shorter dips are counted only)

export function hiddenEndMs(xrVis) {
  return xrVis == null || xrVis === 'visible' ? HIDDEN_END_MS : HIDDEN_RUNTIME_MS;
}

const r1 = (v) => Math.round(v * 10) / 10;

const sec = (ms) => r1(ms / 1000) + ' s';

// The bounds of a bounded-floor space: point count and the extent (m), or null for none / not an array.
export function boundsInfo(points) {
  if (!points || typeof points.length !== 'number') return null;
  const n = points.length;
  if (!n) return { n: 0, w: 0, d: 0 };
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = points[i] || {};
    const x = Number(p.x),
      z = Number(p.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  if (x0 === Infinity) return { n, w: 0, d: 0 };
  return { n, w: r1(x1 - x0), d: r1(z1 - z0) };
}

// Pose state from one frame: 'ok' | 'emulated' | 'lost'
export function poseState(pose) {
  if (!pose) return 'lost';
  return pose.emulatedPosition === true ? 'emulated' : 'ok';
}

export function createWatch({ log = null, now = () => Date.now() } = {}) {
  const add = (msg) => {
    try {
      if (log) log.add('vis', msg);
    } catch {
      /* diagnostics only */
    }
  };
  const st = {
    vis: 'visible',
    since: now(),
    changes: 0,
    hiddenMs: 0,
    blurredMs: 0,
    lastAway: 0,
    doc: 'visible',
    docHidden: 0,
    kept: 0,
    pose: 'ok',
    poseSince: 0,
    lost: 0,
    emulated: 0,
    lostMs: 0,
    dips: 0,
    resets: 0,
    bounds: undefined,
    inputs: 0,
    resumes: 0,
  };
  let onResume = null;
  const offs = [];

  function setVis(next, why) {
    if (!next || next === st.vis) return;
    const t = now(),
      held = t - st.since,
      from = st.vis;
    if (from === 'hidden') st.hiddenMs += held;
    if (from === 'visible-blurred') st.blurredMs += held;
    st.vis = next;
    st.since = t;
    st.changes++;
    add('session ' + from + ' -> ' + next + ' after ' + sec(held) + (why ? ' (' + why + ')' : ''));
    if (next === 'visible' && from !== 'visible') {
      st.lastAway = held;
      st.resumes++;
      if (onResume) {
        try {
          onResume({ from, ms: held });
        } catch (e) {
          add('resume failed: ' + ((e && e.message) || e));
        }
      }
    }
  }

  function attach(xrSession, { resume = null } = {}) {
    onResume = resume;
    if (!xrSession || typeof xrSession.addEventListener !== 'function') return () => {};
    const on = (type, fn) => {
      try {
        xrSession.addEventListener(type, fn);
        offs.push(() => {
          try {
            xrSession.removeEventListener(type, fn);
          } catch {
            /* gone */
          }
        });
      } catch {
        /* ignore */
      }
    };
    if (typeof xrSession.visibilityState === 'string' && xrSession.visibilityState !== st.vis)
      setVis(xrSession.visibilityState, 'at start');
    on('visibilitychange', () => setVis(String(xrSession.visibilityState || 'visible')));
    on('inputsourceschange', (e) => {
      st.inputs++;
      const a = (e && e.added && e.added.length) || 0,
        r = (e && e.removed && e.removed.length) || 0;
      add('inputs +' + a + ' -' + r + ' (session ' + st.vis + ', pose ' + st.pose + ')');
    });
    return detach;
  }
  function detach() {
    while (offs.length) offs.pop()();
    onResume = null;
  }

  // a reference space's 'reset' (the runtime moved the origin: recenter, a new boundary, relocalisation)
  function watchSpace(space, name) {
    if (!space || typeof space.addEventListener !== 'function') return;
    const fn = (e) => {
      st.resets++;
      let tr = '';
      try {
        const p = e && e.transform && e.transform.position;
        if (p) tr = ' by ' + [p.x, p.y, p.z].map((v) => (Number(v) || 0).toFixed(2)).join(',');
      } catch {
        /* no transform */
      }
      add(name + ' reset' + tr + ' (session ' + st.vis + ')');
    };
    try {
      space.addEventListener('reset', fn);
      offs.push(() => {
        try {
          space.removeEventListener('reset', fn);
        } catch {
          /* gone */
        }
      });
    } catch {
      /* ignore */
    }
  }

  function bounds(points, why) {
    st.bounds = boundsInfo(points);
    add(
      'bounded-floor ' +
        (st.bounds
          ? st.bounds.n + ' points ' + st.bounds.w + 'x' + st.bounds.d + ' m'
          : 'no bounds') +
        (why ? ' (' + why + ')' : ''),
    );
  }

  // once per frame with the viewer pose (or null): transitions are logged, a dip shorter than TRACK_LOST_MS is only counted
  function frame(pose) {
    const next = poseState(pose),
      t = now();
    if (next === st.pose) {
      if (next !== 'ok' && !st.poseLogged && t - st.poseSince >= TRACK_LOST_MS) {
        st.poseLogged = true;
        if (next === 'lost') st.lost++;
        else st.emulated++;
        add('tracking ' + next + ' (session ' + st.vis + ')');
      }
      return next;
    }
    const was = st.pose,
      held = t - st.poseSince;
    st.pose = next;
    st.poseSince = t;
    if (was !== 'ok') {
      if (st.poseLogged) {
        st.lostMs += held;
        add('tracking back after ' + sec(held) + ' ' + was);
      } else st.dips++;
    }
    st.poseLogged = false;
    return next;
  }

  function doc(state, kept) {
    st.doc = state;
    if (kept)
      st.kept++; // the same spell, now known to be kept: not a second hide
    else if (state === 'hidden') st.docHidden++;
    add('page ' + state + ' (session ' + st.vis + ')' + (kept ? ': session kept' : ''));
  }

  function line() {
    const t = now(),
      cur = t - st.since;
    const hidden = st.hiddenMs + (st.vis === 'hidden' ? cur : 0),
      blurred = st.blurredMs + (st.vis === 'visible-blurred' ? cur : 0);
    const b =
      st.bounds === undefined
        ? 'unasked'
        : st.bounds
          ? st.bounds.n + 'pt ' + st.bounds.w + 'x' + st.bounds.d
          : 'none';
    return (
      'session ' +
      st.vis +
      ' changes ' +
      st.changes +
      ' hidden ' +
      sec(hidden) +
      ' blurred ' +
      sec(blurred) +
      ' resumes ' +
      st.resumes +
      ' | page hidden ' +
      st.docHidden +
      ' kept ' +
      st.kept +
      ' | pose ' +
      st.pose +
      ' lost ' +
      st.lost +
      ' emulated ' +
      st.emulated +
      ' (' +
      sec(st.lostMs) +
      ', dips ' +
      st.dips +
      ') | resets ' +
      st.resets +
      ' | bounds ' +
      b +
      ' | inputs changes ' +
      st.inputs
    );
  }

  return { attach, detach, watchSpace, bounds, frame, doc, setVis, line, state: () => ({ ...st }) };
}
