import { kindGuards } from '../kinds/kinds.js';
import { modeStyle } from '../kinds/modes.js';
import { ROOM_KEYS, clone, localToWorld, rotYVec } from './ctl.js';
import { refreshRoomViews } from './ctlviews.js';
import * as roomHand from './hand.js';
import { TIPCAL, statusOf } from './layout.js';
import { roomApi as roomNetApi } from './net.js';
import { roomForPreset } from './room.js';
import * as roomStore from './store.js';

export const log = (rc, kind, text) => {
  try {
    if (rc.h.log && typeof rc.h.log.add === 'function') rc.h.log.add(kind, String(text));
  } catch {
    /* logging never breaks rooms */
  }
};

export const toast = (rc, text) => {
  try {
    if (typeof rc.h.toast === 'function') rc.h.toast(String(text || ''));
  } catch {
    /* ignore */
  }
};

export const nowMs = (rc) => {
  try {
    const v = Number(rc.h.now && rc.h.now());
    if (Number.isFinite(v)) return v;
  } catch {
    /* fall through */
  }
  return Date.now();
};

const cleanTipCal = (rc, v) => {
  const out = { left: null, right: null };
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const hand of ['left', 'right']) {
    const e = v[hand];
    if (
      e &&
      typeof e === 'object' &&
      Array.isArray(e.off) &&
      e.off.length === 3 &&
      e.off.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 0.3)
    )
      out[hand] = { off: e.off.slice() };
  }
  return out;
};

export function loadTipCal(rc) {
  try {
    const store = rc.hostPrefs.get() || {};
    const v = cleanTipCal(rc, store.tipCal);
    if (TIPCAL) {
      TIPCAL.left = v.left;
      TIPCAL.right = v.right;
    }
  } catch {
    /* ignore */
  }
}

export function saveTipCal(rc) {
  try {
    const tc = TIPCAL || {};
    rc.hostPrefs.set({
      tipCal: {
        left: tc.left ? { off: tc.left.off.slice(0, 3) } : null,
        right: tc.right ? { off: tc.right.off.slice(0, 3) } : null,
      },
    });
  } catch {
    /* ignore */
  }
}

export function pushAlignLine(rc, text) {
  const t = String(text || '');
  if (!t) return;
  rc.alignLines.push(t);
  if (rc.alignLines.length > 12) rc.alignLines.splice(0, rc.alignLines.length - 12);
}

export function alignLine(rc) {
  try {
    return rc.alignLines.slice(-4).join(' | ').slice(-600);
  } catch {
    return '';
  }
}

export const getView = (rc) => {
  try {
    const v = typeof rc.h.view === 'function' ? rc.h.view() : null;
    if (v && typeof v === 'object') {
      const pos = Array.isArray(v.pos) && v.pos.length === 3 ? v.pos.map(Number) : [0, 0, 0];
      return { yaw: Number(v.yaw) || 0, pos };
    }
  } catch {
    /* no view yet */
  }
  return { yaw: 0, pos: [0, 0, 0] };
};

export const localRayToRef = (rc, ray) => {
  if (!ray || !Array.isArray(ray.origin) || !Array.isArray(ray.dir)) return null;
  const view = getView(rc);
  const origin = localToWorld(ray.origin, view);
  const dir = rotYVec(ray.dir, view.yaw);
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  return { origin, dir: [dir[0] / l, dir[1] / l, dir[2] / l] };
};

export function notifyAligned(rc) {
  if (typeof rc.h.onAligned === 'function') {
    try {
      rc.h.onAligned();
    } catch {
      /* ignore */
    }
  }
}

export function setBase(rc, T) {
  const prev = rc.baseT ? JSON.stringify([rc.baseT.q, rc.baseT.t]) : null;
  rc.baseT = T || null;
  rc.roomT = rc.baseT ? roomHand.withManual(rc.baseT, rc.room.manual || null) : null;
  const next = rc.baseT ? JSON.stringify([rc.baseT.q, rc.baseT.t]) : null;
  // every frame change from Align / check / anchor / stage tells the host (panels and menu follow the room)
  if (prev !== next) notifyAligned(rc);
}

