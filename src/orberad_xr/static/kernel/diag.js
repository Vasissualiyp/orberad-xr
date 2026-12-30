// Headset diagnostics: a rolling log, input-source descriptions and the session-lifecycle rules.
// Pure (the clock and the store are passed in); node-tested (tests/js/diag.test.mjs).
export const KEEP = 200;

export const STORE_KEY = 'xr-diag-log';

export const EARLY_END_MS = 1500;

export const RETRY_WAIT_MS = 800;

export const NO_INPUT_MS = 3000;

export const REFUSED =
  'The headset runtime refused the session twice. Quit the browser completely and reopen it, or restart the headset.';

const s1 = (v, n) =>
  String(v == null ? '' : v)
    .replace(/\s+/g, ' ')
    .slice(0, n);

export function createLog({ now = Date.now, max = KEEP } = {}) {
  const t0 = now();
  const rows = [];
  const subs = new Set();
  const log = {
    t0,
    add(kind, text) {
      const t = (now() - t0) / 1000;
      const row = { t: Math.round(t * 10) / 10, kind: s1(kind, 12), text: s1(text, 240) };
      rows.push(row);
      while (rows.length > max) rows.shift();
      for (const fn of subs) {
        try {
          fn(row);
        } catch {
          /* a subscriber must not break logging */
        }
      }
      return row;
    },
    rows: () => rows.slice(),
    tail: (n) => rows.slice(-Math.max(0, n)).map(fmt),
    clear() {
      rows.length = 0;
    },
    on(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    load(lines) {
      for (const l of (Array.isArray(lines) ? lines : [])
        .filter((x) => typeof x === 'string')
        .slice(-max))
        rows.push({ t: 0, kind: 'prev', text: s1(l, 240), raw: true });
    },
  };
  return log;
}

export function fmt(row) {
  if (row.raw) return row.text;
  return `${row.t.toFixed(1).padStart(6)}s ${row.kind.padEnd(7)} ${row.text}`;
}

// One input source as plain facts: which hand, how it points, what it reports.
export function describeSource(src) {
  if (!src) return null;
  const pad = src.gamepad;
  return {
    handedness: s1(src.handedness || 'none', 8),
    mode: s1(src.targetRayMode || '?', 20),
    profiles: src.profiles
      ? Array.from(src.profiles)
          .slice(0, 6)
          .map((p) => s1(p, 60))
      : [],
    hand: !!src.hand,
    buttons: pad && pad.buttons ? Math.min(32, pad.buttons.length) : 0,
    axes: pad && pad.axes ? Math.min(16, pad.axes.length) : 0,
  };
}

export const sourceText = (d) =>
  d
    ? `${d.handedness[0] === 'l' ? 'L' : d.handedness[0] === 'r' ? 'R' : '-'} ${d.mode}${d.hand ? ' hand' : ''} ${d.buttons}b ${d.axes}a [${d.profiles.join(',')}]`
    : '-';

export const describeAll = (sources) =>
  (Array.isArray(sources) ? sources : []).map(describeSource).filter(Boolean).slice(0, 4);

export const inputsKey = (list) => JSON.stringify(list || []);

// The server keeps `note` (200 chars) of a probe report; this is the one line that carries what the headset did.
export function noteFor({ mode, ms, endedBy, inputs, errors, lastErr, build }) {
  const ins =
    (inputs || []).map((d) => `${d.handedness[0] || '-'}:${d.hand ? 'hand' : d.mode}`).join(',') ||
    'none';
  const bits = [
    `${mode || '?'} ${Math.round((ms || 0) / 1000)}s`,
    `end ${endedBy || '?'}`,
    `in ${ins}`,
  ];
  if (build) bits.unshift('build ' + s1(build, 16));
  if (errors) bits.push(`err ${errors}` + (lastErr ? ' ' + s1(lastErr, 60) : ''));
  return bits.join('; ').slice(0, 200);
}

// An early end (the runtime killed the session at once) is retried one time; a user's own end never is.
export function shouldRetry({ ms, attempt, userEnded }) {
  return !userEnded && attempt < 1 && ms < EARLY_END_MS;
}

// A panel notice when no controller or hand has a pose some time after the session started.
export function noInputNotice({ ms, sources, live }) {
  if (ms < NO_INPUT_MS || live > 0) return null;
  const seen = (sources || []).length
    ? 'Seen: ' + (sources || []).map(sourceText).join(' | ')
    : 'The session reports no input sources.';
  return 'No controllers or hands detected. ' + seen;
}

// A page left in the background (the headset menu) must give the session back: hidden for more than 2 s ends it.
export const HIDDEN_END_MS = 2000;

export function save(store, lines) {
  try {
    store.setItem(STORE_KEY, JSON.stringify(Array.isArray(lines) ? lines.slice(-60) : []));
    return true;
  } catch {
    return false;
  }
}

export function load(store) {
  try {
    const v = JSON.parse(store.getItem(STORE_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-60) : [];
  } catch {
    return [];
  }
}

// The build that runs: the module URL of a served page is /static/b/<build>/...; a plain URL has none ('dev').
export function buildOf(url) {
  const m = /\/b\/([0-9a-f]{6,16})\//.exec(String(url || ''));
  return m ? m[1] : 'dev';
}

// Input sources are sampled every second for the first 30 s of a session, then every 5 s (and on every inputsourceschange).
export const SAMPLE_FAST_MS = 30000;

export const sampleEvery = (ms) => (ms < SAMPLE_FAST_MS ? 1000 : 5000);

// The peak list: every source ever seen in the session (by hand, mode and hand-tracking), the largest button/axis counts kept.
export function mergePeak(peak, list) {
  const out = (Array.isArray(peak) ? peak : []).map((d) => ({ ...d }));
  for (const d of Array.isArray(list) ? list : []) {
    if (!d) continue;
    const i = out.findIndex(
      (x) => x.handedness === d.handedness && x.mode === d.mode && !!x.hand === !!d.hand,
    );
    if (i < 0) {
      if (out.length < 4) out.push({ ...d });
      continue;
    }
    const x = out[i];
    out[i] = {
      ...x,
      buttons: Math.max(x.buttons || 0, d.buttons || 0),
      axes: Math.max(x.axes || 0, d.axes || 0),
      profiles: d.profiles && d.profiles.length ? d.profiles : x.profiles,
    };
  }
  return out;
}

// The log tail a probe report carries (the server applies the same rules): <= 60 lines of <= 160 chars, no control characters, no
// query strings on URLs, and long token-like runs masked.
export function cleanLog(lines, { max = 60, width = 160 } = {}) {
  const out = [];
  for (const raw of (Array.isArray(lines) ? lines : []).slice(-max)) {
    let t = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
    t = t.replace(/(https?:\/\/[^\s?#]+)[?#]\S*/gi, '$1');
    t = t.replace(/[A-Za-z0-9_\-+/=]{32,}/g, '[…]');
    out.push(t.slice(0, width));
  }
  return out;
}

// ---- frame-gap watchdog ------------------------------------------------------------------------------------------
export const GAP_MS = 120;

const marks = [];

const clock = () => (globalThis.performance ? performance.now() : Date.now());

export function mark(label) {
  marks.push({ t: clock(), label: String(label).slice(0, 80) });
  if (marks.length > 24) marks.shift();
}

export function marksSince(t) {
  return marks.filter((m) => m.t >= t).map((m) => m.label);
}

export function createWatchdog({ log = null, gapMs = GAP_MS } = {}) {
  let last = 0,
    worst = 0;
  const gaps = [];
  return {
    // t: the frame's time (ms, same clock as mark); returns the gap when it was a stall
    frame(t) {
      const gap = last ? t - last : 0;
      last = t;
      if (gap > gapMs) {
        const before = marksSince(t - gap - 400);
        const line =
          'frame gap ' +
          Math.round(gap) +
          ' ms' +
          (before.length ? ' after: ' + before.slice(-4).join(' · ') : '');
        gaps.push({ t, gap: Math.round(gap), before: before.slice(-4) });
        if (gaps.length > 20) gaps.shift();
        if (log && typeof log.add === 'function') log.add('frame', line);
        worst = Math.max(worst, gap);
        return gap;
      }
      return 0;
    },
    gaps: () => gaps.slice(),
    worst: () => worst,
    reset() {
      gaps.length = 0;
      worst = 0;
    },
  };
}

// What each input source can really give a frame: the probe used to read `inputSources` after the
// session had ended, which is always empty. This is sampled while frames run and says why a tip is missing:
// no sources at all, a source without gripSpace, or a space that returns no pose.
export function createSourceStats() {
  const rows = new Map();
  let frames = 0,
    withSources = 0,
    maxSources = 0;
  const poseOk = (frame, space, ref) => {
    try {
      return !!(space && frame && typeof frame.getPose === 'function' && frame.getPose(space, ref));
    } catch {
      return false;
    }
  };
  return {
    sample(session, frame, ref) {
      frames++;
      let list = [];
      try {
        list = session && session.inputSources ? Array.from(session.inputSources) : [];
      } catch {
        list = [];
      }
      if (list.length) withSources++;
      maxSources = Math.max(maxSources, list.length);
      for (const src of list.slice(0, 4)) {
        if (!src) continue;
        const d = describeSource(src);
        const key = [d.handedness, d.mode, d.profiles.join('+')].join('|');
        let r = rows.get(key);
        if (!r) {
          if (rows.size >= 4) continue;
          r = { ...d, frames: 0, gripSpace: false, gripPose: 0, rayPose: 0, joints: 0 };
          rows.set(key, r);
        }
        r.frames++;
        let gs = null,
          rs = null;
        try {
          gs = src.gripSpace || null;
        } catch {
          gs = null;
        }
        try {
          rs = src.targetRaySpace || null;
        } catch {
          rs = null;
        }
        if (gs) r.gripSpace = true;
        if (poseOk(frame, gs, ref)) r.gripPose++;
        if (poseOk(frame, rs, ref)) r.rayPose++;
        try {
          const tip =
            src.hand && typeof src.hand.get === 'function'
              ? src.hand.get('index-finger-tip')
              : null;
          if (tip && poseOk(frame, tip, ref)) r.joints++;
        } catch {
          /* no hand */
        }
      }
    },
    rows: () => [...rows.values()].map((r) => ({ ...r })),
    line() {
      const per = [...rows.values()].map(
        (r) =>
          `${r.handedness[0] || '-'} ${r.mode} [${r.profiles.join(',') || 'no profile'}] grip ${r.gripSpace ? r.gripPose + '/' + r.frames : 'none'} ray ${r.rayPose}/${r.frames}${r.hand ? ' joints ' + r.joints : ''}`,
      );
      return (
        `frames ${frames}, with sources ${withSources}, max ${maxSources}; ` +
        (per.join(' | ') || 'no source seen')
      );
    },
    // rows in the probe report's `inputs` shape
    report: () =>
      [...rows.values()].slice(0, 4).map((r) => ({
        profiles: r.profiles.slice(0, 6),
        hand: !!r.hand,
        handedness: r.handedness,
        buttons: r.buttons,
        axes: r.axes,
        mode: r.mode,
        grip: r.gripPose > 0,
        ray: r.rayPose > 0,
        frames: Math.min(100000, r.frames),
      })),
  };
}

// can this runtime draw compositor quad layers (sharper text later)? Feature detection only, nothing is created.
export function layersInfo(xrSession, g = globalThis) {
  const B = g && g.XRWebGLBinding;
  const feats =
    xrSession && xrSession.enabledFeatures ? Array.from(xrSession.enabledFeatures).map(String) : [];
  return {
    binding: typeof B === 'function',
    create_quad: !!(B && B.prototype && typeof B.prototype.createQuadLayer === 'function'),
    quad_layer: typeof (g && g.XRQuadLayer) === 'function',
    feature: feats.includes('layers'),
    render_layers: !!(
      xrSession &&
      xrSession.renderState &&
      Array.isArray(xrSession.renderState.layers)
    ),
  };
}
