import { isExtKind, kindEntry } from '../kinds/kinds.js';
import { clone, isoNow, localToWorld, r4 } from './ctl.js';
import { drawMenu } from './ctlpoints.js';
import { applyOp, getView, log, toast } from './ctlsave.js';
import { activeTip, hiddenRooms, rayForHand, setDebugHidden, setLayerGhost } from './ctlviews.js';
import * as roomHand from './hand.js';
import { nextNumber, snapFloor } from './layout.js';
import { IDENTITY, ROOM, apply, invert } from './room.js';
import * as roomStore from './store.js';

// ---- placing / moving debug objects ------------------------------------------------------------------------------
// Debug objects work without an aligned room: they are then saved in this session's own frame (T = identity) and drawn
// grey ('not aligned', dashed). Aligning later does not move them in the world, so re-place them after aligning.
export const objT = (rc) => rc.roomT || IDENTITY;

function placingPointRef(rc) {
  if (rc.tipMode) {
    const tip = activeTip(rc);
    if (tip && tip.pos) return tip.pos.slice(0, 3);
  }
  const hand = rc.activeTipHand || (rc.lastRayRef.mouse ? 'mouse' : null);
  const ray = (hand && rayForHand(rc, hand)) || rayForHand(rc, 'mouse');
  if (ray) {
    const d = 1.0;
    return [
      ray.origin[0] + ray.dir[0] * d,
      ray.origin[1] + ray.dir[1] * d,
      ray.origin[2] + ray.dir[2] * d,
    ];
  }
  const tip = activeTip(rc);
  return tip && tip.pos ? tip.pos.slice(0, 3) : null;
}

export function updateGhosts(rc) {
  if (!rc.placingKind && !rc.dragObj) {
    setLayerGhost(rc, null);
    return;
  }
  if (rc.placingKind) {
    const extKind = isExtKind(rc.placingKind);
    const refP = placingPointRef(rc);
    if (!refP) {
      setLayerGhost(rc, null);
      if (extKind && rc.kindsHost) rc.kindsHost.ghost(rc.placingKind, null);
      return;
    }
    let rp = null;
    try {
      rp = apply(invert(objT(rc)), refP);
    } catch {
      rp = null;
    }
    if (!rp) {
      setLayerGhost(rc, null);
      if (extKind && rc.kindsHost) rc.kindsHost.ghost(rc.placingKind, null);
      return;
    }
    if (rc.snapMode && !extKind) {
      try {
        rp = snapFloor(rp, rc.placingKind, 0);
      } catch {
        /* keep */
      }
    }
    const cl = clampPlacing(rc, rp);
    rp = cl.pos;
    rc.placingGhostPos = rp.map(r4);
    const n = (typeof nextNumber === 'function' ? nextNumber(rc.room.objects || []) : null) || 1;
    const ghostObj = {
      id: 'o-000000',
      kind: rc.placingKind,
      n,
      pos: rc.placingGhostPos.slice(),
      rot: cl.rot || [0, 0, 0, 1],
      created: '',
      label: '',
      ref: false,
    };
    if (extKind) {
      ghostObj.label =
        rc.placingExt && typeof rc.placingExt.label === 'string' ? rc.placingExt.label : '';
      ghostObj.ext = rc.placingExt ? rc.placingExt.ext : null;
      if (rc.kindsHost && rc.kindsHost.ghost(rc.placingKind, ghostObj)) setLayerGhost(rc, null);
      else setLayerGhost(rc, ghostObj);
    } else {
      setLayerGhost(rc, ghostObj);
    }
    return;
  }
  if (rc.dragObj) {
    const ray = rayForHand(rc, rc.dragObj.hand);
    if (ray) {
      const p = rc.dragObj.st
        ? roomHand.objMove(rc.dragObj.st, null, ray).pos
        : [
            ray.origin[0] + ray.dir[0] * rc.dragObj.dist,
            ray.origin[1] + ray.dir[1] * rc.dragObj.dist,
            ray.origin[2] + ray.dir[2] * rc.dragObj.dist,
          ];
      try {
        rc.dragObj.ghostPos = apply(invert(objT(rc)), p);
      } catch {
        /* keep */
      }
    }
    const o = rc.dragObj.obj;
    setLayerGhost(rc, {
      ...o,
      pos: (rc.dragObj.ghostPos || o.pos).map(r4),
      rot: (o.rot || [0, 0, 0, 1]).slice(),
    });
    return;
  }
  setLayerGhost(rc, null);
}

