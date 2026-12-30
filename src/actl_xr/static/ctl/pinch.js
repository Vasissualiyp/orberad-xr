import { groupNear, objPosOf } from './aim.js';
import { setGhostLocal } from './drop.js';
import { handPose, posesOf } from './facing.js';
import { feed } from './fx.js';
import { endAlyx } from './gravity.js';
import { ctrlOf, hap, haptic, holdBody, holdBodyQuiet, jitBegin, legacyGrab } from './hold.js';
import { startNear, swimEnd, swimJoin } from './near.js';
import { beginPanelGrab, panelPose } from './panelgrab.js';
import { bodyOf, isPulled, layoutOp, pulledRaw, redrawNow } from './save.js';
import { endPanelResize } from './size.js';
import { dist3 } from './start.js';
import { localHead } from './view.js';
import { clampScale } from '../fleet/layout.js';
import * as xrspace from '../fleet/space.js';
import * as xrgrab from '../grab/grab.js';
import * as xrimmerse from '../grab/immerse.js';
import * as xrscale from '../grab/scale.js';
import * as xrswim from '../grab/swim.js';
import { facing, place as logicPlace } from '../math/geom.js';
import * as xrnear from '../math/near.js';

function groupAt(ctl, pos) {
  const list = ctl.scene.bodies
    ? ctl.scene.bodies.list().filter((b) => b.kind === 'group' && !b.fade)
    : [];
  let best = null;
  // inside, on the glass or within the grab buffer outside it, with the drawn (scaled) radius
  for (const b of list) {
    const d = dist3(pos, b.pos);
    if (xrnear.inSphereReach(pos, b.pos, b.r) && (!best || Math.abs(d - b.r) < best.d))
      best = { id: b.id, d: Math.abs(d - b.r) };
  }
  return best ? best.id : null;
}

export function maybePinch(ctl, hand, hp) {
  if (ctl.isoMode !== 'none') return false;
  const others = ctl.xrControllers.filter(
    (c) => c.hand !== hand && (c.squeezing || ctl.nearGrabs[c.hand]) && c.pose,
  );
  if (!others.length || ctl.pinchSt) return false;
  const other = others[0];
  const held = ctl.nearGrabs[other.hand];
  const dragged = ctl.inputSt.drag && ctl.inputSt.drag[other.hand];
  const gid =
    (held && held.kind === 'group' ? held.id : null) ||
    (dragged && dragged.kind === 'group' ? dragged.id : null) ||
    groupAt(ctl, hp.pos) ||
    groupAt(ctl, other.pose.pos);
  if (!gid) return false;
  const b = bodyOf(ctl, 'group', gid);
  if (!b) return false;
  if (held) delete ctl.nearGrabs[other.hand];
  swimEnd(ctl); // the zoom takes the sphere from the swim
  if (dragged) feed(ctl, { t: 'cancel', hand: other.hand });
  if (ctl.alyxHolds[other.hand]) endAlyx(ctl, other.hand, true);
  (delete ctl.objTraces[other.hand], delete ctl.handTraces[other.hand]);
  delete ctl.jit[other.hand];
  setGhostLocal(ctl, other.hand, null, null);
  // from here the whole sphere turns as one body (no layer keeps the one-hand carry's lag velocity, none gains one)
  if (ctl.scene.bodies) ctl.scene.bodies.spin(gid, { dq: [0, 0, 0, 1], rigid: true });
  // a sphere both scales and turns freely in 3D with the two hands (the arc of the line between them + their twist).
  // the solve begins in the next frame (pinchBegin), from the sphere as it is then and both hands' poses of that frame,
  // each from one fixed source; grab.legacy 1 keeps the older begin here with the hands' mixed-source poses
  // the hands are ordered by IDENTITY (left, right), never by which grip came first or where they are: the line
  // right - left turns through half a revolution when the arms cross and the sphere follows it continuously
  const lf = other.hand === 'left' || hand === 'right' ? [other.pose, hp] : [hp, other.pose];
  ctl.pinchSt = {
    gid,
    hands: other.hand === 'left' || hand === 'right' ? [other.hand, hand] : [hand, other.hand],
    st: legacyGrab(ctl)
      ? xrscale.beginRot(b.s, b.pos, lf[0].pos, lf[1].pos, lf[0].rot, lf[1].rot)
      : null,
    q: [0, 0, 0, 1],
    two: null,
    held: 0,
  };
  ctl.dlog.add('near', 'pinch ' + gid + ' from x' + b.s.toFixed(2));
  hap(ctl, 'grab2', hand);
  hap(ctl, 'grab2', other.hand);
  return true;
}

