import { normDragId, setGhostLocal, setHoverLocal } from './drop.js';
import { endPanelFacing } from './facing.js';
import { feed } from './fx.js';
import { localRayOf } from './gravity.js';
import { ctrlOf, hap } from './hold.js';
import { noteUiPlace, panelPose } from './panelgrab.js';
import { layoutOp } from './save.js';
import { dist3 } from './start.js';
import { commitZoomPreview, rememberZoom } from './zoom.js';
import * as xrscale from '../grab/scale.js';
import { rasterPx } from '../kernel/dims.js';
import { place as logicPlace } from '../math/geom.js';
import { MENU_W } from '../menu/menu.js';
import * as panelsize from '../ui/panelsize.js';

// ---- the size of every page: the registry (ui/panelsize.js), re-raster at the end, remembered per panel id ------------------
export function sizeKindOf(ctl, id) {
  if (ctl.openChats.has(id)) return 'chat';
  const ex = ctl.extraPanels.get(id);
  return ex && ex.kind ? ex.kind : null;
}

// a registered page's place changes through its own setter when it has one (it keeps its stored place in step), else the mesh
function setUiPlace(ctl, id, pl) {
  const ex = ctl.extraPanels.get(id);
  if (!ex || !ex.obj) return;
  const o = ex.obj;
  try {
    if (typeof o.setPlace === 'function') o.setPlace(pl);
    else {
      o.panel.setPlace(pl);
      o.place = pl;
    }
  } catch {
    /* gone */
  }
}

// the raster that keeps the page as sharp at its width as at its base size (the Quality slider's menu width is the base: a lite
// session lowers it), made once the gesture ended, never while hands move; a lost canvas keeps the old raster (ui/panel.js setPx)
export function reraster(ctl, id, width, draw = true) {
  const ex = ctl.extraPanels.get(id);
  if (
    !ex ||
    !ex.obj ||
    !ex.obj.panel ||
    ex.kind === 'menu' ||
    typeof ex.obj.panel.setPx !== 'function'
  )
    return;
  const p = ex.obj.panel;
  if (!p.basePx) p.basePx = p.px;
  const want = panelsize.rasterPx(Math.min(p.basePx, Math.max(512, rasterPx('menu'))), p.w, width);
  if (want !== p.px) p.setPx(want, draw); // redraws from the last spec in the same call: never a blank texture
  if (draw) {
    try {
      if (typeof ex.obj.draw === 'function') ex.obj.draw();
    } catch {
      /* gone */
    }
  }
}

// remembered per panel id on this device (prefs.panelW); a room-aligned place stores its width too (noteUiPlace)
function rememberSize(ctl, id, width) {
  if (!ctl.prefs || typeof ctl.prefs.set !== 'function') return;
  try {
    const cur = ctl.prefs.get ? (ctl.prefs.get() || {}).panelW : null;
    ctl.prefs.set({
      panelW: {
        ...(cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {}),
        [id]: Math.round(width * 1e4) / 1e4,
      },
    });
  } catch {
    /* no storage */
  }
}

export function settleSize(ctl, id, width) {
  rememberSize(ctl, id, width);
  reraster(ctl, id, width);
}

export function restoreSize(ctl, id) {
  const ex = ctl.extraPanels.get(id);
  if (
    !ex ||
    !ex.obj ||
    !ex.obj.panel ||
    ex.kind === 'menu' ||
    !panelsize.isResizable(ex.kind, id) ||
    typeof ex.obj.panel.setSize !== 'function'
  )
    return;
  let w = null;
  try {
    const m = ctl.prefs && ctl.prefs.get ? (ctl.prefs.get() || {}).panelW : null;
    w = m && typeof m === 'object' ? Number(m[id]) : null;
  } catch {
    w = null;
  }
  if (!Number.isFinite(w) || !(w > 0)) return;
  w = panelsize.clampWidth(ex.kind, w);
  ex.obj.panel.setSize(w);
  reraster(ctl, id, w, false); // the page draws right after it registers
}

function handHoverPanel(ctl, hand) {
  const h = ctl.inputSt.hover && ctl.inputSt.hover[hand];
  if (!h) return null;
  if (h.kind === 'panel') return h.id;
  if (h.kind === 'button') return h.panel || null;
  return null;
}

function panelOfHand(ctl, hand) {
  const g = ctl.nearGrabs[hand];
  if (g && g.kind === 'panel') return g.id;
  const d = ctl.inputSt.drag && ctl.inputSt.drag[hand];
  if (d) {
    const n = normDragId(ctl, d, null);
    if (n.kind === 'panel') return n.id;
  }
  const t = ctl.nearTargets[hand];
  if (t && t.kind === 'panel') return t.id;
  return handHoverPanel(ctl, hand);
}

