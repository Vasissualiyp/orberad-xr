import { buildShape, disposeGroup, makePosGeo, pmMat, pushColour, syncObjects } from './layer.js';
import { refreshLabels } from './layerlabels.js';
import {
  ANCHOR_COLOUR,
  AXIS_COLOUR,
  BUILD,
  MARKER_COLOUR,
  appendCylinder,
  appendSphere,
  isNum,
  qnorm,
  qrot,
  resolveStatus,
  vec3,
} from './shapes.js';

// -- markers / anchors / tips -------------------------------------------------------------------------------------------
function appendColoured(ly, pos, colours, hex, fn) {
  const before = pos.length / 3;
  fn(pos);
  const after = pos.length / 3;
  for (let i = before; i < after; i++) pushColour(ly, colours, hex);
}

function rebuildMarkers(ly) {
  if (ly.markerMesh) {
    if (ly.markerMesh.geometry) ly.markerMesh.geometry.dispose();
    if (ly.markerMesh.parent) ly.markerMesh.parent.remove(ly.markerMesh);
    ly.markerMesh = null;
  }
  if (!ly.curMarkers.length) return;
  const pos = [],
    colours = [];
  for (const m of ly.curMarkers) {
    const hex = MARKER_COLOUR[m.kind] || MARKER_COLOUR.captured;
    appendColoured(ly, pos, colours, hex, (out) =>
      appendSphere(out, m.pos[0], m.pos[1], m.pos[2], 0.02, 8, 4),
    );
    appendColoured(ly, pos, colours, hex, (out) =>
      appendCylinder(out, m.pos, [m.pos[0], m.pos[1] + 0.3, m.pos[2]], 0.002, 4, true),
    );
  }
  if (!ly.markerMat)
    ly.markerMat = pmMat(ly, ly.THREE.MeshBasicMaterial, {
      color: '#ffffff',
      vertexColors: true,
      opacity: 0.95,
      depthWrite: false,
      side: ly.THREE.DoubleSide,
    });
  ly.markerMesh = new ly.THREE.Mesh(makePosGeo(ly, pos, colours), ly.markerMat);
  ly.markerMesh.renderOrder = 8;
  ly.markerMesh.raycast = () => {};
  ly.overlay.add(ly.markerMesh);
}

function rebuildAnchors(ly) {
  if (ly.anchorMesh) {
    if (ly.anchorMesh.geometry) ly.anchorMesh.geometry.dispose();
    if (ly.anchorMesh.parent) ly.anchorMesh.parent.remove(ly.anchorMesh);
    ly.anchorMesh = null;
  }
  if (!ly.curAnchors.length) return;
  const pos = [],
    colours = [];
  for (const a of ly.curAnchors) {
    const kindColour = ANCHOR_COLOUR[a.kind] || ANCHOR_COLOUR.session;
    for (let i = 0; i < 3; i++) {
      const dir = [0, 0, 0];
      dir[i] = 0.1;
      const d = qrot(a.rot, dir);
      const end = [a.pos[0] + d[0], a.pos[1] + d[1], a.pos[2] + d[2]];
      appendColoured(ly, pos, colours, AXIS_COLOUR[i], (out) =>
        appendCylinder(out, a.pos, end, 0.0025, 4),
      );
    }
    appendColoured(ly, pos, colours, kindColour, (out) =>
      appendSphere(out, a.pos[0], a.pos[1], a.pos[2], 0.006, 8, 4),
    );
  }
  if (!ly.anchorMat)
    ly.anchorMat = pmMat(ly, ly.THREE.MeshBasicMaterial, {
      color: '#ffffff',
      vertexColors: true,
      opacity: 0.95,
      depthWrite: false,
      side: ly.THREE.DoubleSide,
    });
  ly.anchorMesh = new ly.THREE.Mesh(makePosGeo(ly, pos, colours), ly.anchorMat);
  ly.anchorMesh.renderOrder = 8;
  ly.anchorMesh.raycast = () => {};
  ly.overlay.add(ly.anchorMesh);
}

