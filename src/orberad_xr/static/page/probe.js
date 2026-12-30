import { chooseMode } from '../fleet/model.js';
import * as pads from '../input/pads.js';
import * as xrrec from '../input/rec.js';
import { cleanLog, noteFor } from '../kernel/diag.js';
import { items as pointItems } from '../kernel/points.js';
import { BUILD, S, clear, setMsg, xrlogicRasterLite, yn } from './boot.js';
import { enter } from './hello.js';
import * as shot from '../scene/shot.js';

export async function probeCaps(nav = navigator) {
  const xr = !!(nav && 'xr' in nav && nav.xr);
  let vr = false,
    ar = false;
  if (xr && typeof nav.xr.isSessionSupported === 'function') {
    try {
      vr = !!(await nav.xr.isSessionSupported('immersive-vr'));
    } catch {
      vr = false;
    }
    try {
      ar = !!(await nav.xr.isSessionSupported('immersive-ar'));
    } catch {
      ar = false;
    }
  }
  let webgl2 = false;
  if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      webgl2 = !!gl;
      if (gl && gl.getExtension) {
        const ext = gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
      }
    } catch {
      webgl2 = false;
    }
  }
  let mic = 'unsupported';
  try {
    if (nav && nav.permissions && nav.permissions.query) {
      const st = await nav.permissions.query({ name: 'microphone' });
      if (st && (st.state === 'granted' || st.state === 'denied' || st.state === 'prompt'))
        mic = st.state;
    }
  } catch {
    mic = 'unsupported';
  }
  return { xr, vr, ar, webgl2, mic };
}

function row(table, testid, label, value) {
  const tr = document.createElement('tr');
  tr.setAttribute('data-testid', testid);
  const th = document.createElement('th');
  th.textContent = label;
  const td = document.createElement('td');
  td.textContent = String(value);
  tr.append(th, td);
  table.append(tr);
}

export function renderProbe(table, caps, session, extra) {
  if (!table) return;
  clear(table);
  const s = session || {};
  row(table, 'xr-row-xr', 'navigator.xr', yn(caps && caps.xr));
  row(table, 'xr-row-ar', 'immersive-ar', yn(caps && caps.ar));
  row(table, 'xr-row-vr', 'immersive-vr', yn(caps && caps.vr));
  row(table, 'xr-row-webgl2', 'WebGL2', yn(caps && caps.webgl2));
  row(table, 'xr-row-mic', 'Microphone', (caps && caps.mic) || 'unsupported');
  const voiceOn = !!(s.voice && (s.voice === true || s.voice.on === true));
  row(table, 'xr-row-voice', 'Voice', yn(voiceOn));
  const ro = !!(s.read_only || (s.xr && s.xr.ro) || s.role === 'viewer');
  row(table, 'xr-row-ro', 'Read-only', yn(ro));
  if (Array.isArray(s.failed) && s.failed.length)
    row(table, 'xr-row-plugins', 'Plugins that failed', s.failed.join(', '));
  if (extra && typeof extra === 'object') {
    if ('blend' in extra)
      row(table, 'xr-row-blend', 'Environment blend', extra.blend == null ? '—' : extra.blend);
    if (extra.features && extra.features.length)
      row(table, 'xr-row-features', 'Granted features', extra.features.join(', '));
    if (extra.inputs)
      row(
        table,
        'xr-row-inputs',
        'Inputs',
        extra.inputs
          .map((i) => (i.profiles || []).join('/') + ` (${i.buttons}b ${i.axes}a)`)
          .join('; ') || '—',
      );
    if (extra.fps != null) row(table, 'xr-row-fps', 'FPS', extra.fps);
    if (extra.frame_ms_p95 != null) row(table, 'xr-row-p95', 'P95 frame ms', extra.frame_ms_p95);
  }
}

export async function primeMic() {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'denied';
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const t of stream.getTracks()) t.stop();
    if (S.caps) S.caps.mic = 'granted';
    return 'granted';
  } catch {
    if (S.caps) S.caps.mic = 'denied';
    return 'denied';
  }
}

// The page may use the microphone only when a bundle of a plugin asks for it (core's Permissions-Policy); without one
// getUserMedia always fails, so there is no button for it. A browser that cannot tell shows the button.
export function micAllowed(doc = document) {
  const policy = doc.featurePolicy;
  return (
    !policy || typeof policy.allowsFeature !== 'function' || policy.allowsFeature('microphone')
  );
}

