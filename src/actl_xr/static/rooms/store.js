import { UI_SKIP } from './layout.js';
import { isKnownKind } from '../kinds/kinds.js';

const ROOM_LIMITS = { objects: 48, anchors: 16, tests: 10, testRows: 48, places: 16 };

const ROOM_KEYS = [
  'name',
  'layout',
  'pin',
  'calib',
  'aligned',
  'anchors',
  'fingerprint',
  'objects',
  'tests',
  'manual',
  'places',
  'presets',
  'preset',
  'learn',
];

const PLACE_KEY_RE = /^[a-z][a-z0-9-]{0,31}$/;

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

const list = (v) => (Array.isArray(v) ? v.slice() : []);

// the sub-ops an obj-batch may hold (a batch is one op, so replayRoom needs no change).
const BATCH_OPS = new Set(['obj-add', 'obj-set', 'obj-move', 'obj-remove']);

export function roomOp(room, op) {
  if (!isObj(room) || !isObj(op)) return null;
  const name = op.op;
  const out = clone(room);

  if (name === 'obj-add') {
    if (!isObj(op.obj)) return null;
    const objs = list(out.objects);
    if (objs.length >= ROOM_LIMITS.objects) return null;
    if (objs.some((o) => o && o.id === op.obj.id)) return null;
    objs.push(clone(op.obj));
    out.objects = objs;
    return out;
  }
  if (name === 'obj-move') {
    const objs = list(out.objects);
    const i = objs.findIndex((o) => o && o.id === op.id);
    if (i < 0) return null;
    if (Array.isArray(op.pos)) objs[i].pos = op.pos.slice();
    if (Array.isArray(op.rot)) objs[i].rot = op.rot.slice();
    out.objects = objs;
    return out;
  }
  // update only the given fields of one object (label, ext).
  if (name === 'obj-set') {
    const objs = list(out.objects);
    const i = objs.findIndex((o) => o && o.id === op.id);
    if (i < 0) return null;
    if (op.label !== undefined) objs[i].label = op.label;
    if (op.ext !== undefined) objs[i].ext = clone(op.ext ?? null);
    out.objects = objs;
    return out;
  }
  if (name === 'obj-remove') {
    const objs = list(out.objects);
    const i = objs.findIndex((o) => o && o.id === op.id);
    if (i < 0) return null;
    objs.splice(i, 1);
    out.objects = objs;
    return out;
  }
  // 1..64 sub-ops (obj-add | obj-set | obj-move | obj-remove) applied in order on the running copy;
  // any invalid / null sub-op -> the whole op returns null (the room stays untouched).
  if (name === 'obj-batch') {
    if (!Array.isArray(op.ops) || op.ops.length < 1 || op.ops.length > 64) return null;
    let cur = out;
    for (const sub of op.ops) {
      if (!isObj(sub) || !BATCH_OPS.has(sub.op)) return null;
      const next = roomOp(cur, sub);
      if (next === null) return null;
      cur = next;
    }
    return cur;
  }
  if (name === 'obj-clear') {
    // an object of a kind whose plugin is gone is not shown, and Remove all leaves it
    out.objects = list(out.objects).filter((o) => o && !isKnownKind(o.kind));
    return out;
  }
  if (name === 'obj-ref') {
    const objs = list(out.objects);
    const i = objs.findIndex((o) => o && o.id === op.id);
    if (i < 0) return null;
    objs[i].ref = !!op.ref;
    out.objects = objs;
    return out;
  }
  if (name === 'calib') {
    out.calib = clone(op.calib ?? null);
    return out;
  }
  // the extra alignment presets and the one in use (an empty list / null removes the key)
  if (name === 'presets') {
    if (!Array.isArray(op.presets) || op.presets.length > 3) return null;
    out.presets = clone(op.presets); // [] and null are sent so the server drops the keys (it stores neither)
    if (op.preset !== undefined) out.preset = op.preset || null;
    return out;
  }
  // what the two-point alignment learned (null removes the key: nothing learned is not stored)
  if (name === 'learn') {
    out.learn =
      op.learn && typeof op.learn === 'object' && Object.keys(op.learn).length
        ? clone(op.learn)
        : null;
    return out;
  }
  if (name === 'preset') {
    out.preset = op.preset ? String(op.preset) : null;
    return out;
  }
  if (name === 'aligned') {
    out.aligned = clone(op.aligned ?? null);
    if (op.fingerprint !== undefined) out.fingerprint = clone(op.fingerprint);
    return out;
  }
  if (name === 'anchor-add') {
    if (!isObj(op.anchor)) return null;
    const anchors = list(out.anchors);
    if (anchors.length >= ROOM_LIMITS.anchors) return null;
    if (anchors.some((a) => a && a.id === op.anchor.id)) return null;
    anchors.push(clone(op.anchor));
    out.anchors = anchors;
    return out;
  }
  if (name === 'anchor-remove') {
    const anchors = list(out.anchors);
    const i = anchors.findIndex((a) => a && a.id === op.id);
    if (i < 0) return null;
    anchors.splice(i, 1);
    out.anchors = anchors;
    return out;
  }
  if (name === 'pin') {
    // pin takes ui too and always writes set: true (an explicit off is kept).
    const pin = isObj(out.pin)
      ? {
          chats: !!out.pin.chats,
          groups: !!out.pin.groups,
          ui: out.pin.ui !== false,
          set: out.pin.set === true,
        }
      : { chats: false, groups: false, ui: true, set: false };
    let changed = false;
    if (typeof op.chats === 'boolean') {
      pin.chats = op.chats;
      changed = true;
    }
    if (typeof op.groups === 'boolean') {
      pin.groups = op.groups;
      changed = true;
    }
    if (typeof op.ui === 'boolean') {
      pin.ui = op.ui;
      changed = true;
    }
    if (!changed) return null;
    pin.set = true;
    out.pin = pin;
    return out;
  }
  if (name === 'place-ui') {
    // a UI panel's room place (pos, rot, optional w); the key grammar and skips are the server's.
    const key = typeof op.key === 'string' ? op.key : '';
    if (!PLACE_KEY_RE.test(key) || UI_SKIP.has(key) || !isObj(op.place)) return null;
    const pl = op.place;
    if (
      !Array.isArray(pl.pos) ||
      pl.pos.length !== 3 ||
      !pl.pos.every(fin) ||
      !pl.pos.every((v) => Math.abs(v) <= 50)
    )
      return null;
    if (!Array.isArray(pl.rot) || pl.rot.length !== 4 || !pl.rot.every(fin)) return null;
    const rn = Math.hypot(pl.rot[0], pl.rot[1], pl.rot[2], pl.rot[3]);
    if (!(rn >= 0.9 && rn <= 1.1)) return null;
    if (pl.w !== undefined && !(fin(pl.w) && pl.w >= 0.1 && pl.w <= 4)) return null;
    const places = isObj(out.places) ? clone(out.places) : {};
    if (
      !Object.prototype.hasOwnProperty.call(places, key) &&
      Object.keys(places).length >= ROOM_LIMITS.places
    )
      return null;
    places[key] = {
      pos: pl.pos.slice(),
      rot: pl.rot.slice(),
      ...(pl.w !== undefined ? { w: pl.w } : {}),
    };
    out.places = places;
    return out;
  }
  if (name === 'reset-ui') {
    // deletes places entries (or all). Emptied, `places` stays as {} so the save carries the deletion (a payload
    // without the key keeps the server's copy); the server stores no empty `places`.
    if (!isObj(out.places)) return null;
    const places = clone(out.places);
    let keys;
    if (op.keys === 'all') keys = Object.keys(places);
    else if (Array.isArray(op.keys)) keys = op.keys.filter((k) => typeof k === 'string');
    else return null;
    let changed = false;
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(places, k)) {
        delete places[k];
        changed = true;
      }
    }
    if (!changed) return null;
    out.places = places;
    return out;
  }
  if (name === 'test-add') {
    if (!isObj(op.test)) return null;
    const tests = list(out.tests);
    tests.push(clone(op.test));
    while (tests.length > ROOM_LIMITS.tests) tests.shift();
    out.tests = tests;
    return out;
  }
  if (name === 'name') {
    if (typeof op.name !== 'string' || !op.name) return null;
    out.name = op.name;
    return out;
  }
  if (name === 'layout') {
    out.layout = op.id === undefined ? null : clone(op.id);
    return out;
  }
  // manual offset (null clears it).
  if (name === 'manual') {
    out.manual = clone(op.manual ?? null);
    return out;
  }
  return null;
}

export function replayRoom(serverRoom, ops) {
  let cur = clone(serverRoom);
  if (!isObj(cur)) return cur;
  for (const op of Array.isArray(ops) ? ops : []) {
    const next = roomOp(cur, op);
    if (next !== null) cur = next;
  }
  return cur;
}

export function roomPayload(room, keys) {
  const r = isObj(room) ? room : {};
  const ks = Array.isArray(keys) ? keys : ROOM_KEYS;
  const out = { expect_rev: r.rev };
  for (const k of ks) {
    if (r[k] !== undefined) out[k] = clone(r[k]);
  }
  return out;
}

function hexId(prefix, rand) {
  const fn = typeof rand === 'function' ? rand : () => 0.5;
  let v = Math.floor(Number(fn()) * 0x1000000);
  if (!Number.isFinite(v)) v = 0;
  v = Math.min(0xffffff, Math.max(0, v));
  return prefix + v.toString(16).padStart(6, '0');
}

export function newObjectId(rand) {
  return hexId('o-', rand);
}

export function newAnchorId(rand) {
  return hexId('a-', rand);
}
