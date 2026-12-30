import { isKnownKind, kindEntry } from '../kinds/kinds.js';
import * as roomHand from './hand.js';
import { IDENTITY, apply, applyRot, invert } from './room.js';
import { fit } from '../ui/audit.js';
import { createPanel } from '../ui/panel.js';
import * as T from '../ui/theme.js';
import { page } from '../ui/ui.js';

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

const cloneT = (T) =>
  T ? { q: (T.q || [0, 0, 0, 1]).slice(0, 4), t: (T.t || [0, 0, 0]).slice(0, 3) } : null;

const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
};

function atHead(head, yawDeg, dist, dy) {
  const pos = Array.isArray(head && head.pos) && head.pos.length === 3 ? head.pos : [0, 1.6, 0];
  const yaw = (Number(head && head.yaw) || 0) + (yawDeg * Math.PI) / 180;
  const p = [pos[0] - Math.sin(yaw) * dist, pos[1] + dy, pos[2] - Math.cos(yaw) * dist];
  const dx = pos[0] - p[0],
    dz = pos[2] - p[2];
  const rot =
    Math.abs(dx) < 1e-12 && Math.abs(dz) < 1e-12
      ? [0, 0, 0, 1]
      : [0, Math.sin(Math.atan2(dx, dz) / 2), 0, Math.cos(Math.atan2(dx, dz) / 2)];
  return { pos: p, rot, space: 'local-floor' };
}

// the hint panel "Room not aligned" (0.6 x 0.16 m, kind 'hint'): the title and one button row, laid out by the ui kit
const H_HINT = Math.round((T.LW * 0.16) / 0.6);

export function hintSpec({ ro = false, measure } = {}) {
  const buttons = [];
  if (!ro) buttons.push({ id: 'hint-hand', label: 'Align by hand', style: 'primary' });
  buttons.push({ id: 'hint-points', label: 'Align with points', style: 'plain' });
  buttons.push({ id: 'hint-dismiss', label: 'Dismiss', style: 'plain' });
  return page({
    kind: 'hint',
    H: H_HINT,
    title: 'Room not aligned',
    sections: [],
    footer: { buttons },
    measure,
  }).spec;
}

export const FIT_CASES = [false, true].map((ro) => ({
  id: 'hint-' + (ro ? 'read-only' : 'full'),
  kind: 'hint',
  check: (measure) => {
    const spec = hintSpec({ ro, measure });
    return fit(spec, { H: H_HINT, kind: 'hint', measure });
  },
}));

