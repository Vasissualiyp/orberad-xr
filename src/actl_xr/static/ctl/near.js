import { objPosOf } from './aim.js';
import { openChatForRef } from './chats.js';
import { handleDrop, setGhostLocal } from './drop.js';
import { handPose, posesOf } from './facing.js';
import { ctrlOf, hap, holdBody, holdBodyQuiet, jitBegin, legacyGrab, releaseBody } from './hold.js';
import { beginPanelGrab, carryPanel, endPanelGrab, panelPose, panelProject } from './panelgrab.js';
import { maybePinch } from './pinch.js';
import { bodyOf } from './save.js';
import { dist3, fin3 } from './start.js';
import { localHead } from './view.js';
import * as xrgrab from '../grab/grab.js';
import * as xrswim from '../grab/swim.js';
import { D } from '../kernel/dims.js';
import { rotBegin, rotFollow } from '../math/geom.js';
import * as xrnear from '../math/near.js';

export function swimJoin(ctl, ctrl, gid) {
  const hand = ctrl.hand,
    b = bodyOf(ctl, 'group', gid),
    pose = xrgrab.pickPose(posesOf(ctl, ctrl));
  if (!b || !pose || ctl.ro || !ctl.scene.bodies || ctl.isoMode !== 'none') return false;
  const now = Date.now();
  if (!ctl.swim || ctl.swim.gid !== gid)
    ctl.swim = { gid, st: xrswim.create(), centre: b.pos.slice(), src: {}, pressAt: {}, wallAt: 0 };
  else if (!xrswim.held(ctl.swim.st)) ctl.swim.centre = b.pos.slice();
  xrswim.press(ctl.swim.st, hand, pose.pos);
  ctl.swim.src[hand] = pose.src;
  ctl.swim.pressAt[hand] = now;
  const hp = ctrl.pose || handPose(ctl, ctrl);
  ctl.nearGrabs[hand] = {
    kind: 'group',
    id: gid,
    walk: true,
    swim: true,
    from: ctl.swim.centre.slice(),
    to: ctl.swim.centre.slice(),
    lastRot: hp ? hp.rot.slice() : [0, 0, 0, 1],
    grab: null,
  };
  holdBodyQuiet(ctl, 'group', gid, ctl.swim.centre);
  hap(ctl, 'grabSphere', hand);
  ctl.dlog.add('space', 'swim ' + gid + ' stroke ' + hand);
  return true;
}

// a pinch, a shrink or the sphere vanishing ends the swim without a release (the next owner of the body takes it)
export function swimEnd(ctl) {
  if (!ctl.swim) return;
  ctl.swim = null;
  try {
    ctl.scene.setVignette(0);
  } catch {
    /* ignore */
  }
}

function swimRest(ctl) {
  const sw = ctl.swim;
  if (!sw) return;
  swimEnd(ctl);
  if (ctl.scene.bodies && bodyOf(ctl, 'group', sw.gid)) {
    ctl.scene.bodies.hold('group', sw.gid, null);
    ctl.scene.bodies.release('group', sw.gid, [0, 0, 0], { near: true });
  }
  ctl.dlog.add('space', 'swim ' + sw.gid + ' rest (saved)');
}

// a stroke hand let go: the other hand strokes on, else the glide (swimTick) or the rest
function swimLetGo(ctl, hand) {
  if (!ctl.swim) return;
  const r = xrswim.release(ctl.swim.st, hand, Date.now());
  delete ctl.swim.src[hand];
  if (xrswim.held(ctl.swim.st) > 0) return;
  if (r.glide) {
    ctl.dlog.add(
      'space',
      'swim ' + ctl.swim.gid + ' glide ' + Math.hypot(r.v[0], r.v[1], r.v[2]).toFixed(2) + ' m/s',
    );
    return;
  }
  swimRest(ctl);
}