// What the session was, captured while it ran (the input list is already empty when the session ends).
export function collectExtra() {
  const ss = S.sess || {};
  const out = {
    mode: S.hello ? 'hello' : S.mode,
    blend: ss.blend != null ? ss.blend : (S.lastExtra && S.lastExtra.blend) || null,
  };
  out.spaces = ss.spaces;
  out.features = ss.features;
  if (ss.layers) out.layers = ss.layers;
  if (ss.fb) out.fb = ss.fb;
  if (ss.floor) out.floor = ss.floor;
  // session / page visibility, tracking, resets and bounds (the walk out of the play space)
  if (S.vis) {
    try {
      out.vis = S.vis.line().slice(0, 400);
    } catch {
      /* none */
    }
  } else if (ss.vis) out.vis = ss.vis;
  out.inputs = (ss.peak && ss.peak.length ? ss.peak : (S.xrInfo && S.xrInfo.inputs) || []).slice(
    0,
    4,
  );
  // the hand binder's last line (slot, handedness, profiles, spaces, hand, reason, flick buffer)
  if (S.ctl && typeof S.ctl.bindLine === 'function') {
    try {
      const b = S.ctl.bindLine();
      if (b) out.bind = String(b).slice(0, 600);
    } catch {
      /* none */
    }
  }
  // the last grab jitter line and the last room tip line
  if (S.ctl && typeof S.ctl.grabLine === 'function') {
    try {
      const g = S.ctl.grabLine();
      if (g) out.grab = String(g).slice(0, 600);
    } catch {
      /* none */
    }
  }
  if (S.ctl && typeof S.ctl.tipLine === 'function') {
    try {
      const t = S.ctl.tipLine();
      if (t) out.tip = String(t).slice(0, 300);
    } catch {
      /* none */
    }
  }
  // the per-hand button edges, the haptic methods line and the room alignment log
  if (S.ctl && typeof S.ctl.buttonsLine === 'function') {
    try {
      const b = S.ctl.buttonsLine();
      if (b) out.buttons = String(b).slice(0, 600);
    } catch {
      /* none */
    }
  }
  // the Capture buttons (log only) lines of this session (raw index, hand, name guess, down / up ms)
  if (S.ctl && typeof S.ctl.captureLine === 'function') {
    try {
      const c = S.ctl.captureLine();
      if (c) out.capture = String(c).slice(0, 2000);
    } catch {
      /* none */
    }
  }
  if (S.ctl && typeof S.ctl.hapticLine === 'function') {
    try {
      const h = S.ctl.hapticLine();
      if (h) out.haptic = String(h).slice(0, 600);
    } catch {
      /* none */
    }
  }
  if (S.ctl && S.ctl.rooms && typeof S.ctl.rooms.alignLine === 'function') {
    try {
      const a = S.ctl.rooms.alignLine();
      if (a) out.align = (Array.isArray(a) ? a.join(' | ') : String(a)).slice(0, 600);
    } catch {
      /* none */
    }
  }
  if (S.ctl && S.ctl.rooms && typeof S.ctl.rooms.probeRooms === 'function') {
    try {
      const rb = S.ctl.rooms.probeRooms();
      if (rb) out.rooms = rb;
    } catch {
      /* no probe block */
    }
  }
  if (S.scene) {
    try {
      const st = S.scene.stats();
      if (st.fpsAvg > 0) out.fps = st.fpsAvg;
      if (st.p95ms > 0) out.frame_ms_p95 = st.p95ms;
      if (st.perf) out.perf = { ...st.perf, lite: xrlogicRasterLite() ? 1 : 0 };
    } catch {
      /* no stats */
    }
  } else if (ss.fps) {
    out.fps = ss.fps;
    out.frame_ms_p95 = ss.p95;
  }
  return out;
}

function noteNow() {
  const ss = S.sess || {};
  return noteFor({
    mode: S.mode,
    ms: ss.ms != null ? ss.ms : S.startedAt ? Date.now() - S.startedAt : 0,
    endedBy: S.endedBy || (S.xrSession ? 'running' : '?'),
    inputs: ss.peak || [],
    errors: S.errors,
    lastErr: S.lastErr,
    build: BUILD,
  });
}

