import { drawToasts, toast } from './chats.js';
import { panelObjOf } from './panelgrab.js';
import { sizeKindOf } from './size.js';
import * as panelsize from '../ui/panelsize.js';
import * as xrzoom from '../ui/zoom.js';

export const zoomOf = (ctl, id) => ctl.panelZ.get(id) || 1;

const zoomDrawn = (ctl, id) => (ctl.zApplied.has(id) ? ctl.zApplied.get(id) : zoomOf(ctl, id));

const zoomPreviewOn = (ctl) => {
  try {
    return !!(xrzoom.ZOOMC && xrzoom.ZOOMC.preview);
  } catch {
    return false;
  }
};

const zoomCommitMs = (ctl) => {
  try {
    const v = Number(xrzoom.ZOOMC && xrzoom.ZOOMC.commitMs);
    return Number.isFinite(v) && v > 0 ? v : 250;
  } catch {
    return 250;
  }
};

function zoomCost(ctl, id) {
  const po = panelObjOf(ctl, id);
  try {
    const c =
      po && po.panel && typeof po.panel.zoomCost === 'function' ? po.panel.zoomCost() : null;
    return {
      tilePaints: Number(c && c.tilePaints) || 0,
      tileUploadPx: Number(c && c.tileUploadPx) || 0,
      reallocs: Number(c && c.reallocs) || 0,
      layoutMs: Number(c && c.layoutMs) || 0,
    };
  } catch {
    return { tilePaints: 0, tileUploadPx: 0, reallocs: 0, layoutMs: 0 };
  }
}

function startZoomGesture(ctl, id) {
  let st = ctl.zPace.get(id);
  if (!st) {
    st = { last: undefined, timer: null };
    ctl.zPace.set(id, st);
  }
  if (!st.gesture || st.gesture.done) {
    const g = {
      id,
      startAt: Date.now(),
      steps: 0,
      previews: 0,
      applies0: ctl.zStats.applies,
      cost0: zoomCost(ctl, id),
      worst: 0,
      until: Infinity,
      done: false,
      commitTimer: null,
      logTimer: null,
    };
    st.gesture = g;
    ctl.zoomWins.push(g);
  }
  return st.gesture;
}

export function commitZoomPreview(ctl, id) {
  const st = ctl.zPace.get(id);
  if (!st || !st.gesture || st.gesture.done) return false;
  const g = st.gesture;
  if (g.commitTimer) {
    clearTimeout(g.commitTimer);
    g.commitTimer = null;
  }
  g.done = true;
  const po = panelObjOf(ctl, id);
  try {
    if (po && po.panel && typeof po.panel.previewEnd === 'function') po.panel.previewEnd();
  } catch {
    /* gone */
  }
  ctl.zStats.commits++;
  zoomApply(ctl, id, true);
  g.applies = ctl.zStats.applies - g.applies0;
  g.until = Date.now() + 1000;
  const finish = () => {
    if (st.gesture === g) st.gesture = null;
    const idx = ctl.zoomWins.indexOf(g);
    if (idx >= 0) ctl.zoomWins.splice(idx, 1);
    const c1 = zoomCost(ctl, id);
    const tiles = Math.max(0, c1.tilePaints - g.cost0.tilePaints);
    const mpx = Math.max(0, c1.tileUploadPx - g.cost0.tileUploadPx) / 1e6;
    const reallocs = Math.max(0, c1.reallocs - g.cost0.reallocs);
    const layoutMs = Math.max(0, c1.layoutMs - g.cost0.layoutMs);
    const worst = Math.max(0, g.worst);
    ctl.dlog.add(
      'perf',
      'perf zoom: steps ' +
        g.steps +
        ', previews ' +
        g.previews +
        ', applies ' +
        g.applies +
        ', tiles ' +
        tiles +
        ' (' +
        Math.round(mpx * 100) / 100 +
        ' Mpx), reallocs ' +
        reallocs +
        ', layout ' +
        Math.round(layoutMs * 10) / 10 +
        ' ms, worst frame ' +
        Math.round(worst * 10) / 10 +
        ' ms',
    );
  };
  g.logTimer = setTimeout(finish, 1000);
  return true;
}

function zoomApply(ctl, id, force = false) {
  const po = panelObjOf(ctl, id);
  if (!po || !po.panel || typeof po.panel.setZoom !== 'function') return false;
  let st = ctl.zPace.get(id);
  if (!st) {
    st = { last: undefined, timer: null };
    ctl.zPace.set(id, st);
  }
  const now = Date.now();
  if (st.badAt != null && now - st.badAt < 2000) return false; // this page cannot zoom (its spec carries none): no deferred retries
  const r = xrzoom.paceStep(st, now);
  if (!force && !r.apply) {
    ctl.zStats.deferred++;
    if (!st.timer)
      st.timer = setTimeout(() => {
        st.timer = null;
        zoomApply(ctl, id, true);
      }, r.wait);
    return true;
  }
  if (st.timer) {
    clearTimeout(st.timer);
    st.timer = null;
  }
  st.last = now;
  const z = zoomOf(ctl, id);
  if (ctl.zApplied.get(id) === z && po.panel.zoom === z) return true;
  ctl.zApplied.set(id, z);
  ctl.zStats.applies++;
  const ok = po.panel.setZoom(z);
  st.badAt = ok ? null : now;
  return ok;
}

const zoomKind = (ctl, id) => sizeKindOf(ctl, id) || 'menu';