export function swimTick(ctl, now, dt) {
  if (!ctl.swim) return;
  const b = bodyOf(ctl, 'group', ctl.swim.gid);
  if (!b || ctl.ro || ctl.imAnim || ctl.pinchSt) {
    swimEnd(ctl);
    return;
  }
  if (ctl.isoMode !== 'none') {
    swimRest(ctl);
    return;
  } // a mode hides the fleet; a glide stops where it is (saved)
  const hands = {};
  for (const h of Object.keys(ctl.swim.st.hands)) {
    const c = ctrlOf(ctl, h),
      pose = c ? xrgrab.pickPose(posesOf(ctl, c), ctl.swim.src[h]) : null;
    hands[h] = pose ? pose.pos : null;
  }
  const r = xrswim.step(ctl.swim.st, {
    hands,
    centre: ctl.swim.centre,
    head: localHead(ctl).pos,
    R: b.r * (b.s || 1),
    dt,
    now,
  });
  ctl.swim.centre = r.centre;
  holdBodyQuiet(ctl, 'group', ctl.swim.gid, r.centre);
  for (const h of Object.keys(ctl.nearGrabs)) {
    const g = ctl.nearGrabs[h];
    if (g && g.swim) g.to = r.centre.slice();
  }
  if (r.wall && now - ctl.swim.wallAt > 1000) {
    ctl.swim.wallAt = now;
    ctl.dlog.add('space', 'swim ' + ctl.swim.gid + ' wall');
  }
  if (!ctl.reduced && (xrswim.SWIM.vignette > 0 || ctl.swim.vig)) {
    const v = xrswim.vignetteOf(r.speed);
    ctl.swim.vig = v > 0.001;
    try {
      ctl.scene.setVignette(v);
    } catch {
      /* ignore */
    }
  }
  if (r.rest) swimRest(ctl);
}

export function startNear(ctl, ctrl) {
  const hand = ctrl.hand,
    t = ctl.nearTargets[hand];
  const hp = ctrl.pose || handPose(ctl, ctrl);
  if (!t || !hp || ctl.ro) return false;
  // a second hand on a held or touched sphere: pinch-zoom
  if (maybePinch(ctl, hand, hp)) return true;
  const pos = objPosOf(ctl, t.kind, t.id);
  if (t.kind === 'panel') {
    // the hand's spot on the panel (projected onto its plane as drawn now) rides the controller
    const pose = panelPose(ctl, t.id);
    if (!pose || !beginPanelGrab(ctl, hand, t.id, panelProject(ctl, pose, hp.pos))) return false;
    ctl.nearGrabs[hand] = {
      kind: 'panel',
      id: t.id,
      from: pose.pos.slice(),
      to: pose.pos.slice(),
      lastRot: hp.rot.slice(),
      w0: pose.width,
    };
    hap(ctl, 'grab', hand);
    ctl.dlog.add('near', 'grab panel ' + t.id + ' (' + hp.from + ')');
    return true;
  }
  // a rigid grab: the pose SOURCE is fixed here, the object keeps its place in that pose's frame (grab/grab.js)
  const grab = legacyGrab(ctl) ? null : xrgrab.grabBegin(xrgrab.pickPose(posesOf(ctl, ctrl)), pos); // grab.legacy 1 = the older follow of math/near.js
  const g = {
    kind: t.kind,
    id: t.id,
    off: xrnear.grabOffset(hp, { pos }),
    grab,
    from: pos.slice(),
    to: pos.slice(),
    lastRot: hp.rot.slice(),
    walk: !!t.walk,
  };
  ctl.nearGrabs[hand] = g;
  ctl.grabTraces[hand] = [];
  if (t.kind === 'group' && bodyOf(ctl, 'group', t.id)) {
    jitBegin(ctl, hand, ctrl, 'group', t.id);
    holdBody(ctl, hand, 'group', t.id, pos);
  } else if (t.kind !== 'panel')
    setGhostLocal(ctl, hand, { kind: t.kind === 'project' ? 'project' : t.kind, id: t.id }, pos); // a panel: the real window
  ctl.hx.grab(hand, t.kind);
  ctl.dlog.add(
    'near',
    'grab ' + t.kind + ' ' + t.id + ' (' + (grab && grab.src ? grab.src : hp.from) + ')',
  );
  return true;
}

