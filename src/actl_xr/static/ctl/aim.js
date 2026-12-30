import { modelPosFor } from './debug.js';
import { handIdleNow } from './drop.js';
import { handPose, posesOf } from './facing.js';
import { feed } from './fx.js';
import { nearFollow } from './near.js';
import { panelPosOf } from './panelgrab.js';
import { immTick } from './pinch.js';
import { bodyOf, isPulled } from './save.js';
import { isLive } from './sources.js';
import { dist3, fin3, noneHit, rotY } from './start.js';
import { homeObj, homeYaw, localHead } from './view.js';
import * as xrtip from '../grab/tip.js';
import { isPureHand } from '../input/rules.js';
import { bound } from '../kernel/bound.js';
import { ROOMTIP } from '../kernel/dims.js';
import { agentTargetable, userSpace as logicUserSpace, worldToLocal } from '../math/geom.js';
import * as xrnear from '../math/near.js';
import * as xrtarget from '../math/target.js';

function panelCandidates(ctl) {
  const out = [];
  const add = (id, place, wM, hM) => {
    if (!place || !Array.isArray(place.pos) || ctl.isoIds.has(id)) return;
    const rot = place.rot || [0, 0, 0, 1];
    out.push({
      kind: 'panel',
      id,
      pos: place.pos,
      normal: xrnear.qrot(rot, [0, 0, 1]),
      right: xrnear.qrot(rot, [1, 0, 0]),
      up: xrnear.qrot(rot, [0, 1, 0]),
      w: wM,
      h: hM,
    });
  };
  for (const c of ctl.openChats.values())
    if (!c.closed) add(c.id, c.place, c.width, c.width * 1.25);
  for (const [id, ex] of ctl.extraPanels) {
    const o = ex.obj;
    if (!o || !o.panel || o.hidden || ex.kind === 'exit' || ex.kind === 'confirm') continue;
    add(id, o.place, o.panel.w * (o.panel.scale || 1), o.panel.h * (o.panel.scale || 1));
  }
  return out;
}

export function objPosOf(ctl, kind, id) {
  if (kind === 'group') {
    const b = bodyOf(ctl, 'group', id);
    return b ? b.pos : modelPosFor(ctl, 'group', id);
  }
  if (kind === 'panel') return panelPosOf(ctl, id) || [0, 1.6, -1];
  const c = (typeof ctl.scene.nearCandidates === 'function' ? ctl.scene.nearCandidates() : []).find(
    (x) => x.kind === kind && x.id === id,
  );
  return c ? c.pos : modelPosFor(ctl, kind, id);
}

export function frameCands(ctl) {
  if (ctl.candFrame !== ctl.frames || !ctl.candList) {
    ctl.candFrame = ctl.frames;
    try {
      ctl.candList =
        typeof ctl.scene.nearCandidates === 'function' ? ctl.scene.nearCandidates() : [];
    } catch {
      ctl.candList = [];
    }
  }
  return ctl.candList;
}

// the room calibration's tip (rooms/tip.js resolveTip, a dynamic import that exists once a room attaches; the boot closure must not hold the
// room modules): a pure hand's fingertip, else the target-ray origin + ROOMTIP.fwd along the ray (the grip centre when ROOMTIP.grip)
function localTip(ctl, c, T) {
  const okV = (v) => fin3(v),
    fwd = Number(T.fwd) || 0;
  if (c.pure === true && c.fingertip && okV(c.fingertip.pos))
    return { pos: c.fingertip.pos.slice(0, 3), source: 'hand' };
  const rp = c.rayPose,
    g = c.gripPose && okV(c.gripPose.pos) ? c.gripPose : null;
  const unit = (v) => {
    const n = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / n, v[1] / n, v[2] / n];
  };
  if (rp && okV(rp.origin) && okV(rp.dir) && (!Number(T.grip) || !g)) {
    const d = unit(rp.dir);
    return { pos: [0, 1, 2].map((i) => rp.origin[i] + d[i] * fwd), source: 'ray' };
  }
  if (g) {
    const d = xrnear.qrot(g.rot || [0, 0, 0, 1], [0, 0, -1]);
    return { pos: [0, 1, 2].map((i) => g.pos[i] + d[i] * fwd), source: 'grip' };
  }
  return null;
}

function tipOf(ctl, ctrl, phys) {
  const ps = posesOf(ctl, ctrl),
    hy = homeYaw(ctl);
  return (
    ctl.roomMath && typeof ctl.roomMath.resolveTip === 'function'
      ? ctl.roomMath.resolveTip
      : bound(ctl, localTip)
  )(
    {
      rayPose: { origin: worldToLocal(phys.origin, homeObj(ctl)), dir: rotY(phys.dir, -hy) },
      gripPose: ps.grip,
      fingertip: ps.hand,
      pure: isPureHand(ctrl.inputSource),
    },
    ROOMTIP,
  );
}