export function zoomAttach(ctl, obj, id) {
  if (
    !obj ||
    typeof obj.draw !== 'function' ||
    !obj.panel ||
    typeof obj.panel.setZoom !== 'function'
  )
    return;
  if (!obj._zoomHook) {
    const draw = obj.draw;
    obj._zoomHook = true;
    obj.draw = function (...a) {
      return xrzoom.withZoom(zoomDrawn(ctl, id), () => draw.apply(this, a));
    };
    obj.panel.zoomRedraw = () => obj.draw();
  }
  let z = 1;
  try {
    const m = ctl.prefs && ctl.prefs.get ? (ctl.prefs.get() || {}).panelZ : null;
    z = m && typeof m === 'object' ? Number(m[id]) : 1;
  } catch {
    z = 1;
  }
  if (
    Number.isFinite(z) &&
    z > 0 &&
    Math.abs(z - 1) > 1e-6 &&
    panelsize.isResizable(zoomKind(ctl, id), id)
  ) {
    z = xrzoom.clampZoom(z, zoomKind(ctl, id));
    ctl.panelZ.set(id, z);
    ctl.zApplied.set(id, z);
    obj.panel.setZoom(z, false); // the owner draws right after it registers
  }
}

export function rememberZoom(ctl, id) {
  if (!ctl.prefs || typeof ctl.prefs.set !== 'function') return;
  try {
    ctl.prefs.set({
      panelZ: xrzoom.remember(
        ctl.prefs.get ? (ctl.prefs.get() || {}).panelZ : null,
        id,
        zoomOf(ctl, id),
      ),
    });
  } catch {
    /* no storage */
  }
}

// sets the zoom of a panel and redraws it; false when the page cannot zoom (it stays as it is)
// with ZOOMC.preview and a panel that has previewZoom (chats), a stick step only re-quads the GPU preview;
// one real apply runs at the commit timer or when the two-grip hold ends. Other panels keep the paced behaviour.
export function setPanelZoom(ctl, id, z) {
  const po = panelObjOf(ctl, id);
  const kind = zoomKind(ctl, id);
  if (
    !po ||
    !po.panel ||
    typeof po.panel.setZoom !== 'function' ||
    !panelsize.isResizable(kind, id)
  )
    return false;
  const v = xrzoom.clampZoom(z, kind);
  const prev = zoomOf(ctl, id);
  const previewable = zoomPreviewOn(ctl) && typeof po.panel.previewZoom === 'function';
  const drawn = ctl.zApplied.has(id) ? ctl.zApplied.get(id) : prev;
  if (Math.abs(v - 1) < 1e-6) ctl.panelZ.delete(id);
  else ctl.panelZ.set(id, v);
  if (previewable) {
    let ok = false;
    try {
      ok = po.panel.previewZoom(drawn > 0 ? v / drawn : 1) !== false;
    } catch {
      ok = false;
    }
    if (ok) {
      ctl.zStats.previews++;
      const g = startZoomGesture(ctl, id);
      g.steps++;
      g.previews++;
      if (g.commitTimer) clearTimeout(g.commitTimer);
      g.commitTimer = setTimeout(() => {
        const st2 = ctl.zPace.get(id);
        if (st2 && st2.gesture) st2.gesture.commitTimer = null;
        commitZoomPreview(ctl, id);
      }, zoomCommitMs(ctl));
      return true;
    }
  }
  if (zoomApply(ctl, id)) return true;
  if (prev === 1) ctl.panelZ.delete(id);
  else ctl.panelZ.set(id, prev);
  ctl.zApplied.set(id, prev);
  return false;
}

export function zoomToast(ctl, z) {
  const e = {
    text: 'Zoom ' + xrzoom.percent(z),
    until: Date.now() + xrzoom.ZOOMC.shownMs,
    zoom: true,
  };
  const i = ctl.toasts.findIndex((t) => t.zoom);
  if (i >= 0) ctl.toasts[i] = e;
  else ctl.toasts.push(e);
  while (ctl.toasts.length > 3) ctl.toasts.shift();
  drawToasts(ctl);
}

// one stick event while two grips hold a panel: forward zooms in, back out; it owns the stick (no scroll, no distance / scale)
export function panelZoomStick(ctl, evt) {
  if (!ctl.panelRs || !ctl.panelRs.hands.includes(evt.hand)) return false;
  if (evt.click) return panelZoomReset(ctl);
  const id = ctl.panelRs.id,
    r = xrzoom.stickZoom(
      { z: zoomOf(ctl, id), sector: ctl.zoomSector[evt.hand] || null },
      evt,
      zoomKind(ctl, id),
    );
  ctl.zoomSector[evt.hand] = r.st.sector;
  if (!r.changed) return true;
  if (setPanelZoom(ctl, id, r.z)) {
    ctl.panelRs.zoomed = true;
    zoomToast(ctl, zoomOf(ctl, id));
  } else if (ctl.zoomWarned !== id) {
    ctl.zoomWarned = id;
    toast(ctl, 'This panel cannot zoom');
  }
  return true;
}

// a click of a stick while two grips hold the panel: back to 100 %
function panelZoomReset(ctl) {
  if (!ctl.panelRs) return false;
  const id = ctl.panelRs.id;
  if (zoomOf(ctl, id) === 1) return true;
  if (setPanelZoom(ctl, id, 1)) {
    ctl.panelRs.zoomed = true;
    zoomToast(ctl, 1);
    commitZoomPreview(ctl, id); // a stick click (reset to 100 %) commits at once
  }
  return true;
}
