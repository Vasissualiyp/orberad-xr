import { wristPlace, wristShow } from '../input/bind.js';
import * as THREE from '../vendor/three.module.min.js';

// -- panels -----------------------------------------------------------------------------------------------------
// `parent: 'scene'` keeps a panel out of the world group (the wrist Exit pill and other body-locked panels follow the user, not the space)
export function addPanel(scn, panel, { parent = 'world' } = {}) {
  if (!panel || !panel.mesh) return;
  panel.mesh.userData.hit = { kind: 'panel', id: panel.id };
  panel.mesh.userData.panel = panel;
  if (typeof panel.setAniso === 'function') panel.setAniso(scn.maxAniso);
  if (scn.lite && typeof panel.setSharp === 'function') panel.setSharp(1);
  (parent === 'scene' ? scn.scene : scn.world).add(panel.mesh);
  scn.panels.set(panel.id, panel);
}

export function removePanel(scn, id) {
  const p = scn.panels.get(id);
  if (p) {
    if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
    scn.panels.delete(id);
    for (const [hand, pid] of [...scn.panelHover]) if (pid === id) scn.panelHover.delete(hand);
  }
}

export function panelStats(scn) {
  const out = [];
  for (const p of scn.panels.values()) if (typeof p.stats === 'function') out.push(p.stats());
  return out;
}

export function setWrist(scn, panel) {
  if (scn.wrist && scn.wrist !== panel) removePanel(scn, scn.wrist.id);
  scn.wrist = panel || null;
  if (scn.wrist) addPanel(scn, scn.wrist, { parent: 'scene' });
}

export function setWristHand(scn, h) {
  const n = h === 'right' ? 'right' : 'left';
  if (n !== scn.wristHand) {
    scn.wristPose.was = false;
    scn.wristPose.pos = null;
  }
  scn.wristHand = n;
}

export function setWristSlot(scn, i) {
  const n = i === 0 || i === 1 ? i : null;
  if (n != null && scn.wristSlot != null && n !== scn.wristSlot) {
    scn.wristPose.was = false;
    scn.wristPose.pos = null;
  }
  scn.wristSlot = n;
}

// the menu rescue forgets the held pose (the pill starts over: the view spot until its wrist is live again)
export function resetWrist(scn) {
  scn.wristPose.was = false;
  scn.wristPose.pos = null;
  scn.wristPose.miss = 0;
}

export function updateWrist(scn) {
  if (!scn.wrist) return;
  const m = scn.wrist.mesh;
  let placed = false,
    live = false,
    pos = null;
  if (scn.xr) {
    for (const ray of scn.raysList) {
      if (scn.wristSlot !== undefined ? ray.index !== scn.wristSlot : ray.hand !== scn.wristHand)
        continue;
      if (!ray.live) continue;
      scn.wristTmp.setFromMatrixPosition(ray.ctrl.matrixWorld);
      pos = [scn.wristTmp.x, scn.wristTmp.y + 0.06, scn.wristTmp.z];
      live = true;
      break;
    }
  }
  const pl = scn.xr
    ? wristPlace(scn.wristPose, live, pos, performance.now())
    : { mode: 'view', pos: null };
  scn.wristMode = pl.mode;
  m.visible = wristShow(pl.mode).visible; // never hidden (lost = the view spot, as before the first attach)
  if (pl.pos) {
    m.position.set(pl.pos[0], pl.pos[1], pl.pos[2]);
    placed = true;
  }
  if (!placed) {
    scn.camera.getWorldPosition(scn.wristTmp);
    scn.camera.getWorldDirection(scn.wristFwd);
    scn.wristFwd.y = 0;
    if (scn.wristFwd.lengthSq() < 1e-6) scn.wristFwd.set(0, 0, -1);
    scn.wristFwd.normalize();
    const left = scn.tmpV3.set(scn.wristFwd.z, 0, -scn.wristFwd.x); // 90 degrees to the left of forward
    const sgn = scn.wristHand === 'right' ? -1 : 1;
    m.position
      .copy(scn.wristTmp)
      .addScaledVector(scn.wristFwd, 0.9 * Math.cos(0.45))
      .addScaledVector(left, sgn * 0.9 * Math.sin(0.45));
    m.position.y -= 0.42;
  }
  scn.camera.getWorldPosition(scn.wristTmp);
  m.lookAt(scn.wristTmp);
  scn.wrist.attached = placed;
  scn.wrist.mode = scn.wristMode;
}

export function wristNear(scn, pos, r = 0.07) {
  if (!scn.wrist || !Array.isArray(pos)) return false;
  return scn.wrist.mesh.position.distanceTo(scn.tmpVec2.set(pos[0], pos[1], pos[2])) <= r;
}

export function slotPos(scn, i) {
  if (!scn.xr) return null;
  const c = scn.renderer.xr.getController(i);
  c.updateMatrixWorld(true);
  const v = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld);
  return [v.x, v.y, v.z];
}
