import { groupNear } from './aim.js';
import { setGhostLocal } from './drop.js';
import { feed } from './fx.js';
import { endAlyx, endGrav, setGravTarget } from './gravity.js';
import { hap, holdBody, legacyGrab, noteFly } from './hold.js';
import { endWorldRot, frameError } from './keys.js';
import { endNear } from './near.js';
import { panelObjOf } from './panelgrab.js';
import { endPinch } from './pinch.js';
import { bodyOf, isPulled, pull, unpull } from './save.js';
import { homeObj, homeYaw, localHead } from './view.js';
import * as gravity from '../grab/gravity.js';
import { panelShown } from '../kinds/modes.js';
import {
  facingPitch,
  facingYaw,
  smoothAngle,
  tweenPlace,
  worldToLocal,
  yawOf,
  ypQuat,
} from '../math/geom.js';
import * as xrnear from '../math/near.js';

// the direction from a sphere's centre to where the ray meets its glass (or the ray's nearest point when it passes by)
export function sphereDir(ctl, ray, b) {
  const o = ray.origin,
    d = ray.dir,
    c = b.pos,
    R = (b.r || 0.2) * (b.s || 1);
  const ox = o[0] - c[0],
    oy = o[1] - c[1],
    oz = o[2] - c[2];
  const bb = ox * d[0] + oy * d[1] + oz * d[2];
  const disc = bb * bb - (ox * ox + oy * oy + oz * oz - R * R);
  const t = disc >= 0 ? -bb - Math.sqrt(disc) : -bb;
  const p = [o[0] + d[0] * t - c[0], o[1] + d[1] * t - c[1], o[2] + d[2] * t - c[2]];
  const l = Math.hypot(p[0], p[1], p[2]);
  return l > 1e-6 ? [p[0] / l, p[1] / l, p[2] / l] : null;
}

// A carried panel's GHOST faces the head all the way, smoothed at 12 s^-1; the window itself keeps its place
// and orientation until the drop, then travels and turns to the ghost's place (startPanelTween).
function beginPanelFacing(ctl, hand, id) {
  const o = panelObjOf(ctl, id);
  if (o && o.place) ctl.facings[hand] = { id, yaw: yawOf(o.place.rot), pitch: 0 };
}

export function endPanelFacing(ctl, hand) {
  delete ctl.facings[hand];
}

export function panelFacingTick(ctl, dt) {
  for (const hand of Object.keys(ctl.facings)) {
    const f = ctl.facings[hand],
      d = (ctl.inputSt.drag && ctl.inputSt.drag[hand]) || ctl.nearGrabs[hand];
    if (!d || !Array.isArray(d.to)) continue;
    const head = localHead(ctl).pos;
    f.yaw = smoothAngle(f.yaw, facingYaw(d.to, head), 12, dt);
    f.pitch += (facingPitch(d.to, head) - f.pitch) * (1 - Math.exp(-12 * dt));
    const q = ypQuat(f.yaw, f.pitch);
    const hy = homeYaw(ctl),
      wq = [0, Math.sin(hy / 2), 0, Math.cos(hy / 2)];
    try {
      if (ctl.scene.setGhostRot) ctl.scene.setGhostRot(hand, xrnear.qmul(wq, q));
    } catch {
      /* ignore */
    }
  }
}

export function startPanelTween(ctl, id, panel, from, to) {
  if (ctl.reduced || !to || !Array.isArray(to.pos)) {
    ctl.panelTweens.delete(id);
    return;
  }
  ctl.panelTweens.set(id, { panel, from, to, t0: Date.now(), dur: 280 });
  try {
    panel.setPlace(from);
  } catch {
    /* gone */
  }
}

export function panelTweenTick(ctl, now) {
  for (const [id, tw] of ctl.panelTweens) {
    const t = (now - tw.t0) / tw.dur;
    try {
      tw.panel.setPlace(t >= 1 ? tw.to : tweenPlace(tw.from, tw.to, t));
    } catch {
      /* gone */
    }
    if (t >= 1) ctl.panelTweens.delete(id);
  }
}