export async function report(extra = {}) {
  // an in-session report collects the live extra fresh (tip / grab / buttons / haptic / align / inputs);
  // S.lastExtra is only filled when a session ends, so using it here kept stale values or missed the new ones.
  const base = S.xrSession || S.ctl ? collectExtra() : S.lastExtra || {};
  const reportObj = {
    ...(S.caps || {}),
    ...base,
    ...(extra || {}),
    ua: (typeof navigator !== 'undefined' && navigator.userAgent) || '',
  };
  // the answers of other plugins' probes (xr.probes) ride the report under their ids
  for (const [id, v] of Object.entries(S.probes)) if (v != null) reportObj[id] = v;
  // the gamepads the browser lists (fresh when a session or the 2D page is open, else the session start's)
  try {
    const live = pads.live(S.xrSession && S.xrSession.inputSources);
    if (live.pads.length || (S.xrSession && S.xrSession.inputSources) || !S.pads) {
      S.pads = pads.snapshot({ ...live, when: S.xrSession ? 'session' : '2d' });
    }
    if (!S.xrSession) S.log.add('gamepads', pads.text(S.pads));
    reportObj.gamepads = S.pads;
  } catch {
    /* no gamepad API */
  }
  reportObj.note = noteNow(); // the server keeps 200 chars of `note` (with the build id) and 60 lines of `log`
  // the flick decisions and the log tags the probes of other plugins name (xr.probes `keepLog`) outlive the other lines
  const keepRe = new RegExp(
    '\\b(?:' +
      [
        'flick',
        ...pointItems('xr.probes').flatMap((p) => (Array.isArray(p.keepLog) ? p.keepLog : [])),
      ]
        .filter((w) => /^[a-z][a-z0-9-]{0,23}$/.test(w))
        .join('|') +
      ')\\b',
  );
  const all = S.log.tail(400),
    flicks = all.filter((l) => keepRe.test(l)).slice(-24),
    keep = new Set(flicks);
  const rest = all.filter((l) => !keep.has(l)).slice(-(60 - flicks.length)),
    restSet = new Set(rest);
  reportObj.log = cleanLog(all.filter((l) => keep.has(l) || restSet.has(l)).slice(-60));
  if (S.scene) {
    try {
      const st = S.scene.stats();
      if (st.fpsAvg > 0) reportObj.fps = st.fpsAvg;
      if (st.p95ms > 0) reportObj.frame_ms_p95 = st.p95ms;
    } catch {
      /* ignore */
    }
  }
  // the attached, unsent movesets go with the report (their own size caps server side); marked sent once it is accepted
  const rp = xrrec.payload(xrrec.session);
  if (rp.sets.length) reportObj.movesets = rp.sets;
  const r = await fetch('/api/x/xr/probe', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'x-orberad-csrf': S.csrf || '' },
    body: JSON.stringify({ report: reportObj }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'HTTP ' + r.status);
  xrrec.markSent(xrrec.session, rp.ids);
  // the attached, unsent screenshots, one request each (a picture is too big for the report's 256 KB body); a failure
  // leaves the shot unsent for the next report and never fails this one
  const shots = [];
  for (const sh of shot.pending(shot.session)) {
    try {
      const rs = await fetch('/api/x/xr/shot', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-orberad-csrf': S.csrf || '' },
        body: JSON.stringify(sh.body),
      });
      if (rs.ok) {
        shot.markSent(shot.session, sh.id);
        shots.push(sh.id);
      }
    } catch {
      /* offline: the next report */
    }
  }
  if (shots.length) data.shots = shots;
  return data;
}

export async function apiGet(path) {
  const r = await fetch(path, { credentials: 'same-origin' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || 'HTTP ' + r.status);
    e.status = r.status;
    throw e;
  }
  return data;
}

export async function apiPost(path, body) {
  const r = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'x-orberad-csrf': S.csrf || '' },
    body: JSON.stringify(body || {}),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || 'HTTP ' + r.status);
    e.status = r.status;
    e.data = data;
    throw e;
  }
  return data;
}