// the hand's grab point on a panel: the ray's hit when it points at the panel, else the hand itself (projected by panelBegin)
function resizable(ctl, id) {
  const chat = id != null ? ctl.openChats.get(id) : null;
  if (chat && !chat.closed && chat.place)
    return { kind: 'chat', width: chat.width, place: chat.place, opts: {} };
  if (ctl.menu && id === ctl.menu.id && !ctl.menu.closed && !ctl.menu.hidden && ctl.menu.place) {
    return {
      kind: 'menu',
      width: ctl.menu.width(),
      place: ctl.menu.place,
      opts: { minW: MENU_W.min, maxW: MENU_W.max, aspect: ctl.menu.aspect },
    };
  }
  // every other panel (room, debug, tuning, sets, confirm, the pages of other plugins, ...) by the size registry
  const ex = id != null ? ctl.extraPanels.get(id) : null;
  if (ex && ex.obj && !ex.obj.closed && !ex.obj.hidden && ex.obj.panel && ex.obj.place) {
    const spec = panelsize.resizeSpec(ex.kind, id, ex.obj.panel, ex.obj.place);
    if (spec) return spec;
  }
  return null;
}

export function maybePanelResize(ctl, hand, hp) {
  if (ctl.ro || ctl.panelRs || ctl.pinchSt || !hp) return false;
  const other = ctl.xrControllers.find((c) => c.hand !== hand && c.squeezing && c.pose);
  if (!other) return false;
  const id = panelOfHand(ctl, other.hand) || panelOfHand(ctl, hand);
  const t = resizable(ctl, id);
  if (!t) return false;
  // the ray-plane solve: each controller's ray meets the panel's (fixed) plane; a ray that misses or grazes it at the
  // grab refuses the gesture (a tick) instead of jumping
  // the second grip solves on the panel AS IT IS NOW (a one-hand carry moved the mesh, not the stored
  // place: beginning on the stored place would make the panel jump back to it)
  const cur = panelPose(ctl, id);
  const place00 = cur ? { pos: cur.pos, rot: cur.rot } : t.place;
  const st = xrscale.rayBegin(
    t.width,
    place00,
    localRayOf(ctl, other.hand),
    localRayOf(ctl, hand),
    t.opts,
  );
  if (!st) {
    hap(ctl, 'refuse', hand);
    ctl.dlog.add('near', 'resize ' + t.kind + ' ' + id + ' refused: a ray misses its plane');
    return false;
  }
  // the one-hand grabs end where the panel is (no revert), then the drags are cancelled
  for (const h of [other.hand, hand]) {
    if (ctl.panelGrabs[h]) {
      delete ctl.panelGrabs[h];
      delete ctl.panelCarry[h];
    }
  }
  if (ctl.nearGrabs[other.hand]) {
    delete ctl.nearGrabs[other.hand];
    setGhostLocal(ctl, other.hand, null, null);
    endPanelFacing(ctl, other.hand);
  }
  if (ctl.inputSt.drag && ctl.inputSt.drag[other.hand])
    feed(ctl, { t: 'cancel', hand: other.hand });
  // continuity: the solve starts from where the window IS
  const place0 = { ...place00, space: t.place.space };
  ctl.panelTweens.delete(id);
  try {
    if (t.kind === 'menu') ctl.menu.setPlace(place0);
    else if (t.kind === 'chat') {
      ctl.openChats.get(id).panel.setPlace(place0);
      ctl.openChats.get(id).place = place0;
    } else setUiPlace(ctl, id, place0);
  } catch {
    /* gone */
  }
  ctl.panelRs = { id, kind: t.kind, hands: [other.hand, hand], st, last: null, limit: null };
  if (t.kind === 'chat') ctl.openChats.get(id).rasterHold = true;
  else if (t.kind === 'menu') ctl.menu.rasterHold = true;
  else {
    const ex = ctl.extraPanels.get(id);
    if (ex && ex.obj) ex.obj.rasterHold = true;
  }
  ctl.dlog.add('near', 'resize ' + t.kind + ' ' + id + ' from ' + t.width.toFixed(2) + ' m');
  hap(ctl, 'grab2', hand);
  hap(ctl, 'grab2', other.hand);
  return true;
}