export function nearFollow(ctl, hand, hp) {
  const g = ctl.nearGrabs[hand];
  if (g.swim) return; // swimTick moves it
  if (g.kind === 'panel') {
    const pp = panelPose(ctl, g.id);
    if (pp) g.to = pp.pos;
    g.lastRot = hp.rot.slice();
    return;
  } // panelGrabTick moves it
  let f,
    handPos = null;
  // two grips released together: the sphere is HELD where the pinch left it (no following, no trace) until the
  // grace window ends; then the carry starts from where it is (a new grabBegin: no jump)
  if (g.grace || g.rebegin) {
    if (g.grace && xrgrab.inGrace(g.grace, Date.now())) {
      if (g.kind === 'group' && bodyOf(ctl, 'group', g.id))
        holdBodyQuiet(ctl, g.kind, g.id, g.from);
      g.lastRot = hp.rot.slice();
      return;
    }
    g.grace = null;
    g.rebegin = false;
    g.rot = null; // the orientation is captured again from the sphere as it is
    const cur =
      g.kind === 'group' && bodyOf(ctl, 'group', g.id)
        ? bodyOf(ctl, 'group', g.id).pos.slice()
        : g.from.slice();
    if (!legacyGrab(ctl))
      g.grab = xrgrab.grabBegin(xrgrab.pickPose(posesOf(ctl, ctrlOf(ctl, hand))), cur);
    g.off = xrnear.grabOffset(hp, { pos: cur });
    g.from = cur.slice();
    g.to = cur.slice();
    (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
    jitBegin(ctl, hand, ctrlOf(ctl, hand), g.kind, g.id);
  }
  if (g.grab) {
    // a frame without a valid pose of the grab's source (or a jump above grab.maxSpeed) holds the object where it is
    const pose = xrgrab.pickPose(posesOf(ctl, ctrlOf(ctl, hand)), g.grab.src);
    const r = xrgrab.grabFollow(g.grab, pose);
    if (!r || !fin3(r.pos)) return;
    g.grab = r.st;
    if (r.why === 'ok') g.lastPose = pose; // the pose of the last frame that moved the object (the hook's frame-aligned rel)
    const tr = ctl.grabTraces[hand] || (ctl.grabTraces[hand] = []);
    tr.push({
      why: r.why,
      pose: pose ? { pos: pose.pos.slice(), rot: pose.rot.slice() } : null,
      pos: r.pos.slice(),
    });
    if (tr.length > 240) tr.shift();
    if (r.why !== 'ok') {
      if (r.st.bad <= 1 || r.why === 'rebase')
        ctl.dlog.add('near', 'grab ' + hand + ' ' + r.why + ' (' + r.st.bad + ' held)');
    }
    f = { pos: r.pos };
    handPos = pose ? pose.pos : null;
    g.rotPose = r.why === 'ok' ? pose : null; // the rotation uses the position's pose, or nothing
  } else {
    f = xrnear.follow(hp, g.off);
    if (!fin3(f.pos)) return;
    handPos = hp.pos;
  }
  g.to = f.pos;
  if (g.kind === 'group' && bodyOf(ctl, 'group', g.id))
    holdBody(ctl, hand, 'group', g.id, f.pos, handPos);
  else if (g.kind === 'panel') carryPanel(ctl, g.id, f.pos);
  else setGhostLocal(ctl, hand, { kind: g.kind, id: g.id }, f.pos);
  if (g.kind === 'group' && ctl.scene.bodies && bodyOf(ctl, 'group', g.id) && !g.walk) {
    // walking through a sphere never turns it
    // the glass's orientation is ABSOLUTE: controller * q_rel (captured once, here at the first frame of a grab or of
    // a carry-on, so a two-hand to one-hand transition does not move it); the contents lag behind (grab/spin.js). The pose is the same
    // source as the position's; a frame without it (a dropout) leaves the glass where it is.
    const now = Date.now();
    const qc = g.grab ? g.rotPose && g.rotPose.rot : hp.rot;
    const b = bodyOf(ctl, 'group', g.id),
      qcur = b && b.q ? b.q[0] : null;
    if (qc && qcur) {
      if (!g.rot) g.rot = rotBegin(qc, qcur);
      else {
        const r = rotFollow(
          g.rot,
          qc,
          qcur,
          g.rotT ? Math.min(0.1, Math.max(0.001, (now - g.rotT) / 1000)) : 1 / 90,
        );
        g.rot = r.st;
        if (r.dq && Math.abs(r.dq[3]) < 1 - 1e-12)
          ctl.scene.bodies.spin(g.id, g.rigid ? { dq: r.dq, rigid: true } : { dq: r.dq });
      }
      g.rotT = now;
    }
  }
  g.lastRot = hp.rot.slice();
}

export function endNear(ctl, hand) {
  const g = ctl.nearGrabs[hand];
  delete ctl.nearGrabs[hand];
  if (!g) return;
  if (g.kind === 'group' && ctl.scene.bodies) ctl.scene.bodies.spin(g.id, { release: true });
  delete ctl.facings[hand];
  if (g.kind === 'panel') {
    endPanelGrab(ctl, hand);
    hap(ctl, 'release', hand);
    return;
  }
  // a stroke hand lets go (a still short press by the only hand is a tap: undone below)
  if (g.swim) {
    if (!(g.tapUndo && ctl.swim && xrswim.held(ctl.swim.st) <= 1)) {
      swimLetGo(ctl, hand);
      hap(ctl, 'release', hand);
      return;
    }
    swimEnd(ctl);
  }
  // a short still press (the first press of a double grip) leaves the sphere exactly as it was: same place, same turn, no
  // flight, nothing saved; it goes back to its own spring as before the press
  if (g.tapUndo && g.kind === 'group' && bodyOf(ctl, 'group', g.id) && ctl.scene.bodies) {
    const b = bodyOf(ctl, 'group', g.id);
    if (g.q0 && g.q0[0] && b.q && b.q[0]) {
      const dq = xrnear.qmul(g.q0[0], xrnear.qinv(b.q[0]));
      if (Math.abs(dq[3]) < 1 - 1e-9) ctl.scene.bodies.spin(g.id, { dq, rigid: true });
    }
    ctl.scene.bodies.place('group', g.id, g.from);
    ctl.scene.bodies.hold('group', g.id, null);
    (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
    delete ctl.jit[hand];
    ctl.dlog.add('space', 'tap on ' + g.id + ': nothing moved');
    hap(ctl, 'release', hand);
    return;
  }
  // the second grip let go inside the grace window: the sphere is dropped exactly where it is, with ZERO velocity
  if (
    g.grace &&
    xrgrab.inGrace(g.grace, Date.now()) &&
    g.kind === 'group' &&
    bodyOf(ctl, 'group', g.id)
  ) {
    (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
    delete ctl.jit[hand];
    if (ctl.scene.bodies) {
      ctl.scene.bodies.hold(g.kind, g.id, null);
      ctl.scene.bodies.release(g.kind, g.id, [0, 0, 0], { near: true });
    }
    ctl.dlog.add('space', 'release group ' + g.id + ' (two-hand grace) at 0.00 m/s');
    hap(ctl, 'release', hand);
    return;
  }
  // the walk lets the sphere go where it is, still (no throw, no drift)
  if (g.walk && g.kind === 'group' && bodyOf(ctl, 'group', g.id)) {
    (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
    delete ctl.jit[hand];
    if (ctl.scene.bodies) {
      ctl.scene.bodies.hold(g.kind, g.id, null);
      ctl.scene.bodies.release(g.kind, g.id, [0, 0, 0], { near: true });
    }
    ctl.dlog.add('space', 'walk end ' + g.id);
    return;
  }
  // the real sphere was in the hand: it flies on with its own velocity and lands where it stops (saved then)
  if (g.kind === 'group' && bodyOf(ctl, 'group', g.id)) {
    const v = releaseBody(ctl, hand, 'group', g.id, 'near', { near: true });
    hap(ctl, Math.hypot(v[0], v[1], v[2]) >= 1 ? 'throw' : 'release', hand);
    return;
  }
  // a hand's pinch on an agent that did not carry it anywhere is a click: its chat opens (as the trigger's click)
  if (g.pinch && g.kind === 'agent' && dist3(g.from, g.to) < D.ghostMinMove) {
    setGhostLocal(ctl, hand, null, null);
    openChatForRef(ctl, g.id);
    return;
  }
  const v = xrnear.fitVelocity(ctl.samples[hand] || []);
  // the same drop rules and ghost semantics as a ray drag: the target is what the held object overlaps at release
  handleDrop(ctl, hand, {
    kind: g.kind,
    id: g.id,
    from: g.from,
    to: g.to,
    head: localHead(ctl),
    ...(Math.hypot(...v) > 0.25 ? { throwV: v } : {}),
  });
  hap(ctl, 'release', hand);
}