export const deviceId = (rc) =>
  String(
    (rc.listing && rc.listing.device) ||
      rc.h.device ||
      (rc.room && rc.room.updated_by) ||
      (rc.room && rc.room.aligned && rc.room.aligned.device) ||
      '',
  ).slice(0, 8);

const status = (rc) => fallbackStatus(rc);

function keepManualMark(rc, fb) {
  if (rc.room.manual && fb && ['anchored', 'stage', 'calibrated', 'needs-check'].includes(fb.code))
    fb.text = String(fb.text || '') + ' + ✋';
  return fb;
}

function fallbackStatus(rc) {
  // hand mode and the manual alignment have their own statuses.
  if (rc.handCtl && rc.handCtl.active())
    return { code: 'hand', colour: '#c58cff', text: '✋ aligning by hand' };
  if (rc.activeStrategy === 'manual' && rc.roomT)
    return { code: 'manual', colour: '#4aa3ff', text: '✋ aligned by hand' };
  if (!rc.roomT) {
    if (rc.needsCheck)
      return keepManualMark(rc, { code: 'needs-check', colour: '#ffb020', text: '! check' });
    return { code: 'unaligned', colour: '#8b93a3', text: '○ not aligned' };
  }
  if (rc.needsCheck)
    return keepManualMark(rc, { code: 'needs-check', colour: '#ffb020', text: '! check' });
  let fb;
  if (rc.activeStrategy === 'anchor')
    fb = { code: 'anchored', colour: '#3ecf6e', text: '⚓ anchored' };
  else if (rc.activeStrategy === 'stage')
    fb = { code: 'stage', colour: '#ffb020', text: '△ stage, unverified' };
  else {
    const cm =
      rc.lastResidualCm == null
        ? rc.room.aligned && rc.room.aligned.residual_cm != null
          ? Number(rc.room.aligned.residual_cm)
          : 0
        : Number(rc.lastResidualCm);
    fb = {
      code: 'calibrated',
      colour: '#4aa3ff',
      text: `◎ calibrated ${(Number.isFinite(cm) ? cm : 0).toFixed(1)} cm`,
    };
    if (rc.room.aligned && rc.room.aligned.approx) fb.text = '◎ approximate · refine';
  }
  return keepManualMark(rc, fb);
}

function sessionForStatus(rc) {
  return {
    strategy: rc.activeStrategy,
    aligned: !!rc.roomT,
    T: rc.roomT,
    needsCheck: !!rc.needsCheck,
    needs_check: !!rc.needsCheck,
    anchored: rc.activeStrategy === 'anchor' && !!rc.roomT,
    stage: rc.activeStrategy === 'stage' && !!rc.roomT,
    calibrated:
      !!rc.roomT && (rc.activeStrategy === 'calib' || rc.activeStrategy === 'stage+check'),
    stageUnverified: rc.activeStrategy === 'stage' && !rc.needsCheck,
    residualCm: rc.lastResidualCm,
    residual_cm: rc.lastResidualCm,
    status: fallbackStatus(rc).code,
    code: fallbackStatus(rc).code,
  };
}

// a room mode shows its own chip (the alignment `code` stays, so the kinds still know whether the room is aligned)
export function statusNow(rc) {
  const st = alignStatusNow(rc);
  const ms = modeStyle(rc.modeSt.mode);
  if (ms && st.code !== 'hand')
    return { ...st, text: ms.chip, colour: ms.colour, mode: rc.modeSt.mode };
  return st;
}

function alignStatusNow(rc) {
  const fb = fallbackStatus(rc);
  if (!rc.roomT) return { ...fb };
  let got = null;
  try {
    got = statusOf(rc.room, sessionForStatus(rc));
  } catch {
    got = null;
  }
  if (got && typeof got === 'object' && got.code) {
    // The runtime knows the session's strategy; prefer that code, keep layout.js's formatting when it agrees.
    if (got.code === fb.code) {
      const text =
        rc.room.manual && fb.code !== 'unaligned' && got.text && !String(got.text).includes('✋')
          ? got.text + ' + ✋'
          : rc.room.manual
            ? fb.text
            : got.text || fb.text;
      return { code: got.code, colour: got.colour || fb.colour, text };
    }
  }
  return fb;
}