export function tipTick(ctl) {
  for (const ctrl of ctl.xrControllers) {
    const hand = ctrl.hand;
    // a busy hand (input/rules.js handIdle: a panel, a slider, a pinch, a carry...) picks nothing new; a near grab keeps what it holds
    if (
      !xrtip.TIP.on ||
      ctl.ro ||
      !isLive(ctl, ctrl.obj) ||
      ctl.nearGrabs[hand] ||
      (ctl.inputSt.drag && ctl.inputSt.drag[hand]) ||
      ctl.gravHolds[hand] ||
      ctl.alyxHolds[hand] ||
      !handIdleNow(ctl, hand)
    ) {
      if (!ctl.nearGrabs[hand]) delete ctl.tipTargets[hand];
      delete ctl.tipPos[hand];
      continue;
    }
    let tip = null;
    try {
      tip = tipOf(ctl, ctrl, controllerRay(ctl, ctrl));
    } catch {
      tip = null;
    }
    if (!tip || !fin3(tip.pos)) {
      delete ctl.tipTargets[hand];
      delete ctl.tipPos[hand];
      continue;
    }
    ctl.tipPos[hand] = tip.pos.slice(0, 3);
    // only what the tip can reach is asked whether it is targetable (agentOpen walks the model)
    const reach = xrtip.TIP.reach + xrtip.TIP.hyst + 0.02;
    const cands = frameCands(ctl).filter(
      (c) =>
        (c.kind === 'agent' || c.kind === 'project') &&
        dist3(tip.pos, c.pos) - (c.r || 0) <= reach &&
        (c.kind === 'agent' ? agentOpen(ctl, c.id) : projectOpen(ctl, c.id)),
    );
    const t = xrtip.tipPick(tip.pos, cands, ctl.tipTargets[hand] || null);
    const prev = ctl.tipTargets[hand] || null;
    if (t) ctl.tipTargets[hand] = t;
    else delete ctl.tipTargets[hand];
    if ((t ? t.kind + ':' + t.id : '') !== (prev ? prev.kind + ':' + prev.id : ''))
      ctl.dlog.add(
        'near',
        'tip ' + hand + ' ' + (t ? t.kind + ' ' + t.id + ' d ' + t.d.toFixed(3) : 'none'),
      );
  }
}

export function nearTick(ctl, now) {
  if (ctl.ro || !ctl.xrControllers.length) return;
  immTick(ctl, Date.now());
  let cands = null;
  ctl.xrControllers.forEach((ctrl, i) => {
    const hand = ctrl.hand;
    if (!isLive(ctl, ctrl.obj)) {
      if (ctl.nearTargets[hand]) {
        ctl.nearTargets[hand] = null;
        ctl.scene.setLock(hand + ':near', null);
        ctl.nearLockKey[hand] = '';
        ctl.scene.setBeamHidden(i, false);
      }
      return;
    }
    const hp = handPose(ctl, ctrl);
    if (!hp) return;
    ctrl.pose = hp;
    const grab = ctl.nearGrabs[hand];
    if (grab) {
      nearFollow(ctl, hand, hp);
      return;
    }
    if (ctl.inputSt.drag && ctl.inputSt.drag[hand]) return; // a ray drag in progress keeps the ray
    if (ctl.gravHolds[hand] || ctl.alyxHolds[hand]) return; // so does a gravity / Alyx lock
    // only targetable agents (their group in the user space), each with its grab padding (math/near.js zoneOf)
    // with the tip on, agents and projects come from the tip pick (grab/tip.js: the surface distance, inside wins); the near rules keep spheres and panels
    const tipOn = !!xrtip.TIP.on;
    if (!cands)
      cands = frameCands(ctl)
        .filter(
          (c) =>
            (c.kind !== 'agent' && !(tipOn && c.kind === 'project')) ||
            (!tipOn && agentOpen(ctl, c.id)),
        )
        .concat(panelCandidates(ctl));
    const tt = tipOn ? ctl.tipTargets[hand] : null;
    const ra = ctl.rayAgents[hand],
      rp = ctl.rayProjects[hand];
    const t = tt
      ? { kind: tt.kind, id: tt.id, tip: true }
      : xrnear.nearTarget(
          hp.pos,
          !tipOn && (ra || rp)
            ? cands.map((c) =>
                (c.kind === 'agent' && c.id === ra) || (c.kind === 'project' && c.id === rp)
                  ? { ...c, padded: true }
                  : c,
              )
            : cands,
          ctl.nearTargets[hand],
        ); // a project's ray padding too
    const prev = ctl.nearTargets[hand];
    if ((t && t.kind) !== (prev && prev.kind) || (t && t.id) !== (prev && prev.id)) {
      ctl.nearTargets[hand] = t;
      try {
        ctl.hx.hover(hand, t, 'near');
      } catch {
        /* no haptics */
      } // agent and sphere feel different
    }
    // the touched sphere glows, unless a panel on the ray takes this hand's grip (the highlight is what the grip takes)
    const panelWins = !!(
      ctl.grabTs[hand] &&
      ctl.grabTs[hand].via === 'ray' &&
      ctl.grabTs[hand].kind === 'panel'
    );
    const lockT = t && t.kind !== 'panel' && !panelWins ? t : null;
    const lk = lockT ? lockT.kind + ':' + lockT.id : '';
    if ((ctl.nearLockKey[hand] || '') !== lk) {
      ctl.nearLockKey[hand] = lk;
      try {
        ctl.scene.setLock(hand + ':near', lockT);
      } catch {
        /* ignore */
      }
    }
    // in Ray mode the beam stays toward spheres (a hand by a sphere's glass keeps its ray)
    try {
      ctl.scene.setBeamHidden(i, !!t && !(ctl.aim === 'ray' && t.kind === 'group'));
    } catch {
      /* ignore */
    }
  });
}