// (re)begin the two-hand solve from the sphere as it is now and these poses: nothing moves in this frame
function pinchBegin(ctl, two) {
  const b = bodyOf(ctl, 'group', ctl.pinchSt.gid);
  if (!b) return false;
  const [A, B] = two.poses;
  ctl.pinchSt.two = { src: two.src, last: two.last, bad: 0 };
  ctl.pinchSt.st = xrscale.beginRot(b.s, b.pos, A.pos, B.pos, A.rot, B.rot);
  ctl.pinchSt.q = [0, 0, 0, 1];
  return true;
}

function pinchPoses(ctl) {
  const a = ctrlOf(ctl, ctl.pinchSt.hands[0]),
    b = ctrlOf(ctl, ctl.pinchSt.hands[1]);
  if (!a || !b) return null;
  if (legacyGrab(ctl)) return a.pose && b.pose ? [a.pose, b.pose] : null;
  const ps = [posesOf(ctl, a), posesOf(ctl, b)];
  if (!ctl.pinchSt.two) {
    const two = xrgrab.twoBegin(ps);
    if (two) pinchBegin(ctl, two);
    return null;
  }
  const r = xrgrab.twoFollow(ctl.pinchSt.two, ps);
  ctl.pinchSt.two = r.st;
  if (r.why !== 'ok') {
    ctl.pinchSt.held++;
    if (r.why === 'rebase') {
      ctl.dlog.add('near', 'pinch ' + ctl.pinchSt.gid + ' rebase (' + ctl.pinchSt.held + ' held)');
      pinchBegin(ctl, { ...r.st, poses: r.poses });
    } else if (r.st.bad === 1)
      ctl.dlog.add('near', 'pinch ' + ctl.pinchSt.gid + ' ' + r.why + ' (held)');
    return null;
  }
  return r.poses;
}

export function pinchTick(ctl) {
  if (!ctl.pinchSt) return;
  const ps = pinchPoses(ctl);
  if (!ps || !ctl.pinchSt.st) return; // a dropout or a jump holds the sphere where it is (no turn, no move)
  const [pa, pb] = ps;
  const res = xrscale.twoHandRotScale(ctl.pinchSt.st, pa.pos, pb.pos, pa.rot, pb.rot);
  // the glass turns with the hands, so both grabbed points stay at them; the insides turn WITH it
  // (rigid: no lag, no spin velocity injected)
  const dq = xrscale.rotDelta(ctl.pinchSt.q, res.q);
  if (Math.abs(dq[3]) < 1 - 1e-12 && ctl.scene.bodies)
    ctl.scene.bodies.spin(ctl.pinchSt.gid, legacyGrab(ctl) ? { dq } : { dq, rigid: true });
  ctl.pinchSt.q = res.q;
  if (res.limit !== ctl.pinchSt.limit) {
    if (res.limit) {
      hap(ctl, 'limit', ctl.pinchSt.hands[0]);
      hap(ctl, 'limit', ctl.pinchSt.hands[1]);
    }
    ctl.pinchSt.limit = res.limit;
  }
  ctl.pinchSt.last = res;
  try {
    ctl.scene.bodies.pinch(ctl.pinchSt.gid, res.scale, res.centre);
  } catch {
    /* ignore */
  }
}

const imSaved = (ctl, gid) => {
  const pl = isPulled(ctl, gid)
    ? pulledRaw(ctl)[gid]
    : ctl.layout && ctl.layout.groups
      ? ctl.layout.groups[gid]
      : null;
  return pl && pl.immerse ? pl.immerse : null;
};

