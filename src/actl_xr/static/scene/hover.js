import { bound } from '../kernel/bound.js';
import { D } from '../kernel/dims.js';
import { ghostSpec } from './ghost.js';
import { HL, encode, shellLevels } from './hl.js';
import * as look from './look.js';
import { disposeObject, hexRgb, hitKey } from './scene.js';
import { update } from './update.js';
import * as THREE from '../vendor/three.module.min.js';

function fleetHoverSets(scn) {
  const agents = new Set(),
    groupsH = new Set(),
    projectsH = new Set();
  for (const hit of scn.hovered.values()) {
    if (!hit) continue;
    if (hit.kind === 'agent') agents.add(hit.id);
    else if (hit.kind === 'group') groupsH.add(hit.id);
    else if (hit.kind === 'project') projectsH.add(hit.id);
  }
  return { agents, groupsH, projectsH };
}

export function setLock(scn, hand, obj) {
  if (obj) scn.locks.set(hand, { kind: obj.kind, id: obj.id });
  else scn.locks.delete(hand);
  applyFlags(scn);
}

export function applyFlags(scn) {
  const { agents, groupsH, projectsH } = fleetHoverSets(scn);
  for (const l of scn.locks.values()) {
    if (l.kind === 'agent') agents.add(l.id);
    else if (l.kind === 'group') groupsH.add(l.id);
    else if (l.kind === 'project') projectsH.add(l.id);
  }
  const lockedG = new Set(
    [...scn.locks.values()].filter((l) => l.kind === 'group').map((l) => l.id),
  );
  const lockedA = new Set(
    [...scn.locks.values()].filter((l) => l.kind === 'agent').map((l) => l.id),
  );
  let dirtyA = false,
    dirtyG = false,
    dirtyP = false;
  for (const a of scn.agentMap.values()) {
    const w = (agents.has(a.id) ? 1 : 0) + (scn.selectedIds.has(a.id) || lockedA.has(a.id) ? 2 : 0);
    if (a.flags === w) continue;
    a.flags = w;
    dirtyA = true;
    (a.octa ? scn.octaA : scn.orbA).aInfo.setW(a.mi, w);
    scn.auraA.aInfo.setW(a.idx, w);
    for (const gi of a.glyphIdx) scn.glyphA.aInfo.setW(gi, w);
  }
  // group glass highlight levels from every hand's hover hit, tip target and lock
  const levels = shellLevels([...scn.hovered.values(), ...scn.locks.values()], {
    gidOfAgent: (id) => {
      const a = scn.agentMap.get(id);
      return a ? a.gid : null;
    },
    gidOfProject: (id) => {
      const p = scn.projectMap.get(id) || scn.projectMap.get(String(id).replace(/^fold:/, ''));
      return p ? p.gid : null;
    },
  });
  scn.currentLevels = levels;
  for (const g of scn.groupMap.values()) {
    const lvl = levels.get(g.id) || 0;
    const h = HL.on ? encode(lvl) : groupsH.has(g.id) ? 1 : 0;
    const z = HL.on ? (g.sel ? 1 : 0) : g.sel || lockedG.has(g.id) ? 1 : 0;
    if (g.hover === h && g.lockZ === z) continue;
    g.hover = h;
    g.lockZ = z;
    dirtyG = true;
    scn.shellA.aMood.setY(g.idx, h);
    scn.shellA.aMood.setZ(g.idx, z);
  }
  for (const p of scn.projectMap.values()) {
    if (p.idx < 0) continue;
    const h = projectsH.has(p.id) ? 1 : 0;
    if (p.hover === h) continue;
    p.hover = h;
    dirtyP = true;
    scn.crystalA.aInfo.setW(p.idx, h);
  }
  if (dirtyA) {
    scn.orbA.aInfo.needsUpdate = true;
    scn.octaA.aInfo.needsUpdate = true;
    scn.auraA.aInfo.needsUpdate = true;
    scn.glyphA.aInfo.needsUpdate = true;
  }
  if (dirtyG) scn.shellA.aMood.needsUpdate = true;
  if (dirtyP) scn.crystalA.aInfo.needsUpdate = true;
}

