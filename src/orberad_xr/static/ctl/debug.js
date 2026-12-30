import { cluesDirty, savePhysMap } from './buttons.js';
import { toast } from './chats.js';
import { movesetsView, recRedraw, shotRedraw, shotsView } from './record.js';
import { sessionSources } from './sources.js';
import { dist3, forwardDir, noneHit } from './start.js';
import { localHead, redraw } from './view.js';
import { createTools } from '../debug/tools.js';
import { ACTIONS } from '../input/buttons.js';
import { physMap } from '../input/logical.js';
import { bound } from '../kernel/bound.js';
import { describeAll } from '../kernel/diag.js';
import { DEBUG_KIND, createDebug } from '../menu/debug.js';
import { createTuning } from '../menu/tuning.js';
import { apply, valueOf } from '../tuning/tune.js';
import * as xrtext from '../ui/text.js';
import * as theme from '../ui/theme.js';

export const offHook = (ctl) => ({
  ready: false,
  mode: ctl.mode,
  ro: false,
  model: () => ({ groups: [], agents: [] }),
  ev() {},
  hitAt: () => noneHit(),
  screenOf: () => ({ x: 0, y: 0 }),
  panels: () => [],
  press() {},
  voiceText() {},
  layout: () => null,
  pending: () => 0,
  stats: () => ({}),
  toasts: () => [],
  toastLog: () => [],
});

export const exitOff = (ctl) => {
  try {
    const msg = typeof document !== 'undefined' && document.getElementById('xr-msg');
    if (msg) msg.textContent = 'Headset mode is off';
  } catch {
    /* no DOM */
  }
  try {
    if (typeof document !== 'undefined') {
      document.body.classList.remove('xr-preview');
      const cv = document.getElementById('xr-canvas');
      if (cv) cv.hidden = true;
    }
  } catch {
    /* no DOM */
  }
  try {
    if (ctl.scene && typeof ctl.scene.dispose === 'function') ctl.scene.dispose();
  } catch {
    /* already gone */
  }
};

const _now = (ctl) => Date.now();

export const lsTune = (ctl) => {
  try {
    return JSON.parse(localStorage.getItem(ctl.TUNE_LS) || '{}') || {};
  } catch {
    return {};
  }
};

export const keepTune = (ctl, v) => {
  try {
    localStorage.setItem(ctl.TUNE_LS, JSON.stringify(v));
  } catch {
    /* no storage */
  }
};

async function saveTuning(ctl) {
  if (ctl.ro || typeof ctl.api.xrTuning !== 'function') return;
  if (ctl.tuneSaving) {
    ctl.tuneAgain = true;
    return;
  }
  ctl.tuneSaving = true;
  try {
    for (let i = 0; i < 2; i++) {
      try {
        const r = await ctl.api.xrTuning(ctl.tuning.rev, ctl.tuning.values);
        if (r && Number.isFinite(Number(r.rev))) ctl.tuning.rev = Number(r.rev);
        break;
      } catch (err) {
        // another tab of this device saved first: ours is what the owner just set, so it is written over that one
        if (err && err.status === 409 && err.data && err.data.tuning) {
          ctl.tuning.rev = Number(err.data.tuning.rev) || 0;
          continue;
        }
        ctl.dlog.add('error', 'tuning save: ' + ((err && err.message) || err));
        break;
      }
    }
  } finally {
    ctl.tuneSaving = false;
    if (ctl.tuneAgain) {
      ctl.tuneAgain = false;
      saveTuning(ctl);
    }
  }
}

export function setTuning(ctl, values, key) {
  ctl.tuning.values = apply(values);
  keepTune(ctl, ctl.tuning.values);
  ctl.dlog.add(
    'tuning',
    key
      ? key +
          ' = ' +
          valueOf(ctl.tuning.values, key) +
          (key in ctl.tuning.values ? '' : ' (default)')
      : 'all defaults',
  );
  if (key == null || String(key).startsWith('raster.')) {
    for (const c of ctl.openChats.values()) if (!c.closed) c.draw();
    if (ctl.menu) ctl.menu.draw();
  }
  if (key === 'raster.fbScale')
    ctl.dlog.add('tuning', 'the render scale applies at the next session start');
  clearTimeout(ctl.tuneTimer);
  ctl.tuneTimer = setTimeout(() => {
    saveTuning(ctl);
  }, 600);
}