// -- interface ----------------------------------------------------------------------------------------------------------
export function setTransform(ly, T, status) {
  if (ly.disposed) return;
  const nextT =
    T && Array.isArray(T.q) && Array.isArray(T.t) ? { q: qnorm(T.q), t: vec3(T.t) } : null;
  ly.curT = nextT;
  ly.curStatus = resolveStatus(status);
  if (ly.curT) {
    ly.root.visible = true;
    ly.root.position.set(ly.curT.t[0], ly.curT.t[1], ly.curT.t[2]);
    ly.root.quaternion.set(ly.curT.q[0], ly.curT.q[1], ly.curT.q[2], ly.curT.q[3]);
    ly.root.updateMatrix();
  } else {
    ly.root.visible = false;
  }
  const key = ly.curStatus.code + ':' + ly.curStatus.colour;
  if (key !== ly.statusKey) {
    ly.statusKey = key;
    ly.gizmoMat.color.set(ly.curStatus.colour);
    syncObjects(ly);
  }
  refreshLabels(ly);
}

export function setObjects(ly, objects, opts = {}) {
  if (ly.disposed) return;
  ly.rawObjects = Array.isArray(objects) ? objects.slice() : [];
  ly.curHover = opts && typeof opts.hoverId === 'string' ? opts.hoverId : null;
  ly.curSel = opts && typeof opts.selectedId === 'string' ? opts.selectedId : null;
  syncObjects(ly);
  refreshLabels(ly);
}

function clearGhost(ly) {
  if (!ly.ghost) return;
  disposeGroup(ly, ly.ghost.group);
  ly.ghost = null;
}

export function setGhost(ly, obj) {
  if (ly.disposed) return;
  if (!obj) {
    clearGhost(ly);
    return;
  }
  const kind = BUILD[obj.kind] ? obj.kind : 'cube';
  const key = [kind, obj.n, obj.created, ly.statusKey].join('|');
  if (!ly.ghost || ly.ghost.key !== key) {
    clearGhost(ly);
    const built = buildShape(ly, { kind, n: obj.n, created: obj.created }, true);
    ly.ghost = { key, group: built.group };
    ly.root.add(built.group);
  }
  ly.ghost.group.position.fromArray(vec3(obj.pos));
  ly.ghost.group.quaternion.fromArray(qnorm(obj.rot));
  ly.ghost.group.visible = true;
}

export function setMarkers(ly, list) {
  if (ly.disposed) return;
  const items = Array.isArray(list) ? list : [];
  const norm = [];
  for (const m of items) {
    if (!m || !isNum(m.i) || !Array.isArray(m.pos) || m.pos.length < 3) continue;
    if (!isNum(m.pos[0]) || !isNum(m.pos[1]) || !isNum(m.pos[2])) continue;
    const kind = m.kind === 'ghost' || m.kind === 'check' ? m.kind : 'captured';
    norm.push({
      i: m.i,
      pos: vec3(m.pos),
      kind,
      label: typeof m.label === 'string' ? m.label : '',
    });
  }
  const sig = norm.map((m) => `${m.i}|${m.kind}|${m.pos.join(',')}|${m.label}`).join(';');
  if (sig === ly.markerSig) return;
  ly.markerSig = sig;
  ly.curMarkers = norm;
  rebuildMarkers(ly);
  refreshLabels(ly);
}