// the sphere the head is inside (drawn >= IMM.immR), else null
export function immInside(ctl) {
  if (!ctl.scene.bodies) return null;
  const hd = localHead(ctl).pos;
  for (const b of ctl.scene.bodies.list()) {
    if (b.kind !== 'group' || b.fade) continue;
    if (b.r >= xrimmerse.IMM.immR && dist3(hd, b.pos) < b.r) return b.id;
  }
  return null;
}

// what the grip is on, as a key: 'in:ID' (empty inside an expanded sphere: walks, a double shrinks), 'g:ID' (a sphere in the user
// space the hand or ray is on: a double expands / shrinks it), else null (an agent, a project, a panel, a far sphere ...)
function immKey(ctl, ctrl) {
  if (ctl.ro || ctl.imAnim || ctl.pinchSt) return null;
  const nt = ctl.nearTargets[ctrl.hand];
  const t = nt && nt.kind !== 'panel' ? nt : ctl.grabTs[ctrl.hand] || null; // what the hand touches wins, as for the grip (input/rules.js grabTarget)
  const inside = immInside(ctl);
  if (inside && (!t || (t.kind === 'group' && t.id === inside))) return 'in:' + inside;
  if (t && t.kind === 'group' && bodyOf(ctl, 'group', t.id) && groupNear(ctl, t.id))
    return 'g:' + t.id;
  return null;
}

export function immGate(ctl, ctrl, rest) {
  // in a room mode (or an alignment wizard) the fleet is hidden: no double grip, no walk and no swim inside a
  // hidden sphere (the grip goes to the room tools / the plain input)
  if (ctl.isoMode !== 'none') return false;
  const hand = ctrl.hand,
    st = ctl.imTaps[hand] || (ctl.imTaps[hand] = xrimmerse.tapCreate());
  // the second grip on the empty inside of a sphere that is being swum: two grips together with still hands zoom (the
  // pinch below, unchanged), anything else is another stroke
  if (xrswim.SWIM.on && ctl.swim && !ctl.ro) {
    const key0 = immKey(ctl, ctrl),
      other = ctl.xrControllers.find((c) => c.hand !== hand);
    if (
      key0 &&
      key0.startsWith('in:') &&
      key0.slice(3) === ctl.swim.gid &&
      other &&
      ctl.swim.st.hands[other.hand]
    ) {
      const now = Date.now(),
        firstAt = ctl.swim.pressAt[other.hand] || 0;
      const speeds = [hand, other.hand].map((h) => {
        const v = xrnear.fitVelocity(ctl.samples[h] || []);
        return Math.hypot(v[0], v[1], v[2]);
      });
      st.last = null;
      st.pend = null;
      delete ctl.imPend[hand];
      if (xrswim.secondGrip({ firstAt, now, speeds }) === 'stroke') {
        swimJoin(ctl, ctrl, ctl.swim.gid);
        return true;
      }
      ctl.dlog.add(
        'space',
        'swim ' + ctl.swim.gid + ' zoom (simultaneous ' + (now - firstAt) + ' ms)',
      );
      return false;
    }
  }
  // the other hand is on something (a two-hand scale or turn): no double press, the grips go straight to the grab
  if (
    ctl.xrControllers.some(
      (c) => c.hand !== hand && (c.squeezing || ctl.nearGrabs[c.hand] || c.pinchGrab),
    )
  ) {
    st.last = null;
    st.pend = null;
    return false;
  }
  const key = immKey(ctl, ctrl);
  const hp = ctrl.pose || handPose(ctl, ctrl);
  const r = xrimmerse.tapPress(st, { key, pos: hp ? hp.pos : null, now: Date.now() });
  if (r.act === 'toggle') {
    delete ctl.imPend[hand];
    ctl.dlog.add('space', 'double grip ' + hand + ' on ' + key);
    immToggle(ctl, ctrl, key);
    return true;
  }
  if (r.act !== 'pend') return false;
  const gid = key.slice(key.indexOf(':') + 1),
    nt = ctl.nearTargets[hand];
  // a hand on the sphere (or inside it) grabs AT ONCE, exactly as before (the carry and the throw keep their feel); a short still press
  // is undone at its release (immRelease -> endNear). Only a ray-only press on a sphere in the user space waits (its drag starts after
  // a move or pendMs: a ray drag never throws).
  if (!(key.startsWith('in:') || (nt && nt.kind === 'group' && nt.id === gid))) {
    ctl.imPend[hand] = { ctrl, key, rest };
    return true;
  }
  if (key.startsWith('in:')) {
    if (xrswim.SWIM.on && swimJoin(ctl, ctrl, gid)) {
      const g0 = ctl.nearGrabs[hand],
        b0 = bodyOf(ctl, 'group', gid);
      if (g0 && b0) ((g0.tap = { st }), (g0.q0 = b0.q ? b0.q.map((q) => q.slice()) : null));
      return true;
    }
    ctl.nearTargets[hand] = { kind: 'group', id: gid, walk: true };
  }
  rest();
  const g = ctl.nearGrabs[hand],
    b = bodyOf(ctl, 'group', gid);
  if (g && g.kind === 'group' && g.id === gid && b) {
    g.tap = { st };
    g.q0 = b.q ? b.q.map((q) => q.slice()) : null;
  } else st.pend = null; // the press went elsewhere (a pinch ...): not a tap
  return true;
}