export function openTuning(ctl) {
  showDebugTab(ctl, 'tuning');
}

function tuningView(ctl, host) {
  return createTuning(ctl.ctx, {
    host,
    values: ctl.tuning.values,
    onChange: (v, key) => setTuning(ctl, v, key),
    // Copy settings: the JSON goes into the debug log (in pieces the probe keeps whole), to be pasted back as defaults
    onCopy: (text) => {
      const n = Math.ceil(text.length / 130) || 1;
      for (let i = 0; i < n; i++)
        ctl.dlog.add(
          'tuning',
          'copy ' + (i + 1) + '/' + n + ' ' + text.slice(i * 130, (i + 1) * 130),
        );
    },
  });
}

export function debugView(ctl, name, host) {
  if (name === 'tuning') {
    ctl.tuningPanel = tuningView(ctl, host);
    return ctl.tuningPanel;
  }
  if (name === 'sets') {
    ctl.movesetsPanel = movesetsView(ctl, host);
    return ctl.movesetsPanel;
  }
  if (name === 'shots') {
    ctl.shotsPanel = shotsView(ctl, host);
    return ctl.shotsPanel;
  }
  if (name === 'tools') {
    ctl.toolsPanel = createTools(ctl.ctx, host);
    return ctl.toolsPanel;
  }
  return null;
}

// an in-session probe of another plugin (xr.probes, where 'session'): the page runs it, the Tools page shows its summary
export async function runProbeNow(ctl, id, value) {
  if (typeof ctl.runProbeFn !== 'function') return 'not available on this page';
  let out = '';
  try {
    out = await ctl.runProbeFn(id, value);
  } catch (err) {
    out = String((err && err.message) || err || 'error');
  }
  const txt = String(out == null ? '' : out);
  ctl.dlog.add('probe', id + ': ' + txt.slice(0, 240));
  return txt;
}

export async function sendReport(ctl) {
  if (ctl.reportSt.busy) {
    toast(ctl, 'Sending the report…');
    return;
  }
  if (typeof ctl.reportFn !== 'function') {
    ctl.reportSt.ok = false;
    ctl.reportSt.text = 'not available on this page';
    toast(ctl, 'Report failed: not available on this page');
    recRedraw(ctl);
    return;
  }
  const nSets = ctl.recStore.sets.filter((m) => m.attach && !m.sent).length,
    nShots = ctl.shotStore.sets.filter((m) => m.attach && !m.sent).length;
  ctl.reportSt.busy = true;
  ctl.dlog.add(
    'report',
    'sending from the headset (' + nSets + ' movesets, ' + nShots + ' shots attached)',
  );
  shotRedraw(ctl);
  try {
    const r = await ctl.reportFn();
    const sent = r && Array.isArray(r.shots) ? r.shots.length : 0;
    ctl.reportSt.ok = true;
    ctl.reportSt.text =
      nSets +
      ' moveset' +
      (nSets === 1 ? '' : 's') +
      ', ' +
      sent +
      ' shot' +
      (sent === 1 ? '' : 's');
    ctl.dlog.add('report', 'sent: ' + ctl.reportSt.text);
    toast(ctl, 'Report sent');
  } catch (err) {
    ctl.reportSt.ok = false;
    ctl.reportSt.text = String((err && err.message) || err || 'error').slice(0, 80);
    ctl.dlog.add('error', 'report: ' + ctl.reportSt.text);
    toast(ctl, 'Report failed: ' + ctl.reportSt.text);
  } finally {
    ctl.reportSt.busy = false;
    ctl.reportSt.at = Date.now();
    shotRedraw(ctl);
  }
}

export function saveBtnMap(ctl) {
  if (!ctl.prefs || typeof ctl.prefs.set !== 'function') return;
  try {
    ctl.prefs.set({ btnMap: ctl.btns.learned(), btnPhys: ctl.taught });
  } catch {
    /* no storage */
  }
}