function setPlumb(ly, pos) {
  if (!pos) {
    if (ly.plumbLine) ly.plumbLine.visible = false;
    if (ly.plumbCross) ly.plumbCross.visible = false;
    return;
  }
  if (!ly.plumbLine) {
    const g = new ly.THREE.BufferGeometry();
    g.setAttribute('position', new ly.THREE.BufferAttribute(new Float32Array(6), 3));
    ly.plumbLine = new ly.THREE.Line(
      g,
      pmMat(ly, ly.THREE.LineBasicMaterial, { color: '#ffffff', opacity: 0.6, depthWrite: false }),
    );
    ly.plumbLine.frustumCulled = false;
    ly.plumbLine.renderOrder = 10;
    ly.plumbLine.raycast = () => {};
    const cg = new ly.THREE.BufferGeometry();
    cg.setAttribute(
      'position',
      new ly.THREE.BufferAttribute(
        new Float32Array([-1, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 1, 0, -1, 0, 0, 1, 0]),
        3,
      ),
    );
    ly.plumbCross = new ly.THREE.LineSegments(
      cg,
      pmMat(ly, ly.THREE.LineBasicMaterial, { color: '#ffd166', opacity: 0.95, depthWrite: false }),
    );
    ly.plumbCross.frustumCulled = false;
    ly.plumbCross.renderOrder = 10;
    ly.plumbCross.raycast = () => {};
    ly.overlay.add(ly.plumbLine);
    ly.overlay.add(ly.plumbCross);
  }
  const a = ly.plumbLine.geometry.attributes.position;
  a.setXYZ(0, pos[0], pos[1], pos[2]);
  a.setXYZ(1, pos[0], 0, pos[2]);
  a.needsUpdate = true;
  ly.plumbLine.visible = true;
  ly.plumbCross.position.set(pos[0], pos[1], pos[2]);
  ly.plumbCross.scale.setScalar(Math.max(0.02, (ly.plumbCross.userData.r || 0.006) * 3));
  ly.plumbCross.visible = true;
}

export function setTip(ly, hand, pos, opts = {}) {
  if (ly.disposed) return;
  const key = hand == null ? '' : String(hand);
  if (
    !pos ||
    !Array.isArray(pos) ||
    pos.length < 3 ||
    !isNum(pos[0]) ||
    !isNum(pos[1]) ||
    !isNum(pos[2])
  ) {
    const old = ly.tips.get(key);
    if (old) {
      if (old.parent) old.parent.remove(old);
      ly.tips.delete(key);
      if (old.userData.plumb) setPlumb(ly, null);
    }
    return;
  }
  let mesh = ly.tips.get(key);
  if (!mesh) {
    if (!ly.tipGeo) ly.tipGeo = new ly.THREE.SphereGeometry(0.006, 12, 8);
    if (!ly.tipMat)
      ly.tipMat = pmMat(ly, ly.THREE.MeshBasicMaterial, {
        color: '#ffffff',
        opacity: 0.95,
        depthWrite: false,
        side: ly.THREE.DoubleSide,
      });
    mesh = new ly.THREE.Mesh(ly.tipGeo, ly.tipMat);
    mesh.renderOrder = 10;
    mesh.raycast = () => {};
    mesh.frustumCulled = false;
    ly.overlay.add(mesh);
    ly.tips.set(key, mesh);
  }
  mesh.position.set(pos[0], pos[1], pos[2]);
  const r = isNum(opts && opts.r) && opts.r > 0 ? opts.r : 0.006;
  mesh.scale.setScalar(r / 0.006);
  mesh.visible = true;
  mesh.userData.plumb = !!(opts && opts.plumb);
  if (ly.plumbCross) ly.plumbCross.userData.r = r;
  if (mesh.userData.plumb) setPlumb(ly, pos);
  else if (![...ly.tips.values()].some((m) => m.userData.plumb)) setPlumb(ly, null);
}

export function setAnchors(ly, list) {
  if (ly.disposed) return;
  const items = Array.isArray(list) ? list : [];
  const norm = [];
  for (const a of items) {
    if (!a || typeof a.id !== 'string' || !Array.isArray(a.pos) || a.pos.length < 3) continue;
    if (!isNum(a.pos[0]) || !isNum(a.pos[1]) || !isNum(a.pos[2])) continue;
    norm.push({
      id: a.id,
      pos: vec3(a.pos),
      rot: qnorm(a.rot),
      kind: a.kind === 'persistent' ? 'persistent' : 'session',
    });
  }
  const sig = norm.map((a) => `${a.id}|${a.kind}|${a.pos.join(',')}|${a.rot.join(',')}`).join(';');
  if (sig === ly.anchorSig) return;
  ly.anchorSig = sig;
  ly.curAnchors = norm;
  rebuildAnchors(ly);
  refreshLabels(ly);
}
