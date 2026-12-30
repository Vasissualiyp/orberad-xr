import { LABEL } from '../fleet/labels.js';
import { SCALE, nearestIdx } from '../grab/scale.js';
import { bodyLocal, worldOf } from './pick.js';
import { LABEL_MIN_M_PER_M } from './scene.js';
import { createPanel } from '../ui/panel.js';
import { TAG, tagSpec } from '../ui/tag.js';
import * as THREE from '../vendor/three.module.min.js';

export function beadLabels(scn) {
  let dirty = false;
  scn.camera.getWorldPosition(scn.tmpVec);
  const hoverG = new Set(
    [...scn.hovered.values()].filter((h) => h && h.kind === 'group').map((h) => h.id),
  );
  for (const sl of scn.labelSlots.values()) {
    if (!sl.bead) continue;
    const g = scn.groupMap.get(sl.bead),
      B = g ? scn.bodyOf[g.idx] : null;
    if (!g) continue;
    const c = B ? B.b.p : g.pos;
    scn.pv.set(c[0], c[1], c[2]);
    scn.world.localToWorld(scn.pv);
    const near = scn.pv.distanceTo(scn.tmpVec) < 1.2 || hoverG.has(g.id);
    const v = near ? 1 : 0;
    if (scn.labelA.aInfo.getY(sl.idx) !== v) {
      scn.labelA.aInfo.setY(sl.idx, v);
      dirty = true;
    }
  }
  if (dirty) scn.labelA.aInfo.needsUpdate = true;
}

export function lodPickable(scn) {
  const items = scn.fleetItems.agents;
  if (items.length <= SCALE.lodNear) {
    for (const it of items) it.far = false;
    return;
  }
  scn.camera.getWorldPosition(scn.tmpVec);
  const eye = [scn.tmpVec.x, scn.tmpVec.y, scn.tmpVec.z];
  const keep = new Set(
    nearestIdx(
      items.map((it) => worldOf(scn, it, it.local, it.gph, it.ph, it.pos)),
      eye,
      SCALE.lodNear,
    ),
  );
  items.forEach((it, i) => {
    it.far = !keep.has(i);
  });
}

// the cap (em height in metres) of a distance-scaled label: at least 1 degree seen from the head (0.0175 m per metre), at most 0.09 m
export const labelCap = (scn, cap, pos, head) =>
  Math.min(
    0.09,
    Math.max(
      cap,
      LABEL_MIN_M_PER_M * Math.hypot(pos[0] - head.x, pos[1] - head.y, pos[2] - head.z),
    ),
  );

export function setLabelState(
  scn,
  { labels: show0 = [], hoverIds = [], projects: showP0 = [] } = {},
) {
  const show = new Set(show0);
  const showProj = new Set(showP0);
  const first = [...hoverIds].find((id) => scn.agentMap.has(id)) || null;
  let dirty = false;
  for (const sl of scn.labelSlots.values()) {
    if (sl.agent) {
      const v = show.has(sl.agent) && sl.agent !== first ? 1 : 0;
      // the frame loop fades toward the target over LABEL.fadeMs (labelFade); a hidden slot that was never shown snaps
      if (sl.tgt == null) {
        sl.tgt = v;
        if (scn.labelA.aInfo.getY(sl.idx) !== v) {
          scn.labelA.aInfo.setY(sl.idx, v);
          dirty = true;
        }
      } // a fresh slot (rebuild) snaps
      else if (sl.tgt !== v) {
        sl.tgt = v;
        scn.labelFading = true;
      }
    } else if (sl.project) {
      const v = showProj.has(sl.project) ? 1 : 0;
      if (scn.labelA.aInfo.getY(sl.idx) !== v) {
        scn.labelA.aInfo.setY(sl.idx, v);
        dirty = true;
      }
    }
  }
  if (dirty) scn.labelA.aInfo.needsUpdate = true;
  if (!first) {
    if (scn.tag) scn.tag.mesh.visible = false;
    return;
  }
  const a = scn.agentMap.get(first);
  if (!scn.tag) {
    scn.tag = createPanel({ id: 'xr-tag', w: TAG.w, h: TAG.h, kind: 'tag', THREE });
    scn.tag.mesh.renderOrder = 9;
    scn.tag.mesh.raycast = () => {};
    scn.tag.setAniso(scn.maxAniso);
    scn.world.add(scn.tag.mesh);
  }
  scn.tag.draw(tagSpec(a, scn.tag.measureFn));
  scn.tagAgent = a;
  placeTag(scn);
  scn.tag.mesh.visible = true;
}

export function labelFade(scn, dt) {
  scn.LBL_FAR.value.set(LABEL.nearM, LABEL.farM, LABEL.farSize, LABEL.farAlpha);
  if (!scn.labelFading) return;
  const step = LABEL.fadeMs > 0 && !scn.reducedMotion ? (dt * 1000) / LABEL.fadeMs : 1;
  let busy = false,
    dirty = false;
  for (const sl of scn.labelSlots.values()) {
    if (!sl.agent || sl.tgt == null) continue;
    const y = scn.labelA.aInfo.getY(sl.idx);
    if (y === sl.tgt) continue;
    const ny = sl.tgt > y ? Math.min(sl.tgt, y + step) : Math.max(sl.tgt, y - step);
    scn.labelA.aInfo.setY(sl.idx, ny);
    dirty = true;
    if (ny !== sl.tgt) busy = true;
  }
  if (dirty) scn.labelA.aInfo.needsUpdate = true;
  scn.labelFading = busy;
}

function placeTag(scn) {
  const a = scn.tagAgent;
  if (!scn.tag || !a) return;
  const sc = bodyLocal(scn, a.body[0], a.body[1], a.pos, scn.tagOut, 'agent:' + a.id);
  scn.tag.mesh.position.set(scn.tagOut[0], scn.tagOut[1] + a.r * sc + 0.1, scn.tagOut[2]);
}

// -- frame loop -------------------------------------------------------------------------------------------------
function updateCameraMatrices(scn) {
  scn.camera.updateMatrixWorld();
}

export function tick(scn, t) {
  if (scn.lastFrameT) {
    const dt = t - scn.lastFrameT;
    if (dt > 0 && dt < 2000) {
      scn.frameTimes.push(dt);
      if (scn.frameTimes.length > 300) scn.frameTimes.shift();
    }
  }
  scn.lastFrameT = t;
}

export function updateBillboards(scn) {
  if (!(scn.tag && scn.tag.mesh.visible)) return;
  placeTag(scn);
  scn.camera.getWorldPosition(scn.bbHead);
  scn.world.updateMatrixWorld();
  const hl = scn.world.worldToLocal(scn.bbLocal.copy(scn.bbHead));
  const p = scn.tag.mesh.position;
  scn.tag.mesh.rotation.set(0, Math.atan2(hl.x - p.x, hl.z - p.z), 0);
}

export function setErrorHook(scn, fn) {
  scn.errHook = typeof fn === 'function' ? fn : null;
}

export function setLite(scn, v, why = 'manual') {
  scn.lite = !!v;
  scn.motes.visible = !scn.lite;
  scn.HAZE_U.uHaze.value = scn.lite ? 0 : 1;
  // lite mode also drops the panels' 4-tap supersample and the labels' to one tap
  scn.labels.material.uniforms.uSs.value = scn.lite ? 1 : 4;
  for (const pn of scn.panels.values())
    if (typeof pn.setSharp === 'function') pn.setSharp(scn.lite ? 1 : 4);
  if (scn.liteHook) {
    try {
      scn.liteHook(scn.lite, why);
    } catch {
      /* ignore */
    }
  }
}