export function redrawTools(ctl) {
  try {
    if (ctl.debugPanel && !ctl.debugPanel.closed && ctl.debugPanel.tab === 'tools')
      ctl.debugPanel.draw();
  } catch {
    /* gone */
  }
}

export function learnBtn(ctl, action) {
  const next = action == null ? null : ctl.btnArmed === action ? null : action;
  if (next && !ACTIONS.includes(next)) return;
  ctl.btns.learn(next);
  ctl.btnArmed = next;
  if (next) ctl.btnNote = 'Press a button…';
  redrawTools(ctl);
}

export function resetBtn(ctl) {
  ctl.btns.reset();
  ctl.btnArmed = null;
  ctl.btnNote = 'Buttons reset';
  ctl.taught = {};
  ctl.phys = physMap(ctl.taught);
  ctl.teach = null;
  savePhysMap(ctl, true);
  ctl.dlog.add('buttons', 'learned button bindings reset');
  cluesDirty(ctl);
  redrawTools(ctl);
}

export function findLearned(ctl, before, after, act) {
  for (const hand of ['left', 'right']) {
    const a = after && after[hand] && Array.isArray(after[hand][act]) ? after[hand][act] : [];
    const b = before && before[hand] && Array.isArray(before[hand][act]) ? before[hand][act] : [];
    const key = (s) => (s && s.b != null ? 'b:' + s.b : 'd:' + (s && s.dpad));
    const old = new Set(b.map(key));
    const src = a.find((s) => !old.has(key(s))) || a[0];
    if (src && !b.some((s) => key(s) === key(src))) return { hand, src };
  }
  for (const hand of ['left', 'right']) {
    const a = after && after[hand] && Array.isArray(after[hand][act]) ? after[hand][act] : [];
    if (a.length) {
      const b = before && before[hand] && Array.isArray(before[hand][act]) ? before[hand][act] : [];
      if (a.length > b.length || JSON.stringify(a) !== JSON.stringify(b))
        return { hand, src: a[0] };
    }
  }
  return null;
}

// ---- model hit helpers and input ---------------------------------------------------------------------------
export function modelPosFor(ctl, kind, id) {
  if (!ctl.model) return [0, 1.6, -1];
  if (kind === 'agent') {
    const a = ctl.model.agents.find((x) => x.id === id);
    if (a) return a.pos;
  }
  if (kind === 'group') {
    const g = ctl.model.groups.find((x) => x.id === id);
    if (g) return g.place.pos;
  }
  if (kind === 'project') {
    const p = ctl.model.projects.find((x) => x.id === id);
    if (p) return p.pos;
  }
  return [0, 1.6, -1];
}

export function hitAt(ctl, kind, id) {
  if (!ctl.model || typeof ctl.model !== 'object' || !Array.isArray(ctl.model.agents)) redraw(ctl);
  const lh = localHead(ctl);
  let point = null;
  if (kind === 'agent') point = modelPosFor(ctl, 'agent', id);
  else if (kind === 'group') point = modelPosFor(ctl, 'group', id);
  else if (kind === 'project') point = modelPosFor(ctl, 'project', id);
  else if (kind === 'button') {
    const s = String(id);
    const i = s.lastIndexOf(':');
    const panelId = i >= 0 ? s.slice(0, i) : s;
    const button = i >= 0 ? s.slice(i + 1) : '';
    let p = [0, 1.6, -1];
    const panelPlaceOf = (obj) =>
      (obj && obj.place && Array.isArray(obj.place.pos) ? obj.place.pos : null) ||
      (obj && obj.chat && obj.chat.place && Array.isArray(obj.chat.place.pos)
        ? obj.chat.place.pos
        : null);
    const chat = ctl.openChats.get(panelId);
    if (chat) p = chat.place.pos;
    else {
      const ex = ctl.extraPanels.get(panelId);
      const ep = ex && ex.obj ? panelPlaceOf(ex.obj) : null;
      if (ep) p = ep;
    }
    return {
      kind: 'button',
      id: s,
      panel: panelId,
      button,
      agent: chat ? chat.ref : null,
      point: p.slice(),
      dist: dist3(lh.pos, p),
    };
  } else if (kind === 'panel') {
    let p = [0, 1.6, -1];
    const chat = ctl.openChats.get(id);
    if (chat) p = chat.place.pos;
    else {
      const ex = ctl.extraPanels.get(id);
      if (ex && ex.obj && ex.obj.place && ex.obj.place.pos) p = ex.obj.place.pos;
    }
    return { kind: 'panel', id, point: p.slice(), dist: dist3(lh.pos, p) };
  } else return noneHit();
  return {
    kind,
    id,
    point: Array.isArray(point) ? point.slice() : [0, 1.6, -1],
    dist: dist3(lh.pos, point),
  };
}