export function attachHand(host) {
  const h = host || {};
  const isRo = () => (typeof h.ro === 'function' ? !!h.ro() : !!h.ro);
  const call = (fn, ...args) => {
    try {
      if (typeof fn === 'function') return fn(...args);
    } catch {
      /* never break */
    }
    return undefined;
  };
  const toast = (text) => call(h.toast, text);
  const log = (text) => call(h.log, text);

  let disposed = false;
  let active = false;
  let entryT = null; // room frame at entry (null = unaligned)
  let workT = cloneT(IDENTITY);
  let working = new Map(); // id -> {id, pos, rot, orig: {pos, rot}}
  let grabs = new Map(); // hand -> {type: 'frame'|'object', ...}
  let frameState = null; // {hands: [hand], st}
  let lastGrips = new Map(); // hand -> {pos, q, hand}
  let hintShown = false;
  let hintPanel = null;
  let hintVisible = false;
  let hintTimer = null;
  let hintObj = null;
  let hintPlace = null;

  const startT = () => cloneT(entryT || IDENTITY);
  const radiusOf = (kind) => {
    const r = call(h.radiusOf, kind);
    const n = Number(r);
    return Number.isFinite(n) && n > 0 ? n : 0.1;
  };
  const boxOf = (o) => {
    const b = call(h.boundsOf, o);
    return b && Array.isArray(b.min) && Array.isArray(b.max) ? b : null;
  };
  function rawObjects() {
    const list = call(h.objects);
    return Array.isArray(list) ? list : [];
  }
  function workObjects() {
    return viewObjects(rawObjects());
  }
  function currentGrip(hand) {
    const list = call(h.controllers);
    let got = null;
    if (Array.isArray(list)) {
      for (const c of list) {
        if (!c || (c.hand || 'mouse') !== hand) continue;
        const gp = c.gripPose;
        if (gp && Array.isArray(gp.pos) && gp.pos.length >= 3) {
          got = {
            hand,
            pos: gp.pos.slice(0, 3).map(Number),
            q:
              Array.isArray(gp.rot) && gp.rot.length >= 4
                ? gp.rot.slice(0, 4).map(Number)
                : [0, 0, 0, 1],
          };
        }
      }
    }
    if (got) lastGrips.set(hand, got);
    return got || lastGrips.get(hand) || null;
  }
  function gripsForHands(hands) {
    const out = [];
    for (const hand of hands) {
      const g = currentGrip(hand);
      if (!g) return null;
      out.push({ hand, pos: g.pos.slice(), q: g.q.slice() });
    }
    return out;
  }
  function samePos(a, b) {
    return dist3(a, b) <= roomHand.HAND.eps;
  }
  function samePose(orig, pos, rot) {
    if (!samePos(orig.pos, pos)) return false;
    const dy = Math.abs(roomHand.yawOfQuat(rot) - roomHand.yawOfQuat(orig.rot));
    const wrapped = Math.abs(Math.atan2(Math.sin(dy), Math.cos(dy)));
    return wrapped <= roomHand.HAND.eps;
  }
  function movedT(T0, T1) {
    const d = roomHand.delta(T0, T1);
    return d.cm > roomHand.HAND.eps * 100 || d.deg > (roomHand.HAND.eps * 180) / Math.PI;
  }
  function setWorkingPose(id, refPose) {
    const inv = invert(workT);
    const pos = apply(inv, refPose.pos);
    const rot = applyRot(inv, refPose.rot || [0, 0, 0, 1]);
    const prev = working.get(id);
    const orig = prev ? prev.orig : null;
    const next = { id, pos, rot, orig: orig || { pos: pos.slice(), rot: rot.slice() } };
    let changed = true;
    if (prev && samePos(prev.pos, pos) && samePose({ pos: prev.pos, rot: prev.rot }, pos, rot))
      changed = false;
    working.set(id, next);
    return changed;
  }
  function markMoved(id) {
    let raw = null;
    for (const o of rawObjects())
      if (o && o.id === id) {
        raw = o;
        break;
      }
    if (!raw) return false;
    const prev = working.get(id);
    const orig = prev
      ? prev.orig
      : {
          pos: Array.isArray(raw.pos) ? raw.pos.slice(0, 3).map(Number) : [0, 0, 0],
          rot:
            Array.isArray(raw.rot) && raw.rot.length >= 4
              ? raw.rot.slice(0, 4).map(Number)
              : [0, 0, 0, 1],
        };
    const pos = Array.isArray(raw.pos) ? raw.pos.slice(0, 3).map(Number) : [0, 0, 0];
    const rot =
      Array.isArray(raw.rot) && raw.rot.length >= 4
        ? raw.rot.slice(0, 4).map(Number)
        : [0, 0, 0, 1];
    working.set(id, { id, pos, rot, orig });
    return true;
  }
  function updateObjectGrab(hand, grab) {
    const grip = currentGrip(hand);
    const ray = call(h.rayForHand, hand) || grab.lastRay || null;
    if (grip) grab.lastGrip = { pos: grip.pos.slice(), q: grip.q.slice() };
    if (ray) grab.lastRay = { origin: ray.origin.slice(0, 3), dir: ray.dir.slice(0, 3) };
    const g = grip ? { pos: grip.pos, q: grip.q } : grab.lastGrip;
    const r = ray || grab.lastRay;
    const ref = roomHand.objMove(grab.st, g, r);
    if (!ref) return false;
    return setWorkingPose(grab.id, ref);
  }

  function start() {
    if (disposed || isRo()) return false;
    if (active) return true;
    entryT = cloneT(call(h.getT));
    workT = startT();
    working = new Map();
    grabs = new Map();
    frameState = null;
    active = true;
    hideHint();
    call(h.setT, cloneT(workT));
    call(h.redraw);
    log('hand start');
    return true;
  }
  function leave() {
    active = false;
    working = new Map();
    grabs = new Map();
    frameState = null;
    lastGrips = new Map();
  }
  function done() {
    if (!active) return false;
    // fold any grab still held into its working pose
    for (const [hand, grab] of [...grabs]) {
      if (grab.type === 'object') updateObjectGrab(hand, grab);
    }
    const moves = [];
    for (const m of working.values()) {
      if (!samePose(m.orig, m.pos, m.rot))
        moves.push({ id: m.id, pos: m.pos.slice(), rot: m.rot.slice() });
    }
    const base = cloneT(entryT);
    const frame = movedT(startT(), workT) ? { T: cloneT(workT) } : null;
    leave();
    call(h.commit, { moves, frame, base });
    if (!frame) call(h.setT, cloneT(entryT));
    call(h.redraw);
    log('hand done ' + moves.length + (frame ? ' frame' : ''));
    return true;
  }
  function cancel() {
    if (!active) return false;
    leave();
    call(h.setT, cloneT(entryT));
    call(h.redraw);
    log('hand cancel');
    return true;
  }
  function reset() {
    if (!active) return false;
    working = new Map();
    grabs = new Map();
    frameState = null;
    lastGrips = new Map();
    workT = startT();
    call(h.setT, cloneT(workT));
    call(h.redraw);
    log('hand reset');
    return true;
  }

  // a grip inside an object that is as big as the room was always "inside" it, so every Align-by-hand grip there carried that
  // object instead of the room frame: a room kind says which of its objects are never hand-align targets (alignSkip)
  const skipAlign = (o) => {
    if (o && !isKnownKind(o.kind)) return true; // not shown without its plugin, so not grabbed
    const e = o && kindEntry(o.kind);
    try {
      const got = e && typeof e.alignSkip === 'function' && e.alignSkip(o);
      if (typeof got?.then !== 'function') return !!got;
      got.then(undefined, () => {}); // an async answer is none
      return false;
    } catch {
      return false;
    }
  };
  function findTarget(grip, ray) {
    const objs = workObjects().filter((o) => !skipAlign(o));
    if (grip) {
      let best = null;
      for (const o of objs) {
        if (!o || !Array.isArray(o.pos) || o.pos.length < 3) continue;
        const rp = apply(workT, o.pos);
        const box = boxOf(o);
        const d = box
          ? roomHand.boxDist(grip.pos, rp, applyRot(workT, o.rot || [0, 0, 0, 1]), box)
          : dist3(grip.pos, rp);
        if (d <= roomHand.HAND.nearM + (box ? 0 : radiusOf(o.kind)) + 1e-12) {
          if (!best || d < best.d) best = { d, obj: o, mode: 'near' };
        }
      }
      if (best) return best;
    }
    if (ray) {
      const hit = call(h.pickAny, ray);
      if (
        hit &&
        hit.id &&
        Number.isFinite(Number(hit.dist)) &&
        Number(hit.dist) <= roomHand.HAND.farMaxM
      ) {
        const obj = objs.find((o) => o && o.id === hit.id);
        if (obj) return { obj, mode: 'far', hit };
      }
    }
    return null;
  }
  function startObjectGrab(hand, target, grip, ray) {
    const o = target.obj;
    markMoved(o.id);
    const refPos = apply(workT, o.pos);
    const refRot = applyRot(workT, o.rot || [0, 0, 0, 1]);
    const st = roomHand.objBegin(
      { pos: refPos, rot: refRot, r: radiusOf(o.kind), box: boxOf(o) },
      grip,
      ray,
      target.mode === 'far' ? target.hit.dist : null,
    );
    const grab = {
      type: 'object',
      id: o.id,
      st,
      lastGrip: grip ? { pos: grip.pos.slice(), q: grip.q.slice() } : null,
      lastRay: ray ? { origin: ray.origin.slice(0, 3), dir: ray.dir.slice(0, 3) } : null,
    };
    grabs.set(hand, grab);
    updateObjectGrab(hand, grab);
    call(h.redraw);
    log('hand grab object ' + o.id + ' ' + st.mode);
    return true;
  }
  function startFrameGrab(hand, grip) {
    const hands = [hand];
    const grips = [{ hand, pos: grip.pos.slice(), q: grip.q.slice() }];
    grabs.set(hand, { type: 'frame' });
    frameState = { hands, st: roomHand.frameBegin(workT, grips) };
    log('hand grab frame ' + hand);
    return true;
  }
  function joinFrameGrab(hand, grip) {
    if (!frameState || frameState.hands.length >= 2 || frameState.hands.includes(hand))
      return false;
    const hands = frameState.hands.concat([hand]);
    const grips = gripsForHands(hands);
    if (!grips) return false;
    grabs.set(hand, { type: 'frame' });
    frameState.hands = hands;
    frameState.st = roomHand.frameBegin(workT, grips);
    log('hand frame second grip ' + hand);
    return true;
  }

  function onInput(ev, ray, blocked) {
    if (!active || disposed) return false;
    if (!ev || typeof ev !== 'object') return false;
    const t = ev.t;
    if (t !== 'squeezestart' && t !== 'squeezeend') return false;
    const hand = ev.hand || 'mouse';
    if (t === 'squeezestart') {
      if (blocked) return false;
      if (grabs.has(hand)) return false;
      const grip = currentGrip(hand);
      const r = ray || call(h.rayForHand, hand) || null;
      const target = findTarget(grip, r);
      const hasFrame = [...grabs.values()].some((g) => g && g.type === 'frame');
      const hasObject = [...grabs.values()].some((g) => g && g.type === 'object');
      if (hasFrame) {
        // only an empty-space grip joins a frame grab; an object grip is ignored (no frame + object grabs together)
        if (target) return false;
        if (!grip || !frameState) return false;
        return joinFrameGrab(hand, grip);
      }
      if (hasObject) {
        // an object grab and a frame grab are never mixed; a second hand may take its own object
        if (!target) return false;
        return startObjectGrab(hand, target, grip, r);
      }
      if (target) return startObjectGrab(hand, target, grip, r);
      if (!grip) return false;
      return startFrameGrab(hand, grip);
    }
    // squeezeend
    const grab = grabs.get(hand);
    if (!grab) return false;
    if (grab.type === 'object') {
      updateObjectGrab(hand, grab);
      grabs.delete(hand);
      call(h.redraw);
      log('hand release object ' + grab.id);
      return true;
    }
    grabs.delete(hand);
    if (frameState) {
      frameState.hands = frameState.hands.filter((x) => x !== hand);
      if (frameState.hands.length) {
        const grips = gripsForHands(frameState.hands);
        if (grips) frameState.st = roomHand.frameBegin(workT, grips);
        else frameState = null;
      } else frameState = null;
    }
    call(h.redraw);
    log('hand release frame ' + hand);
    return true;
  }

  function frame(now) {
    if (!active || disposed) return;
    let changed = false;
    // read live grips once
    for (const hand of lastGrips.keys()) currentGrip(hand);
    if (frameState && frameState.hands.length) {
      const grips = gripsForHands(frameState.hands);
      if (grips) {
        const T = roomHand.frameMove(frameState.st, grips);
        if (T && movedT(workT, T)) {
          workT = cloneT(T);
          call(h.setT, cloneT(workT));
          changed = true;
          // object ref poses follow the frame; a held object keeps its room pose (not simultaneous with frame grab)
        }
      }
    }
    for (const [hand, grab] of grabs) {
      if (grab && grab.type === 'object') {
        if (updateObjectGrab(hand, grab)) changed = true;
      }
    }
    if (changed) call(h.redraw);
  }

  function viewObjects(objects) {
    const list = Array.isArray(objects) ? objects : [];
    if (!active) return objects;
    if (!working.size) return list;
    return list.map((o) => {
      if (!o) return o;
      const m = working.get(o.id);
      if (!m) return o;
      return { ...o, pos: m.pos.slice(), rot: m.rot.slice() };
    });
  }
  function info() {
    let moved = 0;
    for (const m of working.values()) if (!samePose(m.orig, m.pos, m.rot)) moved++;
    const d = roomHand.delta(startT(), workT);
    const g = { left: null, right: null, mouse: null };
    for (const [hand, grab] of grabs) {
      if (!grab) continue;
      if (Object.prototype.hasOwnProperty.call(g, hand)) g[hand] = grab.type;
      else g[hand] = grab.type;
    }
    return {
      active,
      moved,
      cm: d.cm,
      deg: d.deg,
      grabs: g,
      unaligned: !entryT,
    };
  }

  // ---- hint panel (once per session) -----------------------------------------------------------------------------
  function buildHint() {
    if (hintObj) return hintObj;
    const scene = h.scene;
    const THREE = scene && scene.THREE;
    if (!scene || !THREE || typeof document === 'undefined') return null;
    try {
      hintPanel = createPanel({ id: 'xr-room-hint', w: 0.6, h: 0.16, THREE, kind: 'hint' });
    } catch {
      hintPanel = null;
      return null;
    }
    hintObj = {
      id: 'xr-room-hint',
      panel: hintPanel,
      kind: 'room',
      closed: false,
      get place() {
        return hintPlace;
      },
      get hidden() {
        return !hintVisible;
      },
      press(button) {
        if (!hintVisible) return false;
        const b = String(button || '');
        if (b === 'hint-hand') {
          if (isRo()) return false;
          hideHint();
          if (start()) {
            call(h.openRoomMenu, 'hand');
            return true;
          }
          return false;
        }
        if (b === 'hint-points') {
          hideHint();
          call(h.startPoints);
          return true;
        }
        if (b === 'hint-dismiss') {
          hideHint();
          return true;
        }
        return false;
      },
      draw() {
        if (!hintPanel || !hintVisible) return;
        try {
          hintPanel.draw(hintSpec({ ro: isRo(), measure: hintPanel.measureFn }));
        } catch {
          /* no canvas */
        }
      },
      dispose() {
        hideHint();
        if (hintPanel) {
          try {
            hintPanel.dispose();
          } catch {
            /* gone */
          }
        }
        hintPanel = null;
      },
    };
    return hintObj;
  }
  function showHint() {
    if (disposed || hintShown) return false;
    hintShown = true;
    const obj = buildHint();
    if (!obj) return false;
    const head = call(h.head) || { pos: [0, 1.6, 0], yaw: 0 };
    hintPlace = atHead(head, 0, 0.8, -0.35);
    try {
      hintPanel.setPlace(hintPlace);
    } catch {
      /* ignore */
    }
    hintVisible = true;
    try {
      if (h.scene && typeof h.scene.addPanel === 'function') h.scene.addPanel(hintPanel);
    } catch {
      /* ignore */
    }
    call(h.registerPanel, hintObj, 'room');
    obj.draw();
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintTimer = null;
      hideHint();
    }, 20000);
    log('hand hint shown');
    return true;
  }
  function hideHint() {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    if (!hintVisible) return false;
    hintVisible = false;
    try {
      if (h.scene && typeof h.scene.removePanel === 'function' && hintPanel)
        h.scene.removePanel('xr-room-hint');
    } catch {
      /* ignore */
    }
    call(h.unregisterPanel, 'xr-room-hint');
    return true;
  }
  function dispose() {
    if (disposed) return;
    active = false;
    hideHint();
    if (hintObj) {
      try {
        hintObj.dispose();
      } catch {
        /* ignore */
      }
    }
    hintObj = null;
    hintPanel = null;
    disposed = true;
  }

  return {
    active: () => active,
    start,
    done,
    cancel,
    reset,
    onInput,
    frame,
    viewObjects,
    info,
    showHint,
    hideHint,
    dispose,
  };
}
