import { countLayer } from '../kernel/perf.js';
import * as zo from './zorder.js';

export function zorderSet(scn, on) {
  scn.zoOn = !!on;
  scn.zoFrame = 0;
  const f = on ? zo.FLEET : scn.OLD_FLEET;
  scn.shells.renderOrder = f.shell;
  scn.threads.renderOrder = f.thread;
  scn.auras.renderOrder = f.aura;
  scn.glyphs.renderOrder = f.glyph;
  scn.labels.renderOrder = f.label;
  if (!on)
    scn.scene.traverse((o) => {
      if (o.userData.zcls) o.renderOrder = o.userData.zo0;
    });
}

export function zorderPass(scn, force) {
  if (!scn.zoOn || (!force && scn.zoFrame++ % 10 !== 0)) return;
  scn.camera.getWorldPosition(scn._ze);
  const eye = [scn._ze.x, scn._ze.y, scn._ze.z];
  const shellList = [];
  scn.dyn.updateMatrixWorld();
  for (let i = 0; i < scn.shells.count; i++) {
    scn.shells.getMatrixAt(i, scn._zm);
    scn._zm.premultiply(scn.dyn.matrixWorld);
    scn._zv.setFromMatrixPosition(scn._zm);
    const r = Math.hypot(scn._zm.elements[0], scn._zm.elements[1], scn._zm.elements[2]);
    if (r > 1e-4) shellList.push({ c: [scn._zv.x, scn._zv.y, scn._zv.z], r });
  }
  scn.scene.traverse((o) => {
    const m = o.material;
    if (!m || (o.isInstancedMesh && o.parent === scn.dyn)) return;
    if (Array.isArray(m)) return;
    if (o.userData.zo0 === undefined) {
      const cls = zo.classify({
        transparent: m.transparent,
        renderOrder: o.renderOrder,
        depthTest: m.depthTest,
        depthWrite: m.depthWrite,
      });
      o.userData.zo0 = cls ? o.renderOrder : -1;
      o.userData.zcls = cls;
    }
    const cls = o.userData.zcls;
    if (!cls) return;
    let front = false;
    if (cls === 'near' && shellList.length) {
      o.getWorldPosition(scn._zv);
      front = zo.glassInFront(eye, [scn._zv.x, scn._zv.y, scn._zv.z], shellList);
    }
    o.renderOrder = zo.orderFor(cls, o.userData.zo0, front);
  });
}

const bareKeep = (scn, o) =>
  o === scn.rayGroup ||
  (scn.wrist && o === scn.wrist.mesh) ||
  scn.raysList.some((r) => r.ctrl === o);

export function bareApply(scn) {
  for (const o of scn.scene.children) {
    if (bareKeep(scn, o)) continue;
    if (!scn.bareSaved.has(o)) scn.bareSaved.set(o, o.visible);
    o.visible = false;
  }
}

export function setBare(scn, on) {
  on = !!on;
  if (on === scn.bare) return scn.bare;
  scn.bare = on;
  if (scn.bare) bareApply(scn);
  else {
    for (const [o, v] of scn.bareSaved) o.visible = v;
    scn.bareSaved.clear();
  }
  return scn.bare;
}

function isoHide(scn, o) {
  if (!o) return;
  if (!scn.isoSaved.has(o)) scn.isoSaved.set(o, o.visible);
  o.visible = false;
}

function isoRestore(scn, o) {
  if (!scn.isoSaved.has(o)) return;
  o.visible = scn.isoSaved.get(o);
  scn.isoSaved.delete(o);
}