export function rayForHook(ctl, hand, hit, st) {
  const lh = localHead(ctl);
  if (hit && Array.isArray(hit.point)) {
    const dx = hit.point[0] - lh.pos[0],
      dy = hit.point[1] - lh.pos[1],
      dz = hit.point[2] - lh.pos[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const dir = [dx / len, dy / len, dz / len];
    const d = st && st.drag && st.drag[hand];
    if (d && Number.isFinite(d.dist)) {
      return {
        origin: [
          hit.point[0] - dir[0] * d.dist,
          hit.point[1] - dir[1] * d.dist,
          hit.point[2] - dir[2] * d.dist,
        ],
        dir,
      };
    }
    return { origin: lh.pos.slice(), dir };
  }
  return { origin: lh.pos.slice(), dir: forwardDir(lh.yaw) };
}

// the menu's Debug button is the one Debug switch: it opens the debug log and shows every debug-only control; turning it
// off closes the log, Tuning, the movesets and the screenshots. The switch is kept per device (xr-prefs.debugUi).
export function closeDebugPanels(ctl) {
  if (ctl.debugPanel && !ctl.debugPanel.closed) {
    try {
      ctl.debugPanel.close();
    } catch {
      /* gone */
    }
  }
  ctl.debugPanel = null;
  ctl.tuningPanel = null;
  ctl.movesetsPanel = null;
  ctl.shotsPanel = null;
  ctl.toolsPanel = null;
}

function openDebugPanel(ctl, tab = 'log') {
  ctl.debugPanel = createDebug(ctl.ctx, ctl.dlog, {
    summary: () => (ctl.inputNotice ? 'no input' : ctl.xrControllers.length + ' slots'),
    info: bound(ctl, debugInfo),
    tab,
  });
  theme.debugUi.set(true);
}

export function toggleDebug(ctl) {
  if (ctl.debugPanel && !ctl.debugPanel.closed) {
    closeDebugPanels(ctl);
    theme.debugUi.set(false);
  } else openDebugPanel(ctl, 'log');
  if (ctl.menu) ctl.menu.draw();
}

// Tuning / Sets / Shots / Log are tabs of the ONE Debug panel: a closed panel opens on that tab, an open one swaps its page in place
export function showDebugTab(ctl, name) {
  if (ctl.debugPanel && !ctl.debugPanel.closed) ctl.debugPanel.show(name);
  else {
    openDebugPanel(ctl, name);
    if (ctl.menu) ctl.menu.draw();
  }
}

export function bare10(ctl) {
  if (typeof ctl.scene.setBare !== 'function') {
    toast(ctl, 'Bare scene is not available in this build');
    return;
  }
  if (ctl.bareTimer) {
    clearTimeout(ctl.bareTimer);
    ctl.bareTimer = null;
    ctl.scene.setBare(false);
    ctl.dlog.add('perf', 'bare scene: off');
    return;
  }
  ctl.scene.setBare(true);
  ctl.dlog.add('perf', 'bare scene: on for 10 s');
  ctl.bareTimer = setTimeout(() => {
    ctl.bareTimer = null;
    try {
      ctl.scene.setBare(false);
    } catch {
      /* gone */
    }
    ctl.dlog.add('perf', 'bare scene: off');
  }, 10000);
}

export function debugInfo(ctl) {
  let stats = {};
  try {
    stats = typeof ctl.scene.stats === 'function' ? ctl.scene.stats() : {};
  } catch {
    /* none */
  }
  const live =
    typeof ctl.inputsLive === 'function' ? ctl.inputsLive() : describeAll(sessionSources(ctl));
  const inputs = (live || []).map((d, i) => {
    const c = ctl.xrControllers.find((x) => x.hand === d.handedness) || ctl.xrControllers[i] || {};
    return { ...d, pressed: c.pressedLast || [] };
  });
  return {
    build: ctl.build,
    mode: ctl.mode,
    lite: typeof ctl.scene.isLite === 'function' ? ctl.scene.isLite() : false,
    reduced: ctl.reduced,
    stats,
    inputs,
    fleet: typeof ctl.scene.fleetInfo === 'function' ? ctl.scene.fleetInfo() : null,
    panels: typeof ctl.scene.panelStats === 'function' ? ctl.scene.panelStats() : [],
  };
}

export function exitNow(ctl, why) {
  ctl.dlog.add('session', 'exit pressed (' + why + ')');
  if (typeof ctl.onExit === 'function') ctl.onExit();
}

export function setReduced(ctl, v) {
  ctl.reduced = !!v;
  try {
    if (ctl.prefs && typeof ctl.prefs.set === 'function')
      ctl.prefs.set({ reducedMotion: ctl.reduced });
  } catch {
    /* no storage */
  }
  try {
    if (typeof ctl.scene.setReducedMotion === 'function') ctl.scene.setReducedMotion(ctl.reduced);
  } catch {
    /* ignore */
  }
  try {
    if (ctl.scene.bodies) ctl.scene.bodies.setReduced(ctl.reduced);
  } catch {
    /* ignore */
  }
  ctl.dlog.add('view', 'reduced motion ' + (ctl.reduced ? 'on' : 'off'));
  if (ctl.menu) ctl.menu.draw();
}

export function panelsHook(ctl) {
  const out = [];
  for (const chat of ctl.openChats.values()) {
    if (chat.closed) continue;
    const pv = xrtext.promptView(chat.card, chat.brief);
    out.push({
      id: chat.id,
      kind: 'chat',
      agent: chat.ref,
      draft: chat.draft,
      rows: chat.rows || 0,
      prompt: pv.kind || null,
      confirmEnabled: false,
      pos: chat.place && chat.place.pos ? chat.place.pos.slice() : null,
      width: chat.width,
      rot: chat.panel && chat.panel.mesh ? chat.panel.mesh.quaternion.toArray() : null,
      meshPos: chat.panel && chat.panel.mesh ? chat.panel.mesh.position.toArray() : null,
      px: chat.panel ? chat.panel.px : null,
    });
  }
  for (const [id, ex] of ctl.extraPanels) {
    if (!ex || !ex.obj) continue;
    if (ex.kind === 'confirm') {
      const c = ex.obj;
      out.push({
        id,
        kind: 'confirm',
        agent: c.chat ? c.chat.ref : null,
        draft: c.text || '',
        rows: Array.isArray(c.rows) ? c.rows.length : 0,
        prompt: 'permission',
        confirmEnabled: !!(c.shownAt != null && Date.now() - c.shownAt >= 600),
      });
    } else if (ex.kind === 'newgroup') {
      const g = ex.obj;
      out.push({
        id,
        kind: 'newgroup',
        agent: null,
        draft: g.name || '',
        rows: 0,
        prompt: null,
        confirmEnabled: false,
      });
    } else if (
      ex.kind === 'menu' ||
      ex.kind === 'debug' ||
      ex.kind === 'exit' ||
      ex.kind === 'movesets' ||
      ex.kind === 'shots'
    ) {
      const pl = ex.obj.place && Array.isArray(ex.obj.place.pos) ? ex.obj.place.pos.slice() : null;
      // the Debug panel reports the kind of the page it shows (debug | tuning | movesets | shots) and its tab
      const kind = ex.kind === 'debug' && ex.obj.tab ? DEBUG_KIND[ex.obj.tab] || 'debug' : ex.kind;
      out.push({
        id,
        kind,
        agent: null,
        draft: '',
        rows: 0,
        prompt: null,
        confirmEnabled: false,
        hidden: !!ex.obj.hidden,
        pos: pl,
        ...(ex.kind === 'debug' ? { tab: ex.obj.tab || 'log' } : {}),
      });
    }
  }
  return out;
}
