import { clone, isoNow, r2, r4 } from './ctl.js';
import { probeStrategy } from './ctlanchors.js';
import { leaveModeNow } from './ctlmodes.js';
import { objT } from './ctlobjects.js';
import { applyOp, getView, log, saveNow, setBase, toast } from './ctlsave.js';
import { refreshRoomViews, updateLayer } from './ctlviews.js';
import { resetWizard } from './ctlwiz.js';
import { UI_SKIP, effectivePin, uiToLocal, uiToRoom } from './layout.js';
import { apply, invert } from './room.js';
import { drift as roomMathDrift, toLocal } from './solve.js';

// ---- menu dispatch (called by menu.press and the ctl hook) ----------------------------------------------------
export function togglePin(rc, patch) {
  if (rc.ro) return false;
  const eff = effectivePin(rc.room.pin);
  const chats = patch && patch.chats !== undefined ? !!patch.chats : eff.chats;
  const groups = patch && patch.groups !== undefined ? !!patch.groups : eff.groups;
  const ui = patch && patch.ui !== undefined ? !!patch.ui : eff.ui;
  return applyOp(rc, { op: 'pin', chats, groups, ui, set: true });
}

export function unpinAll(rc) {
  if (rc.ro) return false;
  const eff = effectivePin(rc.room.pin);
  const wasPinned = !!(eff.chats || eff.groups || eff.ui);
  if (wasPinned) applyOp(rc, { op: 'pin', chats: false, groups: false, ui: false, set: true });
  // If the host exposes the active layout, convert this room's pinned places back to local places.
  try {
    const lay = typeof rc.h.layout === 'function' ? rc.h.layout() : null;
    if (lay && rc.roomT && typeof rc.h.layoutOp === 'function' && typeof toLocal === 'function') {
      const view = getView(rc);
      for (const p of Array.isArray(lay.panels) ? lay.panels : []) {
        if (p && p.place && p.place.space && p.place.space.room === rc.rid) {
          const local = toLocal(p.place, rc.roomT, view);
          if (local) rc.h.layoutOp({ op: 'panel-move', id: p.id, place: local });
        }
      }
      const groups = lay.groups && typeof lay.groups === 'object' ? lay.groups : {};
      for (const [gid, pl] of Object.entries(groups)) {
        if (pl && pl.space && pl.space.room === rc.rid) {
          const local = toLocal(pl, rc.roomT, view);
          if (local && Number.isFinite(pl.scale)) local.scale = pl.scale; // the two-hand scale stays
          if (local) rc.h.layoutOp({ op: 'place-group', gid, place: local });
        }
      }
    }
  } catch {
    /* best effort */
  }
  return wasPinned || applyOp(rc, { op: 'pin', chats: false, groups: false, ui: false, set: true });
}

// room places for the menu and registered UI panels (room coordinates, saved only when the room is aligned and
// pin.ui is on)
export function effectivePinNow(rc) {
  return rc.room
    ? effectivePin(rc.room.pin)
    : { chats: false, groups: false, ui: false, set: false };
}

export function savePlace(rc, kind, worldPlace, w) {
  if (!rc.rid || !rc.roomT || rc.ro || rc.deleted) return false;
  if (!effectivePin(rc.room.pin).ui || UI_SKIP.has(kind)) return false;
  const place = uiToRoom(worldPlace, w, rc.roomT, getView(rc));
  if (!place) return false;
  const ok = applyOp(rc, { op: 'place-ui', key: kind, place });
  if (ok) log(rc, 'room', 'room place ' + kind);
  return !!ok;
}

export function uiPlace(rc, kind) {
  if (!rc.rid || !rc.roomT || !rc.room || !rc.room.places || typeof rc.room.places !== 'object')
    return null;
  const entry = rc.room.places[kind];
  if (!entry) return null;
  return uiToLocal(entry, rc.roomT, getView(rc));
}

export function hasPlaces(rc) {
  return !!(
    rc.room &&
    rc.room.places &&
    typeof rc.room.places === 'object' &&
    Object.keys(rc.room.places).length
  );
}

export function resetPlaces(rc, which) {
  if (!['menu', 'chats', 'groups', 'all'].includes(which)) return false;
  if (rc.ro || rc.deleted) return false;
  if (typeof rc.h.resetPlaces === 'function') {
    try {
      rc.h.resetPlaces(which);
    } catch {
      /* ignore */
    }
  }
  return applyOp(rc, {
    op: 'reset-ui',
    keys: which === 'all' ? 'all' : which === 'menu' ? ['menu'] : [],
  });
}