// ---- saving (autosave 1 s after the last op) -------------------------------------------------------------------
function scheduleSave(rc, ms = 1000) {
  if (rc.ro || rc.deleted || rc.disposed) return;
  if (rc.saveTimer) clearTimeout(rc.saveTimer);
  rc.saveTimer = setTimeout(() => {
    rc.saveTimer = null;
    saveNow(rc);
  }, ms);
}

export async function saveNow(rc) {
  if (rc.ro || rc.deleted || rc.saving || !rc.pendingOps.length || !rc.room || !rc.rid) return;
  rc.saving = true;
  const ops = rc.pendingOps.splice(0, rc.pendingOps.length);
  try {
    let body = null;
    try {
      body = roomStore.roomPayload(rc.room, ROOM_KEYS);
    } catch {
      body = null;
    }
    const payload = { ...(body && typeof body === 'object' ? body : {}), expect_rev: rc.room.rev };
    const answer = await roomNetApi.save(rc.rid, payload);
    rc.saving = false;
    rc.conflicts = 0;
    if (answer && typeof answer === 'object') {
      let next = answer;
      if (rc.pendingOps.length) {
        try {
          const rp = roomStore.replayRoom(answer, rc.pendingOps.slice());
          if (rp) next = rp;
        } catch {
          /* keep server answer */
        }
      }
      rc.room = next;
      if (rc.pendingOps.length) rc.pendingOps = rc.pendingOps.slice();
      refreshRoomViews(rc, true);
    }
    if (rc.pendingOps.length) scheduleSave(rc, 50);
  } catch (err) {
    rc.saving = false;
    if (err && err.status === 409 && err.data && err.data.room) {
      rc.conflicts++;
      const allOps = ops.concat(rc.pendingOps.splice(0, rc.pendingOps.length));
      if (rc.conflicts >= 3) {
        rc.room = clone(err.data.room);
        rc.pendingOps = [];
        rc.conflicts = 0;
        refreshRoomViews(rc, true);
        toast(rc, 'Room changed on another device');
      } else {
        let replayed = null;
        try {
          replayed = roomStore.replayRoom(err.data.room, allOps);
        } catch {
          replayed = null;
        }
        rc.room = replayed || clone(err.data.room);
        rc.pendingOps.push(...allOps);
        refreshRoomViews(rc, true);
        scheduleSave(rc, 20);
      }
    } else if (err && err.status === 0) {
      rc.pendingOps.unshift(...ops);
      if (!rc.deleted) scheduleSave(rc, 5000);
    } else {
      rc.pendingOps.unshift(...ops);
      toast(rc, (err && err.message) || 'Could not save room');
      if (!rc.deleted) scheduleSave(rc, 5000);
    }
  }
}

export const calibRoom = (rc) => roomForPreset(rc.room) || rc.room; // `calib` as the alignment sees it (the preset in use)

export function applyOp(rc, op) {
  if (!op || rc.ro || rc.deleted) return false;
  let next = null;
  try {
    next = roomStore.roomOp(rc.room, op);
  } catch (err) {
    log(rc, 'room', 'op failed: ' + ((err && err.message) || err));
    return false;
  }
  if (!next) return false;
  const why = rc.opWhy || String(op.op || 'op');
  for (const guardWrite of kindGuards()) {
    let no = null;
    try {
      no = guardWrite(rc.room, next, why, (t) => log(rc, 'room', t));
      // an async guard has no answer, and its rejection is not left unhandled
      if (no && typeof no.then === 'function') no.then(undefined, () => {});
    } catch {
      no = null;
    }
    if (typeof no === 'string' && no) {
      try {
        if (typeof rc.h.toast === 'function') rc.h.toast(no);
      } catch {
        /* ignore */
      }
      return false;
    }
  }
  rc.room = next;
  rc.pendingOps.push(op);
  scheduleSave(rc);
  refreshRoomViews(rc, true);
  return true;
}

export function flushSave(rc) {
  if (rc.saveTimer) {
    clearTimeout(rc.saveTimer);
    rc.saveTimer = null;
  }
  if (rc.pendingOps.length) {
    try {
      const p = saveNow(rc);
      if (p && p.catch) p.catch(() => {});
    } catch {
      /* ignore */
    }
  }
}