export function immRelease(ctl, ctrl) {
  const hand = ctrl.hand,
    st = ctl.imTaps[hand];
  if (!st) return false;
  const g = ctl.nearGrabs[hand],
    direct = !!(g && g.tap && g.tap.st === st);
  const r = xrimmerse.tapRelease(st, {
    now: Date.now(),
    still: direct ? dist3(g.to, g.from) <= xrimmerse.IMM.stillM : true,
  });
  delete ctl.imPend[hand];
  if (r.consumed) return true;
  if (r.tap) {
    if (direct) {
      g.tapUndo = true;
      return false;
    }
    return true;
  }
  return false;
}

export function immTick(ctl, now) {
  for (const hand of Object.keys(ctl.imPend)) {
    const p = ctl.imPend[hand],
      st = ctl.imTaps[hand];
    if (!p || !st || !p.ctrl.squeezing) {
      delete ctl.imPend[hand];
      continue;
    }
    const hp = p.ctrl.pose || handPose(ctl, p.ctrl);
    if (xrimmerse.tapFrame(st, { pos: hp ? hp.pos : null, now }) !== 'begin') continue;
    delete ctl.imPend[hand];
    if (p.key && p.key.startsWith('in:')) {
      const gid = p.key.slice(3);
      if (xrswim.SWIM.on && swimJoin(ctl, p.ctrl, gid)) {
        ctl.dlog.add('space', 'swim ' + gid);
        continue;
      }
      ctl.nearTargets[hand] = { kind: 'group', id: gid, walk: true }; // grip-drag locomotion: the sphere's frame follows the hand
      if (startNear(ctl, p.ctrl)) {
        ctl.dlog.add('space', 'walk ' + gid);
        continue;
      }
    }
    p.rest();
  }
  if (ctl.imAnim) immStep(ctl, now);
}