export function panelResizeTick(ctl, now) {
  if (!ctl.panelRs) return;
  const a = ctrlOf(ctl, ctl.panelRs.hands[0]),
    b = ctrlOf(ctl, ctl.panelRs.hands[1]);
  const t = resizable(ctl, ctl.panelRs.id);
  if (!t) {
    ctl.panelRs = null;
    return;
  }
  if (!a || !b) return;
  const res = xrscale.rayResize(ctl.panelRs.st, localRayOf(ctl, a.hand), localRayOf(ctl, b.hand));
  ctl.panelRs.last = res;
  // a tick in both hands when the size hits a hard limit (the only clamp)
  if (res.limit !== ctl.panelRs.limit) {
    if (res.limit) {
      hap(ctl, 'limit', ctl.panelRs.hands[0]);
      hap(ctl, 'limit', ctl.panelRs.hands[1]);
    }
    ctl.panelRs.limit = res.limit;
  }
  const pl = { pos: res.centre, rot: res.rot, space: t.place.space || 'local-floor' };
  // the hit markers are the panel-local grab points through the panel's pose NOW (they travel with it)
  ctl.panelRs.hands.forEach((h, i) => {
    const g = res.grab && res.grab[i],
      r = localRayOf(ctl, h);
    if (g && r)
      setHoverLocal(ctl, h, {
        kind: 'panel',
        id: ctl.panelRs.id,
        held: true,
        point: g,
        dist: dist3(g, r.origin),
      });
  });
  if (t.kind === 'menu') {
    ctl.menu.setWidth(res.width);
    ctl.menu.setPlace(pl);
    return;
  }
  if (t.kind !== 'chat') {
    const ex = ctl.extraPanels.get(ctl.panelRs.id);
    if (ex && ex.obj && ex.obj.panel && typeof ex.obj.panel.setSize === 'function')
      ex.obj.panel.setSize(res.width);
    setUiPlace(ctl, ctl.panelRs.id, pl);
    return;
  }
  const chat = ctl.openChats.get(ctl.panelRs.id);
  chat.setWidth(res.width);
  try {
    chat.panel.setPlace(pl);
  } catch {
    /* gone */
  }
  // no re-raster while the hands move (every raster step allocated a new 3584 px canvas set: memory pressure that
  // can make the browser drop canvas contexts); the mesh only scales, the text is re-rasterised once on release
}

export function endPanelResize(ctl) {
  const r = ctl.panelRs;
  ctl.panelRs = null;
  if (r && r.zoomed) {
    commitZoomPreview(ctl, r.id);
    rememberZoom(ctl, r.id);
  }
  if (r && r.kind === 'menu' && ctl.menu) ctl.menu.rasterHold = false;
  const rex = r && r.kind !== 'chat' && r.kind !== 'menu' ? ctl.extraPanels.get(r.id) : null;
  if (rex && rex.obj) rex.obj.rasterHold = false;
  const rc = r && r.kind === 'chat' ? ctl.openChats.get(r.id) : null;
  if (rc) {
    rc.rasterHold = false;
    if (!r.last) rc.draw();
  }
  if (!r || !r.last) return;
  const place = logicPlace(r.last.centre, r.last.rot);
  if (r.kind === 'menu') {
    if (!ctl.menu || ctl.menu.closed) return;
    ctl.menu.setPlace(place);
    try {
      if (ctl.prefs && typeof ctl.prefs.set === 'function') ctl.prefs.set({ menuW: r.last.width });
    } catch {
      /* no storage */
    }
    noteUiPlace(ctl, r.id, place, r.last.width);
    ctl.dlog.add('near', 'resize menu to ' + r.last.width.toFixed(2) + ' m');
    return;
  }
  if (rex) {
    if (!rex.obj || rex.obj.closed) return;
    setUiPlace(ctl, r.id, place);
    noteUiPlace(ctl, r.id, place, r.last.width);
    settleSize(ctl, r.id, r.last.width);
    ctl.dlog.add(
      'near',
      'resize ' + rex.kind + ' ' + r.id + ' to ' + r.last.width.toFixed(2) + ' m',
    );
    return;
  }
  const chat = ctl.openChats.get(r.id);
  if (!chat || chat.closed) return;
  chat.place = place;
  layoutOp(ctl, { op: 'panel-move', id: r.id, place });
  layoutOp(ctl, { op: 'panel-size', id: r.id, size: [r.last.width, r.last.height] });
  chat.draw();
  ctl.dlog.add('near', 'resize chat ' + r.id + ' to ' + r.last.width.toFixed(2) + ' m');
}