// a placing kind may clamp the ghost (inside a parent object) or fix it (a preset place): clamp(roomPos) -> pos | {pos, rot}
function clampPlacing(rc, rp) {
  const fn =
    rc.placingExt && typeof rc.placingExt.clamp === 'function' ? rc.placingExt.clamp : null;
  if (!fn) return { pos: rp, rot: null };
  let got = null;
  try {
    got = fn(rp.slice(0, 3));
  } catch {
    got = null;
  }
  if (Array.isArray(got) && got.length >= 3) return { pos: got.slice(0, 3).map(Number), rot: null };
  if (got && Array.isArray(got.pos) && got.pos.length >= 3)
    return {
      pos: got.pos.slice(0, 3).map(Number),
      rot: Array.isArray(got.rot) && got.rot.length === 4 ? got.rot.slice(0, 4) : null,
    };
  return { pos: rp, rot: null };
}

// the `ext` of a new object, from its kind: a copy of the object it answers. A kind that throws, answers
// something else or is async gives none, and nothing is added
function newExt(rc, ke, objects) {
  try {
    const v = ke.defaultExt(objects);
    if (v && typeof v.then === 'function') v.then(undefined, () => {});
    else if (v && typeof v === 'object' && !Array.isArray(v)) return clone(v);
  } catch {
    /* logged below */
  }
  log(rc, 'room', 'a kind gave no data for a new object');
  return null;
}

export function addObjectAt(rc, kind, roomPos, opts = {}) {
  if (rc.ro || rc.deleted) return null;
  // debug kinds and registered ext kinds (ext objects carry `ext`).
  const debugKind = ROOM && Array.isArray(ROOM.kinds) && ROOM.kinds.includes(kind);
  const extKind = isExtKind(kind);
  if (!debugKind && !extKind) return null;
  const n = typeof nextNumber === 'function' ? nextNumber(rc.room.objects || []) : null;
  if (n == null) {
    toast(rc, 'Room objects are full');
    return null;
  }
  const ke = extKind ? kindEntry(kind) : null;
  if (
    ke &&
    ke.max &&
    (rc.room.objects || []).filter((o) => o && o.kind === kind).length >= ke.max
  ) {
    toast(rc, 'Up to ' + ke.max + ' ' + (ke.label || ke.menu) + ' per room');
    return null;
  }
  if (extKind && !opts.ext && !(ke && ke.defaultExt)) return null;
  let rot = Array.isArray(opts.rot) && opts.rot.length === 4 ? opts.rot.map(Number) : [0, 0, 0, 1];
  // some kinds face the user when dropped (the kind says so in its xr.room_kinds item); none is tied to the floor.
  if (ke && ke.faceUser && !opts.rot) {
    const hd = typeof rc.h.head === 'function' ? rc.h.head() : null;
    let hp = null;
    try {
      hp =
        hd && Array.isArray(hd.pos)
          ? apply(invert(objT(rc)), localToWorld(hd.pos, getView(rc)))
          : null;
    } catch {
      hp = null;
    }
    if (hp && Math.hypot(hp[0] - roomPos[0], hp[2] - roomPos[2]) > 1e-6) {
      const yaw = Math.atan2(hp[0] - roomPos[0], hp[2] - roomPos[2]);
      rot = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)].map((v) => r4(v));
    }
  }
  const ext = !extKind ? null : opts.ext ? clone(opts.ext) : newExt(rc, ke, rc.room.objects || []);
  if (extKind && !ext) return null;
  const obj = {
    id: roomStore.newObjectId(Math.random),
    kind,
    n,
    pos: roomPos.map(r4),
    rot,
    created: isoNow(),
    label: typeof opts.label === 'string' ? opts.label : '',
    ref: false,
  };
  if (extKind) obj.ext = ext;
  else if (hiddenRooms(rc).includes(rc.rid)) setDebugHidden(rc, false); // a new debug shape is for looking at
  return applyOp(rc, { op: 'obj-add', obj }) ? obj : null;
}

// UTF-8 bytes of the room's serialised JSON (TextEncoder when available, else the string length).
export function roomBytes(rc) {
  let s = '';
  try {
    s = JSON.stringify(rc.room);
  } catch {
    s = '';
  }
  if (typeof s !== 'string') return 0;
  try {
    const TE = globalThis.TextEncoder;
    if (typeof TE === 'function') return new TE().encode(s).length;
  } catch {
    /* fall through to the string length */
  }
  return s.length;
}