function immToggle(ctl, ctrl, key) {
  const gid = key.slice(key.indexOf(':') + 1);
  const b = bodyOf(ctl, 'group', gid);
  const gm = ctl.model && ctl.model.groups ? ctl.model.groups.find((x) => x.id === gid) : null;
  if (!b || !gm || ctl.imAnim || ctl.ro) return false;
  swimEnd(ctl);
  const hp = ctrl.pose || handPose(ctl, ctrl);
  const head = localHead(ctl);
  const dir = xrimmerse.isExpanded(b.r, b.s) ? 'shrink' : 'expand';
  const q = b.q && b.q[0] ? b.q[0].slice() : [0, 0, 0, 1];
  const a = xrimmerse.begin({
    dir,
    scale: b.s,
    r: b.r,
    centre: b.pos.slice(),
    q,
    head: head.pos.slice(),
    headYaw: head.yaw,
    entry: hp ? hp.pos.slice() : head.pos.slice(),
    saved: imSaved(ctl, gid),
    now: Date.now(),
  });
  ctl.imAnim = { a, gid, pulled: isPulled(ctl, gid) };
  try {
    ctl.scene.bodies.pinch(gid, a.S0, b.pos);
  } catch {
    /* ignore */
  }
  haptic(ctl, ctrl.hand, 0.5, 30);
  ctl.dlog.add(
    'space',
    'immerse ' + dir + ' ' + gid + ' x' + a.S0.toFixed(2) + ' -> x' + a.S1.toFixed(2),
  );
  return true;
}

function immStep(ctl, now) {
  const m = ctl.imAnim;
  if (!m) return;
  const f = xrimmerse.frame(m.a, now);
  try {
    if (f.dq) ctl.scene.bodies.spin(m.gid, { dq: f.dq, rigid: true, quiet: true }); // the ease's turn excites nothing
    ctl.scene.bodies.pinch(m.gid, f.s, f.centre);
  } catch {
    /* ignore */
  }
  if (!f.done) return;
  ctl.imAnim = null;
  try {
    ctl.scene.bodies.pinch(m.gid, null);
  } catch {
    /* ignore */
  }
  const gm = ctl.model && ctl.model.groups ? ctl.model.groups.find((x) => x.id === m.gid) : null;
  const keepRot = gm && gm.place && Array.isArray(gm.place.rot) ? gm.place.rot.slice(0, 4) : null;
  const pl = logicPlace(f.centre, keepRot || facing(f.centre, [0, xrspace.SPACE.eye, 0]));
  pl.scale = clampScale(f.s);
  const im = xrimmerse.finish(m.a, imSaved(ctl, m.gid));
  if (im) pl.immerse = im;
  ctl.snapOnce.add(m.gid);
  layoutOp(
    ctl,
    m.pulled ? { op: 'pull', ref: m.gid, place: pl } : { op: 'place-group', gid: m.gid, place: pl },
  );
  ctl.dlog.add('space', 'immerse ' + m.a.dir + ' done ' + m.gid + ' x' + pl.scale);
}

// `handOver`: the other hand carries the sphere on (no snap to the saved place, the body stays where it is)
export function endPinch(ctl, handOver = false) {
  const p = ctl.pinchSt;
  ctl.pinchSt = null;
  if (!p) return;
  const res = p.last;
  try {
    ctl.scene.bodies.pinch(p.gid, null);
  } catch {
    /* ignore */
  }
  if (!res) return;
  // the scale stays where the hands left it (no inertia): saved with the sphere's place, or with its workspace entry when it is a
  // pulled one; the eye may be inside it (clampFree `inside`)
  if (isPulled(ctl, p.gid)) {
    const pl = logicPlace(res.centre, [0, 0, 0, 1]);
    pl.scale = clampScale(res.scale);
    layoutOp(ctl, { op: 'pull', ref: p.gid, place: pl });
    ctl.dlog.add('near', 'pinch ' + p.gid + ' (pulled) to x' + pl.scale);
    return;
  }
  // the place keeps its facing (a new facing turns the agents' arrangement about the centre: the sphere "moved" at
  // the release); the pinch's turn lives in the glass's own orientation. grab.legacy 1: the older re-facing and snap
  const gm = ctl.model && ctl.model.groups ? ctl.model.groups.find((x) => x.id === p.gid) : null;
  const keepRot =
    !legacyGrab(ctl) && gm && gm.place && Array.isArray(gm.place.rot)
      ? gm.place.rot.slice(0, 4)
      : null;
  const pl = logicPlace(res.centre, keepRot || facing(res.centre, [0, xrspace.SPACE.eye, 0]));
  pl.scale = clampScale(res.scale);
  if (!handOver || legacyGrab(ctl)) ctl.snapOnce.add(p.gid);
  layoutOp(ctl, { op: 'place-group', gid: p.gid, place: pl });
  ctl.dlog.add('near', 'pinch ' + p.gid + ' to x' + pl.scale);
}