export function panelPoint(scn, id, origin, dir) {
  const p = scn.panels.get(id);
  if (!p || !p.mesh) return null;
  p.mesh.updateMatrixWorld(true);
  scn.ppInv.copy(p.mesh.matrixWorld).invert();
  scn.ppO.set(origin[0], origin[1], origin[2]).applyMatrix4(scn.ppInv);
  scn.ppD
    .set(origin[0] + dir[0], origin[1] + dir[1], origin[2] + dir[2])
    .applyMatrix4(scn.ppInv)
    .sub(scn.ppO);
  if (Math.abs(scn.ppD.z) < 1e-6) return null;
  const t = -scn.ppO.z / scn.ppD.z;
  const lx = scn.ppO.x + t * scn.ppD.x,
    ly = scn.ppO.y + t * scn.ppD.y;
  return { x: (lx / p.w + 0.5) * p.W, y: (0.5 - ly / p.h) * p.H };
}

export function setHover(scn, hand, hit) {
  const k = hitKey(hit);
  if (scn.hoverKeys.get(hand) === k) {
    scn.hovered.set(hand, hit || null);
    return;
  }
  scn.hoverKeys.set(hand, k);
  scn.hovered.set(hand, hit || null);
  const was = scn.panelHover.get(hand);
  const now = hit && hit.kind === 'button' && hit.panel ? hit.panel : null;
  if (was && was !== now) {
    const p = scn.panels.get(was);
    if (p && p.setHover) p.setHover(hand, null);
  }
  if (now) {
    const p = scn.panels.get(now);
    if (p && p.setHover) p.setHover(hand, hit.button);
    scn.panelHover.set(hand, now);
  } else scn.panelHover.delete(hand);
  // the panel a ray is on at all (its background too), for owners that colour what the panel acts on
  const wasP = scn.panelPointed.get(hand) || null;
  const nowP =
    hit && hit.kind === 'button' && hit.panel
      ? hit.panel
      : hit && hit.kind === 'panel' && typeof hit.id === 'string'
        ? hit.id
        : null;
  if (wasP !== nowP) {
    if (wasP) {
      const p = scn.panels.get(wasP);
      if (p && p.setPointed) p.setPointed(hand, false);
    }
    if (nowP) {
      const p = scn.panels.get(nowP);
      if (p && p.setPointed) p.setPointed(hand, true);
      scn.panelPointed.set(hand, nowP);
    } else scn.panelPointed.delete(hand);
  }
  applyFlags(scn);
}

export function setSelected(scn, ids) {
  scn.selectedIds = new Set(Array.isArray(ids) ? ids : []);
  applyFlags(scn);
}

const ghostMat = (scn, colour, opacity, depthWrite = false) =>
  new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite });

const ghex = (scn, v) =>
  Math.max(0, Math.min(255, Math.round(v * 255)))
    .toString(16)
    .padStart(2, '0');

// an agent or crystal ghost is drawn as itself from ghost.ghostSpec (orb / master octahedron + glyph + state ring; crystal).
function buildGhost(scn, kind, id, scale = 1) {
  const g = new THREE.Group();
  if (kind === 'agent') {
    const a = scn.agentMap.get(id);
    const spec = ghostSpec(
      'agent',
      {
        shape: a && a.octa ? 'octa' : 'orb',
        r: a ? a.r : D.orbR,
        hostColour: a ? a.hostColour : null,
        kind: a ? a.kind : null,
        state: a ? a.state : null,
      },
      { scale },
    );
    if (spec) {
      const geo =
        spec.shape === 'octa'
          ? new THREE.OctahedronGeometry(spec.r, 0)
          : new THREE.SphereGeometry(spec.r, 24, 16);
      g.add(
        new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            color: spec.colour,
            transparent: true,
            opacity: spec.opacity,
            depthWrite: true,
          }),
        ),
      );
      const gc = hexRgb(spec.colour).map((v) => v * 0.7 + 0.3);
      const gGeo = new THREE.PlaneGeometry(spec.glyph.size, spec.glyph.size);
      const uv = gGeo.attributes.uv,
        [u0, v0, du, dv] = look.cellRect(spec.glyph.cell);
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * du, v0 + uv.getY(i) * dv);
      uv.needsUpdate = true;
      const gm = new THREE.Mesh(
        gGeo,
        new THREE.MeshBasicMaterial({
          map: scn.glyphTex,
          transparent: true,
          depthWrite: false,
          color: '#' + gc.map(bound(scn, ghex)).join(''),
        }),
      );
      gm.position.set(0, 0, spec.glyph.z);
      g.add(gm);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(spec.ring.r, spec.ring.tube, 8, 40),
        ghostMat(scn, spec.ring.colour, 0.7),
      );
      g.add(ring);
    }
  } else if (kind === 'group') {
    const grp = scn.groupMap.get(id);
    const r = grp ? grp.r : 0.4;
    const col = grp ? grp.colour : '#9ecbff';
    g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), ghostMat(scn, col, 0.12)));
    const w = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.SphereGeometry(r, 16, 10)),
      new THREE.LineBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      }),
    );
    g.add(w);
  } else if (kind === 'project') {
    const p = scn.projectMap.get(id);
    const grp = p ? scn.groupMap.get(p.gid) : null;
    const spec = ghostSpec('project', { colour: grp ? grp.colour : null }, { scale });
    if (spec) {
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(spec.r, 0),
        new THREE.MeshBasicMaterial({
          color: spec.colour,
          transparent: true,
          opacity: spec.opacity,
          depthWrite: true,
        }),
      );
      m.scale.y = spec.sy;
      g.add(m);
    }
  } else if (kind === 'panel') {
    const ph = scn.panels.get(id);
    const w = ph ? ph.mesh.geometry.parameters.width * ph.mesh.scale.x : 0.6;
    const h = ph ? ph.mesh.geometry.parameters.height * ph.mesh.scale.y : 0.75;
    g.add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({
          color: '#7c9cff',
          transparent: true,
          opacity: 0.3,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      ),
    );
  } else {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), ghostMat(scn, '#9ecbff', 0.45)));
  }
  g.traverse((o) => {
    o.renderOrder = 7;
    o.raycast = () => {};
  });
  return g;
}