export function mkBtn(testid, label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('data-testid', testid);
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

// One probe of another plugin (xr.probes): runs it with what it may need, keeps its result for the next report, returns its summary.
export async function runProbe(item, { gl = null, choice } = {}) {
  const md = (typeof navigator !== 'undefined' && navigator.mediaDevices) || null;
  const ch = choice !== undefined ? choice : S.probeChoice[item.id];
  const out = await item.run({
    fetch: (...a) => fetch(...a),
    mediaDevices: md,
    gl,
    xrSession: S.xrSession,
    session: S.session,
    choice: ch,
  });
  const res = out && typeof out === 'object' ? out : {};
  S.probes[item.id] = res.result === undefined ? null : res.result;
  return typeof res.summary === 'string' ? res.summary : '';
}

export const probeItems = (where) => {
  let list = [];
  try {
    list = pointItems('xr.probes');
  } catch {
    list = [];
  }
  return list.filter(
    (it) =>
      it &&
      typeof it.run === 'function' &&
      (it.where || 'page') !== (where === 'page' ? 'session' : 'page') &&
      (typeof it.when !== 'function' || safeWhen(it)),
  );
};

function safeWhen(it) {
  try {
    return !!it.when(S.session);
  } catch {
    return false;
  }
}

export function renderButtons(caps, hello) {
  const box = document.getElementById('xr-buttons');
  if (!box) return;
  clear(box);
  chooseMode(caps, { hello, preview: false });
  const noXr =
    'This browser offers no WebXR session (on the headset use Chromium 157 or newer: + menu > Install Chromium)';
  if (!caps.xr) setMsg(noXr);
  else if (!caps.webgl2) setMsg('WebGL2 unavailable');
  const arReason = !caps.xr
    ? 'WebXR unavailable'
    : !caps.webgl2
      ? 'WebGL2 unavailable'
      : !caps.ar
        ? 'immersive-ar is not supported in this browser'
        : '';
  const vrReason = !caps.xr
    ? 'WebXR unavailable'
    : !caps.webgl2
      ? 'WebGL2 unavailable'
      : !caps.vr
        ? 'immersive-vr is not supported in this browser'
        : '';
  const pvReason = !caps.webgl2 ? 'WebGL2 unavailable' : '';
  const wrapped = (fn) => async () => {
    try {
      await fn();
    } catch (e) {
      setMsg(e && e.message ? e.message : 'Failed');
    }
  };
  const ar = mkBtn(
    'xr-enter-ar',
    'Enter AR',
    wrapped(() => enter('ar', { hello })),
  );
  ar.disabled = !!arReason;
  if (arReason) ar.title = arReason;
  const vr = mkBtn(
    'xr-enter-vr',
    'Enter VR',
    wrapped(() => enter('vr', { hello })),
  );
  vr.disabled = !!vrReason;
  if (vrReason) vr.title = vrReason;
  const pv = mkBtn(
    'xr-preview',
    'Desktop preview',
    wrapped(() => enter('preview', { hello })),
  );
  pv.disabled = !!pvReason;
  if (pvReason) pv.title = pvReason;
  const mic = mkBtn(
    'xr-mic',
    'Enable microphone',
    wrapped(async () => {
      const state = await primeMic();
      if (S.table && S.caps && S.session)
        renderProbe(S.table, S.caps, S.session, S.lastExtra.mode ? S.lastExtra : undefined);
      setMsg('Microphone: ' + state);
    }),
  );
  const rep = mkBtn(
    'xr-report',
    'Send report',
    wrapped(async () => {
      await report({});
      setMsg('Report sent');
    }),
  );
  const back = document.createElement('a');
  back.href = '/';
  back.textContent = 'Back to orberad';
  const btns = [ar, vr, pv, ...(micAllowed() ? [mic] : [])];
  // the probes of other plugins: a button each, and a choice before it when the probe asks one
  for (const it of probeItems('page')) {
    if (it.choice && Array.isArray(it.choice.options)) {
      const lab = document.createElement('label');
      lab.textContent = (it.choice.label || '') + ' ';
      const sel = document.createElement('select');
      sel.setAttribute('data-testid', 'xr-probe-' + it.id + '-choice');
      for (const [v, t] of it.choice.options) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = t;
        sel.append(o);
      }
      sel.value = S.probeChoice[it.id] != null ? S.probeChoice[it.id] : it.choice.default || '';
      S.probeChoice[it.id] = sel.value;
      sel.addEventListener('change', () => {
        S.probeChoice[it.id] = sel.value;
      });
      lab.append(sel);
      btns.push(lab);
    }
    btns.push(
      mkBtn(
        'xr-probe-' + it.id,
        it.label,
        wrapped(async () => {
          const text = await runProbe(it);
          setMsg(it.label + ': ' + text);
        }),
      ),
    );
  }
  const ro = !!(S.session && S.session.xr && S.session.xr.ro);
  box.append(...btns, ...(ro ? [] : [rep]), back);
}