// two grips on one object, one lets go: the remaining hand CARRIES it on (a one-hand near grab from where the object
// is now, keeping its offset and turn from that hand: no jump); its own release then ends the move as usual (a sphere flies free)
function carryOn(ctl, hand, kind, id, point = null, opts = null) {
  const c = ctrlOf(ctl, hand);
  if (!c || !(c.squeezing || c.pinchGrab) || ctl.ro) return false;
  const hp = c.pose || handPose(ctl, c);
  const pos = objPosOf(ctl, kind, id);
  if (!hp || !pos) return false;
  if (kind === 'panel') {
    // the remaining hand keeps its grab point (the marker of the resize, on the panel as it is now): continuous
    const pose = panelPose(ctl, id);
    if (!pose || !beginPanelGrab(ctl, hand, id, Array.isArray(point) ? point : null)) return false;
    ctl.nearGrabs[hand] = {
      kind: 'panel',
      id,
      from: pose.pos.slice(),
      to: pose.pos.slice(),
      lastRot: hp.rot.slice(),
      carry: true,
      w0: pose.width,
    };
    hap(ctl, 'grab', hand);
    ctl.dlog.add('near', 'carry panel ' + id + ' with the ' + hand + ' hand (the other let go)');
    return true;
  }
  const g = {
    kind,
    id,
    off: xrnear.grabOffset(hp, { pos }),
    grab: legacyGrab(ctl) ? null : xrgrab.grabBegin(xrgrab.pickPose(posesOf(ctl, c)), pos),
    from: pos.slice(),
    to: pos.slice(),
    lastRot: hp.rot.slice(),
    carry: true,
  };
  if (opts && opts.grace) g.grace = xrgrab.graceBegin(Date.now());
  // after a two-hand gesture the carry-on's grab (position and orientation) is taken in the next frame from that
  // frame's pose (an event's pose can be a frame old), and the sphere turns as one body (rigid spin, nothing spinning at release)
  if (opts && opts.twoHand && !legacyGrab(ctl)) {
    g.rebegin = true;
    g.rigid = true;
  }
  ctl.nearGrabs[hand] = g;
  if (kind === 'group' && bodyOf(ctl, 'group', id)) {
    if (g.grace) holdBodyQuiet(ctl, kind, id, pos);
    else {
      jitBegin(ctl, hand, c, 'group', id);
      holdBody(ctl, hand, 'group', id, pos);
    }
  } else if (kind !== 'panel') setGhostLocal(ctl, hand, { kind, id }, pos); // a panel: the real window moves
  ctl.hx.grab(hand, kind);
  ctl.dlog.add(
    'near',
    'carry ' + kind + ' ' + id + ' with the ' + hand + ' hand (the other let go)',
  );
  return true;
}

// a grip (or a hand's pinch) let go during a two-hand gesture: end it (saved) and hand the object to the other hand
export function endTwoHand(ctl, hand) {
  if (ctl.panelRs && ctl.panelRs.hands.includes(hand)) {
    const r = ctl.panelRs,
      other = r.hands.find((h) => h !== hand);
    const gp = r.last && Array.isArray(r.last.grab) ? r.last.grab[r.hands.indexOf(other)] : null;
    endPanelResize(ctl);
    carryOn(ctl, other, 'panel', r.id, gp);
    return true;
  }
  if (ctl.pinchSt && ctl.pinchSt.hands.includes(hand)) {
    const p = ctl.pinchSt,
      other = p.hands.find((h) => h !== hand);
    endPinch(ctl, true);
    // the carry-on stays rigid (no spin lag, no spin at its release) and begins in the frame
    if (!carryOn(ctl, other, 'group', p.gid, null, { grace: true, twoHand: true })) {
      ctl.snapOnce.add(p.gid);
      redrawNow(ctl);
    }
    return true;
  }
  return false;
}