// a kind's new objects and its moves of others in ONE obj-batch. Full objects are built here; nothing is
// applied when read-only / deleted, a kind max or the 48-object cap would pass, or the byte cap is crossed.
export function addObjectsAt(rc, items, more = []) {
  if (rc.ro || rc.deleted) return null;
  const list = Array.isArray(items) ? items : [];
  const extra = Array.isArray(more) ? more : [];
  if (list.length + extra.length > 64) return null;
  const cur = Array.isArray(rc.room.objects) ? rc.room.objects : [];
  if (cur.length + list.length > 48) {
    toast(rc, 'Room objects are full');
    return null;
  }
  const pool = cur.slice();
  const created = [];
  for (const it of list) {
    if (!it || typeof it !== 'object') return null;
    const kind = it.kind;
    if (!isExtKind(kind)) return null;
    const ke = kindEntry(kind);
    const hasExt = it.ext !== undefined && it.ext !== null;
    if (!hasExt && !(ke && typeof ke.defaultExt === 'function')) return null;
    if (
      !Array.isArray(it.pos) ||
      it.pos.length < 3 ||
      !it.pos.slice(0, 3).every((v) => typeof v === 'number' && Number.isFinite(v))
    )
      return null;
    if (ke && ke.max) {
      const have = pool.filter((o) => o && o.kind === kind).length;
      if (have >= ke.max) {
        toast(rc, 'Room objects are full');
        return null;
      }
    }
    const n = typeof nextNumber === 'function' ? nextNumber(pool) : null;
    if (n == null) {
      toast(rc, 'Room objects are full');
      return null;
    }
    const rot = Array.isArray(it.rot) && it.rot.length === 4 ? it.rot.map(Number) : [0, 0, 0, 1];
    const ext = hasExt ? clone(it.ext) : newExt(rc, ke, pool);
    if (!ext) return null;
    const obj = {
      id: roomStore.newObjectId(Math.random),
      kind,
      n,
      pos: it.pos.slice(0, 3).map(r4),
      rot,
      created: isoNow(),
      label: typeof it.label === 'string' ? it.label : '',
      ref: false,
      ext,
    };
    created.push(obj);
    pool.push(obj);
  }
  if (!created.length && !extra.length) return null;
  const bytesNow = roomBytes(rc);
  let addBytes = 0;
  for (const o of created) addBytes += JSON.stringify(o).length;
  if (bytesNow + addBytes > 32768 - 512) {
    toast(rc, 'The room is too full to save more objects');
    return null;
  }
  const ops = created.map((o) => ({ op: 'obj-add', obj: o })).concat(extra.map((o) => clone(o)));
  if (!applyOp(rc, { op: 'obj-batch', ops })) return null;
  return clone(created);
}

// obj-set / obj-move / obj-remove only, in ONE obj-batch; true when the room accepted it.
export function batchOps(rc, ops) {
  if (rc.ro || rc.deleted) return false;
  if (!Array.isArray(ops) || ops.length < 1 || ops.length > 64) return false;
  for (const o of ops) {
    if (!o || typeof o !== 'object' || !['obj-set', 'obj-move', 'obj-remove'].includes(o.op))
      return false;
  }
  return applyOp(rc, { op: 'obj-batch', ops: clone(ops) });
}

export function dropPlacing(rc) {
  if (!rc.placingKind) {
    setLayerGhost(rc, null);
    return null;
  }
  let pos = rc.placingGhostPos;
  if (!pos) {
    const refP = placingPointRef(rc);
    if (refP) {
      try {
        pos = apply(invert(objT(rc)), refP);
      } catch {
        pos = null;
      }
    }
  }
  if (!pos) {
    toast(rc, 'Point at a spot');
    return null;
  }
  const kind = rc.placingKind;
  const extKind = isExtKind(kind);
  if (rc.snapMode && !extKind) {
    try {
      pos = snapFloor(pos, kind, 0);
    } catch {
      /* keep */
    }
  }
  const pe = rc.placingExt;
  const cl = clampPlacing(rc, pos);
  pos = cl.pos;
  const opts = pe ? { ext: pe.ext, label: pe.label, ...(cl.rot ? { rot: cl.rot } : {}) } : {};
  const obj = addObjectAt(rc, kind, pos, opts);
  rc.placingKind = null;
  rc.placingGhostPos = null;
  rc.placingExt = null;
  setLayerGhost(rc, null);
  if (extKind && rc.kindsHost) rc.kindsHost.ghost(kind, null);
  drawMenu(rc);
  // the palette hears the drop (it re-pages, and with Next: auto arms the next placing)
  if (obj && pe && typeof pe.onDrop === 'function') {
    try {
      pe.onDrop(obj);
    } catch {
      /* ignore */
    }
  }
  return obj;
}

export function place(rc, self, kind, pos, opts = {}) {
  if (rc.ro || rc.deleted) return null;
  if (!pos || pos.length !== 3) return null;
  let rp;
  if (opts.room) rp = pos.slice(0, 3).map(Number);
  else {
    try {
      rp = apply(invert(objT(rc)), pos.slice(0, 3).map(Number));
    } catch {
      return null;
    }
  }
  const extKind = isExtKind(kind);
  if (opts.snap !== false && rc.snapMode && !extKind) {
    try {
      rp = snapFloor(rp, kind, 0);
    } catch {
      /* keep */
    }
  }
  return addObjectAt(rc, kind, rp, { ext: opts.ext, label: opts.label, rot: opts.rot });
}