export function isoApply(scn) {
  if (!scn.iso) return;
  const keep = new Set();
  if (scn.iso.fleet) {
    isoHide(scn, scn.dyn);
    keep.add(scn.dyn);
    if (scn.tag) {
      isoHide(scn, scn.tag.mesh);
      keep.add(scn.tag.mesh);
    }
    for (const g of scn.ghosts.values()) {
      isoHide(scn, g.group);
      keep.add(g.group);
    }
    for (const ar of scn.arrows) {
      isoHide(scn, ar.g);
      keep.add(ar.g);
    }
    scn.motes.visible = false;
  } else scn.motes.visible = !scn.lite;
  for (const id of scn.iso.panels) {
    const pn = scn.panels.get(id);
    if (pn && pn.mesh) {
      isoHide(scn, pn.mesh);
      keep.add(pn.mesh);
    }
  }
  for (const o of [...scn.isoSaved.keys()]) if (!keep.has(o)) isoRestore(scn, o);
}

export function setIsolation(scn, spec) {
  const next =
    spec && typeof spec === 'object'
      ? { fleet: !!spec.fleet, panels: new Set(spec.panels ? [...spec.panels] : []) }
      : null;
  const was = scn.iso;
  scn.iso = next;
  if (scn.iso) isoApply(scn);
  else if (was) {
    for (const o of [...scn.isoSaved.keys()]) isoRestore(scn, o);
    scn.motes.visible = !scn.lite;
  }
  return scn.iso ? { fleet: scn.iso.fleet, panels: [...scn.iso.panels] } : null;
}

export const isolation = (scn) =>
  scn.iso ? { fleet: scn.iso.fleet, panels: [...scn.iso.panels] } : null;

export const isolated = (scn, id) => !!(scn.iso && scn.iso.panels.has(id));

// test/diagnostic: what is really drawn (render level): the fleet root, the hover tag, the named panels' meshes and every per-kind group
export function isolationInfo(scn) {
  const groups = [];
  scn.scene.traverse((o) => {
    if (o.name && o.name.startsWith('kind-'))
      groups.push({ name: o.name, visible: o.visible !== false });
  });
  const pv = {};
  for (const [id, pn] of scn.panels) pv[id] = !!(pn.mesh && pn.mesh.visible !== false);
  return {
    fleet: scn.dyn.visible !== false,
    tag: !!(scn.tag && scn.tag.mesh.visible),
    panels: pv,
    kinds: groups,
  };
}

export function preUpload(scn) {
  let n = 0;
  const touch = (t) => {
    if (!t || !t.isTexture || scn.upSeen.get(t) === t.version) return;
    scn.upSeen.set(t, t.version);
    try {
      scn.renderer.initTexture(t);
      n++;
    } catch {
      /* the render will upload it */
    }
  };
  for (const pn of scn.panels.values()) {
    if (!pn.mesh || !pn.mesh.visible) continue;
    pn.mesh.traverse((o) => {
      if (o.visible !== false && o.material && o.material.map) touch(o.material.map);
    });
  }
  touch(scn.atlas.texture);
  return n;
}

// compile every program and upload every panel texture BEFORE the first XR frame (page/hello.js calls it just before the
// animation loop starts), so the 0.2-1.5 s first-frame gaps happen while the session is still being set up
export function prewarm(scn) {
  let compiled = true;
  try {
    scn.renderer.compile(scn.scene, scn.camera);
  } catch {
    compiled = false;
  }
  for (const pn of scn.panels.values())
    if (pn.mesh)
      pn.mesh.traverse((o) => {
        if (o.material && o.material.map) scn.upSeen.delete(o.material.map);
      });
  scn.upSeen.delete(scn.atlas.texture);
  const prev = new Map();
  for (const pn of scn.panels.values())
    if (pn.mesh) {
      prev.set(pn.mesh, pn.mesh.visible);
      pn.mesh.visible = true;
    }
  const textures = preUpload(scn);
  for (const [m, v] of prev) m.visible = v;
  return Promise.resolve({ compiled, textures });
}

export function countLayers(scn) {
  // fleet = the fleet root (`dyn`); panels = every panel mesh; room: the room kinds add their objects straight to `world`, there is no
  // root of their own to count (follow-up: give the room kinds one), so it is reported as null
  scn.layersLast = {
    fleet: countLayer([scn.dyn]),
    panels: countLayer([...scn.panels.values()].map((pn) => pn.mesh).filter(Boolean)),
    room: null,
  };
}