// ---- preview / controller rays ------------------------------------------------------------------------------
function previewRay(ctl, clientX, clientY) {
  const T = ctl.scene.THREE,
    cam = ctl.scene.camera;
  const canvas =
    (ctl.scene.renderer && ctl.scene.renderer.domElement) ||
    (ctl.hasDom ? document.getElementById('xr-canvas') : null);
  if (!T || !cam || !canvas) return { origin: [0, 1.6, 0], dir: [0, 0, -1] };
  const rect = canvas.getBoundingClientRect
    ? canvas.getBoundingClientRect()
    : { left: 0, top: 0, width: 1, height: 1 };
  const w = rect.width || 1,
    h = rect.height || 1;
  const nx = ((clientX - rect.left) / w) * 2 - 1;
  const ny = -(((clientY - rect.top) / h) * 2 - 1);
  try {
    if (cam.updateMatrixWorld) cam.updateMatrixWorld();
  } catch {
    /* ignore */
  }
  try {
    const rc = new T.Raycaster();
    rc.setFromCamera(new T.Vector2(nx, ny), cam);
    const o = rc.ray.origin,
      d = rc.ray.direction;
    return { origin: [o.x, o.y, o.z], dir: [d.x, d.y, d.z] };
  } catch {
    return { origin: [0, 1.6, 0], dir: [0, 0, -1] };
  }
}

// may this agent be targeted on its own now? Otherwise its sphere is the target.
export function agentOpen(ctl, ref) {
  const a =
    ctl.model && Array.isArray(ctl.model.agents)
      ? ctl.model.agents.find((x) => x.id === ref)
      : null;
  if (!a) return true;
  // in the user space of its group (the sphere's place and scale now); an agent pulled out on its own by its own orb
  const own = isPulled(ctl, ref) ? bodyOf(ctl, 'agent', ref) : null;
  const b = own || (a.gid != null ? bodyOf(ctl, 'group', a.gid) : null);
  return agentTargetable({
    master: a.shape === 'octa',
    eyeDist: b ? dist3(localHead(ctl).pos, b.pos) : Infinity,
    radius: b ? b.r * (b.s || 1) : 0,
  });
}

// is this group in the user's space NOW (from where its sphere is this frame; never a pulled / thrown flag)?
export function groupNear(ctl, gid) {
  const b = gid != null ? bodyOf(ctl, 'group', gid) : null;
  return !!b && logicUserSpace(dist3(localHead(ctl).pos, b.pos), b.r * (b.s || 1));
}

// a sphere hit carries whether it is in the user space: the trigger then carries it plainly (input/input.js tdown)
export const markNear = (ctl, hit) =>
  hit && hit.kind === 'group' ? { ...hit, near: groupNear(ctl, hit.id) } : hit;

export const agentGid = (ctl, ref) => {
  const a = ctl.model && ctl.model.agents ? ctl.model.agents.find((x) => x.id === ref) : null;
  return a ? a.gid : null;
};

export const projectGid = (ctl, pid) => {
  const p = ctl.model && ctl.model.projects ? ctl.model.projects.find((x) => x.id === pid) : null;
  return p ? p.gid : null;
};

export const refGid = (ctl, ref) => {
  const g = agentGid(ctl, ref);
  return g != null ? g : projectGid(ctl, ref);
}; // grabTarget's groupOf answers for agents and projects