export function setGhostRot(scn, hand, q) {
  const cur = scn.ghosts.get(hand);
  if (cur && Array.isArray(q)) cur.group.quaternion.set(q[0], q[1], q[2], q[3]);
}

export function setGhost(scn, hand, obj, pos) {
  let cur = scn.ghosts.get(hand);
  if (!obj) {
    if (cur) {
      scn.scene.remove(cur.group);
      disposeObject(cur.group);
      scn.ghosts.delete(hand);
    }
    return;
  }
  const raw = Number(obj.scale);
  const scale = Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 1;
  const key = obj.kind + ':' + obj.id + ':' + scale.toFixed(2);
  if (!cur || cur.key !== key) {
    if (cur) {
      scn.scene.remove(cur.group);
      disposeObject(cur.group);
    }
    const group = buildGhost(scn, obj.kind, obj.id, scale);
    scn.scene.add(group);
    cur = { key, group };
    scn.ghosts.set(hand, cur);
  }
  if (pos) cur.group.position.set(pos[0], pos[1], pos[2]);
  scn.camera.updateMatrixWorld();
  scn.camera.getWorldPosition(scn.camPos);
  cur.group.lookAt(scn.camPos);
}

export const isCarried = (scn, kind, id) => scn.carriedSet.has(kind + ':' + id);

export function setCarried(scn, list) {
  const next = new Set();
  for (const e of Array.isArray(list) ? list : [])
    if (e && e.kind && e.id != null) next.add(e.kind + ':' + e.id);
  let same = next.size === scn.carriedSet.size;
  if (same)
    for (const k of next)
      if (!scn.carriedSet.has(k)) {
        same = false;
        break;
      }
  if (same) return;
  scn.carriedSet = next;
  if (scn.lastModel) update(scn, scn.lastModel, scn.lastOpts);
}

export function setArrow(scn, i, a, now = globalThis.performance ? performance.now() : Date.now()) {
  const ar = scn.arrows[i];
  if (!ar) return;
  if (a && Array.isArray(a.origin) && Array.isArray(a.dir) && a.len > 0) {
    const head = Math.min(0.06, a.len * 0.35);
    ar.g.position.set(a.origin[0], a.origin[1], a.origin[2]);
    ar.g.quaternion.setFromUnitVectors(scn.arrowUp, scn.arrowDir.set(a.dir[0], a.dir[1], a.dir[2]));
    ar.shaft.scale.set(1, a.len - head, 1);
    ar.head.position.y = a.len - head;
    ar.head.scale.set(1, head, 1);
    if (ar.kind !== a.kind) {
      ar.mat.color.setHex(scn.ARROW_COL[a.kind] || scn.ARROW_COL.nudge);
      ar.kind = a.kind;
    }
    ar.mat.opacity = 0.9;
    ar.g.visible = true;
    ar.on = true;
    ar.offAt = 0;
    ar.last = a;
    return;
  }
  if (!ar.g.visible) return;
  if (ar.on) {
    ar.on = false;
    ar.offAt = now;
  }
  const t = (now - ar.offAt) / 200;
  if (t >= 1) {
    ar.g.visible = false;
    ar.last = null;
  } else ar.mat.opacity = 0.9 * (1 - t);
}