// a transcript held by the trigger follows the ray's height on the panel's plane
export function scrollGrabTick(ctl) {
  for (const hand of Object.keys(ctl.scrollGrabs)) {
    const g = ctl.scrollGrabs[hand],
      chat = ctl.openChats.get(g.panel),
      ray = ctl.lastRay[hand];
    if (!chat || chat.closed || !ray || !chat.place) continue;
    const rot = chat.place.rot || [0, 0, 0, 1],
      c = chat.place.pos;
    const n = xrnear.qrot(rot, [0, 0, 1]),
      up = xrnear.qrot(rot, [0, 1, 0]);
    const dn = ray.dir[0] * n[0] + ray.dir[1] * n[1] + ray.dir[2] * n[2];
    if (Math.abs(dn) < 1e-4) continue;
    const t =
      ((c[0] - ray.origin[0]) * n[0] +
        (c[1] - ray.origin[1]) * n[1] +
        (c[2] - ray.origin[2]) * n[2]) /
      dn;
    const pt = [
      ray.origin[0] + ray.dir[0] * t - c[0],
      ray.origin[1] + ray.dir[1] * t - c[1],
      ray.origin[2] + ray.dir[2] * t - c[2],
    ];
    const ym = pt[0] * up[0] + pt[1] * up[1] + pt[2] * up[2];
    chat.scrollIn.grab = (ym / (chat.width * 1.25)) * chat.panel.H;
  }
}