// a project head is targetable only while its group is in the user space, like an agent
function projectOpen(ctl, pid) {
  const g = projectGid(ctl, pid);
  return g == null ? true : groupNear(ctl, g);
}

export function agentToGroup(ctl, hit) {
  if (!hit) return hit;
  if (hit.kind === 'project' && !projectOpen(ctl, hit.id)) {
    const gid = projectGid(ctl, hit.id);
    return {
      kind: 'group',
      id: gid,
      point: hit.point,
      dist: hit.dist,
      center: objPosOf(ctl, 'group', gid).slice(),
    };
  }
  if (hit.kind !== 'agent' || agentOpen(ctl, hit.id)) return hit;
  const a = ctl.model.agents.find((x) => x.id === hit.id);
  return {
    kind: 'group',
    id: a.gid,
    point: hit.point,
    dist: hit.dist,
    center: objPosOf(ctl, 'group', a.gid).slice(),
  };
}

export function pickRay(ctl, phys) {
  let hit = null;
  // the panel and the fleet hit are ordered by math/target.js (a panel on the ray beats a sphere at any distance)
  try {
    const all =
      typeof ctl.scene.pickAll === 'function' ? ctl.scene.pickAll(phys.origin, phys.dir) : null;
    if (all) hit = xrtarget.rayOrder(all);
    else if (typeof ctl.scene.pick === 'function') hit = ctl.scene.pick(phys.origin, phys.dir);
  } catch {
    hit = null;
  }
  const hy = homeYaw(ctl);
  const localRay = { origin: worldToLocal(phys.origin, homeObj(ctl)), dir: rotY(phys.dir, -hy) };
  if (hit && Array.isArray(hit.point)) {
    hit = { ...hit, point: worldToLocal(hit.point, homeObj(ctl)) };
    // the fold badge above a crystal is the crystal for grabbing (its click folds, as the crystal's does)
    if (hit.kind === 'project' && typeof hit.id === 'string' && hit.id.startsWith('fold:'))
      hit = { ...hit, id: hit.id.slice(5), badge: true };
    // the centre of what was hit: a grab keeps its offset from the pointed spot instead of snapping the centre onto the ray
    // (where it is DRAWN: an agent of a pulled or moved sphere is not at its model place; the old model place made a grab jump)
    if (hit.kind === 'agent' || hit.kind === 'project')
      hit.center = objPosOf(ctl, hit.kind, hit.id).slice();
    else if (hit.kind === 'group')
      hit.center = objPosOf(ctl, 'group', hit.id).slice(); // where the sphere is now (it may have flown)
    else if (hit.kind === 'panel' || hit.kind === 'button') {
      const pp = panelPosOf(ctl, hit.panel || hit.id);
      if (pp) hit.center = pp.slice();
      if (hit.kind === 'panel') hit.grab = true;
    }
  } else if (hit && hit.kind == null && hit.id == null) hit = null;
  return { hit: hit || noneHit(), ray: localRay };
}

export function previewHoverAt(ctl, clientX, clientY) {
  const phys = previewRay(ctl, clientX, clientY);
  const { hit: h0, ray } = pickRay(ctl, phys);
  const hit = markNear(ctl, h0);
  feed(ctl, { t: 'hover', hand: 'mouse', hit, ray, now: Date.now(), dt: 0.016 });
  return hit;
}

export function controllerRay(ctl, ctrl) {
  const T = ctl.scene.THREE;
  let origin = [0, 1.4, 0],
    dir = [0, 0, -1],
    rot = [0, 0, 0, 1];
  try {
    const obj = ctrl && ctrl.obj;
    if (obj && T) {
      if (obj.updateMatrixWorld) obj.updateMatrixWorld();
      const p = new T.Vector3();
      obj.getWorldPosition(p);
      const q = new T.Quaternion();
      obj.getWorldQuaternion(q);
      const d = new T.Vector3(0, 0, -1).applyQuaternion(q).normalize();
      origin = [p.x, p.y, p.z];
      dir = [d.x, d.y, d.z];
      rot = [q.x, q.y, q.z, q.w];
    }
  } catch {
    /* keep default */
  }
  return { origin, dir, rot };
}

// the target-ray pose (local space) every hover event carries: the rigid carry's pose source
export function rayPoseOf(ctl, phys, t) {
  const hy = homeYaw(ctl),
    iq = [0, Math.sin(-hy / 2), 0, Math.cos(-hy / 2)];
  return {
    pos: worldToLocal(phys.origin, homeObj(ctl)),
    rot: xrnear.qmul(iq, phys.rot || [0, 0, 0, 1]),
    t,
  };
}