export function finishRemark(rc, posRef) {
  if (!rc.wizState.active || rc.wizState.mode !== 'remark' || !Array.isArray(posRef)) {
    resetWizard(rc);
    return;
  }
  const o = (rc.room.objects || []).find((x) => x.id === rc.wizState.remarkId);
  if (!o) {
    resetWizard(rc);
    return;
  }
  let roomP = null;
  try {
    roomP = apply(invert(objT(rc)), posRef.slice(0, 3).map(Number));
  } catch {
    roomP = null;
  }
  if (!roomP) {
    resetWizard(rc);
    return;
  }
  roomP = roomP.map(r4);
  const savedPose = { pos: (o.pos || [0, 0, 0]).slice(), rot: (o.rot || [0, 0, 0, 1]).slice() };
  const nowPose = { pos: roomP.slice(), rot: savedPose.rot.slice() };
  let dr = { cm: 0, deg: 0, d: [0, 0, 0] };
  try {
    dr = roomMathDrift(savedPose, nowPose) || dr;
  } catch {
    /* zero */
  }
  const via = rc.roomT ? probeStrategy(rc) : 'session';
  const row = {
    id: o.id,
    n: o.n,
    kind: o.kind,
    cm: r2(Number(dr.cm) || 0),
    deg: r2(Number(dr.deg) || 0),
    via,
  };
  const ix = rc.driftRows.findIndex((r) => r.id === o.id);
  if (ix >= 0) rc.driftRows[ix] = row;
  else rc.driftRows.push(row);
  applyOp(rc, { op: 'obj-move', id: o.id, pos: roomP, rot: savedPose.rot });
  resetWizard(rc);
  toast(rc, `Drift ${row.cm.toFixed(1)} cm · ${row.deg.toFixed(1)}°`);
}

export function sendTest(rc) {
  if (rc.ro) return false;
  const rowOut = rc.driftRows.slice(0, 48).map((r) => ({ id: r.id, cm: r.cm, deg: r.deg }));
  const test = {
    at: isoNow(),
    restart: rc.restartChoice || 'none',
    strategy: probeStrategy(rc),
    residual_cm: rc.lastResidualCm == null ? null : r2(rc.lastResidualCm),
    rows: rowOut,
  };
  applyOp(rc, { op: 'test-add', test });
  if (rc.saveTimer) {
    clearTimeout(rc.saveTimer);
    rc.saveTimer = null;
  }
  try {
    const p = saveNow(rc);
    if (p && p.catch) p.catch(() => {});
  } catch {
    /* ignore */
  }
  toast(rc, 'Report sent');
  return true;
}

// ---- server events ------------------------------------------------------------------------------------------------
function handleDeletedLocal(rc, msg) {
  leaveModeNow(rc, 'room');
  rc.deleted = true;
  rc.room = null;
  setBase(rc, null);
  rc.activeStrategy = null;
  rc.needsCheck = false;
  rc.pendingOps = [];
  if (rc.saveTimer) {
    clearTimeout(rc.saveTimer);
    rc.saveTimer = null;
  }
  resetWizard(rc);
  updateLayer(rc, true);
  if (rc.menu) {
    try {
      rc.menu.close();
    } catch {
      /* ignore */
    }
  }
  toast(rc, msg || 'Room deleted');
}

function refreshFromServer(rc) {
  if (typeof fetch !== 'function') return;
  fetch('/api/x/xr/', { credentials: 'same-origin' })
    .then((r) => (r && r.ok ? r.json() : null))
    .then((data) => {
      if (!data || rc.disposed || rc.deleted) return;
      if (!data.room || (rc.rid && data.room.id !== rc.rid)) {
        if (rc.rid) handleDeletedLocal(rc, 'Room deleted');
        return;
      }
      if (rc.pendingOps.length || rc.saving) return;
      rc.room = clone(data.room);
      if (!Array.isArray(rc.room.objects)) rc.room.objects = [];
      if (!Array.isArray(rc.room.anchors)) rc.room.anchors = [];
      if (!Array.isArray(rc.room.tests)) rc.room.tests = [];
      if (rc.baseT) setBase(rc, rc.baseT);
      refreshRoomViews(rc, true);
    })
    .catch(() => {});
}

export function onServer(rc, evt) {
  if (!evt || typeof evt !== 'object' || !evt.kind) return false;
  const kind = String(evt.kind);
  if (kind === 'room-delete') {
    if (evt.id != null && rc.rid && evt.id !== rc.rid) return false;
    handleDeletedLocal(rc, 'Room deleted');
    return true;
  }
  if (!kind.startsWith('room-')) return false;
  if (evt.id != null && rc.rid && evt.id !== rc.rid) return false;
  if (kind === 'room-save' || kind === 'room-create') {
    if (rc.pendingOps.length || rc.saving || rc.saveTimer) return false;
    refreshFromServer(rc);
    return true;
  }
  if (kind === 'room-select') return false;
  return false;
}