// Flick: holding a group or agent (a ray drag, or the trigger turning a sphere), a quick move toward the head
// pulls it into the workspace at the moment the speed peaks (not on the release); away sends a pulled one home. The drag is cancelled.
export function flickTick(ctl, hand, now) {
  if (ctl.aim === 'alyx') return; // the Alyx mode never pulls while something is held
  if (ctl.ro || now - (ctl.flickAt[hand] || 0) < gravity.FLICK2.cooldownMs) return;
  const d = ctl.inputSt.drag && ctl.inputSt.drag[hand];
  let kind = null,
    id = null;
  // only a GRIP drag is flicked; a trigger (ray) drag or the trigger turning a sphere never runs the classifier
  // and only a FAR sphere (a sphere in the user space is carried plainly; the grip on an agent just drags it)
  if (d && d.by !== 'trigger' && d.kind === 'group' && !groupNear(ctl, d.id)) {
    kind = d.kind;
    id = d.id;
  } else if (
    ctl.nearGrabs[hand] &&
    (ctl.nearGrabs[hand].kind === 'group' || ctl.nearGrabs[hand].kind === 'agent')
  )
    return; // a held object is never flicked
  if (!kind) {
    delete ctl.holdFl[hand];
    return;
  }
  const r = gravity.holdFlick(ctl.holdFl[hand] || {}, ctl.samples[hand] || [], localHead(ctl).pos, {
    allowHome: isPulled(ctl, id),
    now,
  });
  ctl.holdFl[hand] = r.st;
  if (!r.fire) return;
  ctl.dlog.add('flick', gravity.flickLine(hand, r) + ' (held, ' + ctl.aim + ')');
  // a flick that does nothing (a send-home of a sphere that is home, a full workspace) leaves the carry as it was
  if (r.fire === 'home' ? !isPulled(ctl, id) : isPulled(ctl, id)) return;
  const bd = ctl.bodyDrags[hand];
  if (bd) {
    if (ctl.scene.bodies) ctl.scene.bodies.hold(bd.kind, bd.id, null);
    delete ctl.bodyDrags[hand];
    (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
  }
  const done = r.fire === 'pull' ? pull(ctl, kind, id) : unpull(ctl, kind, id);
  if (!done) {
    if (bd) {
      ctl.bodyDrags[hand] = bd;
      const b = bodyOf(ctl, bd.kind, bd.id);
      if (b) holdBody(ctl, hand, bd.kind, bd.id, b.pos);
    }
    return;
  } // the carry goes on
  ctl.flickAt[hand] = now;
  feed(ctl, { t: 'cancel', hand });
  if (ctl.spins[hand]) {
    if (ctl.scene.bodies) ctl.scene.bodies.spin(ctl.spins[hand].gid, { release: true });
    delete ctl.spins[hand];
  }
  hap(ctl, r.fire === 'pull' ? 'pull' : 'home', hand);
  noteFly(ctl, hand, kind, id);
}

const toLocalPose = (ctl, gp, src, t) => {
  if (!gp || !Array.isArray(gp.pos) || !Array.isArray(gp.rot)) return null;
  const hy = homeYaw(ctl),
    iq = [0, Math.sin(-hy / 2), 0, Math.cos(-hy / 2)];
  return { pos: worldToLocal(gp.pos, homeObj(ctl)), rot: xrnear.qmul(iq, gp.rot), src, t };
};

// every pose a controller has this frame, per source, in local space ({grip, hand, ray}: null = none)
export function posesOf(ctl, ctrl, t = Date.now()) {
  const i = ctl.xrControllers.indexOf(ctrl);
  let all = null;
  try {
    if (typeof ctl.scene.gripPoses === 'function')
      all = ctl.scene.gripPoses(i, ctrl.inputSource || null);
  } catch {
    all = null;
  } // the grip read from the XRFrame
  if (!all) {
    let gp = null;
    try {
      gp = ctl.scene.gripPose ? ctl.scene.gripPose(i, ctrl.inputSource || null) : null;
    } catch {
      gp = null;
    }
    all = gp ? { [gp.from === 'hand' || gp.from === 'ray' ? gp.from : 'grip']: gp } : {};
  }
  return {
    grip: toLocalPose(ctl, all.grip, 'grip', t),
    hand: toLocalPose(ctl, all.hand, 'hand', t),
    ray: toLocalPose(ctl, all.ray, 'ray', t),
  };
}

export function handPose(ctl, ctrl) {
  const i = ctl.xrControllers.indexOf(ctrl);
  let gp = null;
  // grab.legacy 1 = the older pose (grip, else the fingertip, else the ray)
  try {
    gp =
      legacyGrab(ctl) && typeof ctl.scene.gripPoseLegacy === 'function'
        ? ctl.scene.gripPoseLegacy(i)
        : ctl.scene.gripPose
          ? ctl.scene.gripPose(i, ctrl.inputSource || null)
          : null;
  } catch {
    gp = null;
  }
  if (!gp) return null;
  const hy = homeYaw(ctl),
    iq = [0, Math.sin(-hy / 2), 0, Math.cos(-hy / 2)];
  return { pos: worldToLocal(gp.pos, homeObj(ctl)), rot: xrnear.qmul(iq, gp.rot), from: gp.from };
}

function isoPanelIds(ctl, m) {
  const ids = new Set();
  if (m === 'none') return ids;
  for (const c of ctl.openChats.values()) ids.add(c.id);
  for (const [id, ex] of ctl.extraPanels) if (!panelShown(m, ex.kind)) ids.add(id);
  return ids;
}

function isoEndHolds(ctl) {
  for (const hand of Object.keys(ctl.nearGrabs)) {
    const g = ctl.nearGrabs[hand];
    if (!g || g.kind === 'panel') continue;
    if (g.kind === 'group') {
      g.walk = true;
      endNear(ctl, hand);
    } // dropped where it is, zero velocity
    else {
      delete ctl.nearGrabs[hand];
      try {
        setGhostLocal(ctl, hand, null, null);
      } catch {
        /* ignore */
      }
    }
  }
  for (const hand of Object.keys(ctl.gravHolds)) endGrav(ctl, hand, true);
  for (const hand of Object.keys(ctl.alyxHolds)) endAlyx(ctl, hand, true);
  for (const hand of Object.keys(ctl.inputSt.drag || {})) {
    const d = ctl.inputSt.drag[hand];
    if (d && d.kind !== 'panel') feed(ctl, { t: 'cancel', hand });
  }
  if (ctl.pinchSt) endPinch(ctl, false);
  if (ctl.worldRot) endWorldRot(ctl);
  for (const hand of Object.keys(ctl.gravTargets))
    if (ctl.gravTargets[hand]) setGravTarget(ctl, hand, null);
}

export function isoTick(ctl) {
  let m = 'none';
  try {
    m =
      ctl.rooms && typeof ctl.rooms.isoMode === 'function'
        ? ctl.rooms.isoMode()
        : ctl.rooms && typeof ctl.rooms.mode === 'function'
          ? ctl.rooms.mode()
          : 'none';
  } catch {
    m = 'none';
  }
  if (!m) m = 'none';
  const was = ctl.isoMode;
  const ids = isoPanelIds(ctl, m);
  const same =
    m === was && ids.size === ctl.isoIds.size && [...ids].every((id) => ctl.isoIds.has(id));
  if (same) return;
  if (m !== 'none' && was === 'none') {
    try {
      isoEndHolds(ctl);
    } catch (err) {
      frameError(ctl, 'iso', err);
    }
  }
  ctl.isoMode = m;
  ctl.isoIds = ids;
  if (typeof ctl.scene.setIsolation === 'function')
    ctl.scene.setIsolation(m === 'none' ? null : { fleet: true, panels: ids });
  if (m !== was)
    ctl.dlog.add('room', 'isolation ' + was + ' -> ' + m + ' (' + ids.size + ' panels)');
}
