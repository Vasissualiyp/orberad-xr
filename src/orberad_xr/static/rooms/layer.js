import { bound } from '../kernel/bound.js';
import {
  setAnchors,
  setGhost,
  setMarkers,
  setObjects,
  setTip,
  setTransform,
} from './layermarks.js';
import {
  AXIS_COLOUR,
  BOUNDS,
  BUILD,
  appendCylinder,
  appendSphere,
  applyT,
  boundsOfKind,
  invApplyT,
  isNum,
  mixHex,
  qinv,
  qnorm,
  qrot,
  rayBox,
  resolveStatus,
  vec3,
} from './shapes.js';

export function pmMat(ly, Ctor, params) {
  return new Ctor({ ...ly.PM, transparent: true, depthWrite: false, ...params });
}

function colourOf(ly, hex) {
  if (!ly.colourCache.has(hex)) ly.colourCache.set(hex, new ly.THREE.Color(hex));
  return ly.colourCache.get(hex);
}

export function pushColour(ly, out, hex) {
  const c = colourOf(ly, hex);
  out.push(c.r, c.g, c.b);
}

export function makePosGeo(ly, positions, colours) {
  const geo = new ly.THREE.BufferGeometry();
  geo.setAttribute('position', new ly.THREE.BufferAttribute(new Float32Array(positions), 3));
  if (colours)
    geo.setAttribute('color', new ly.THREE.BufferAttribute(new Float32Array(colours), 3));
  return geo;
}

function makeMesh(
  ly,
  positions,
  { colour = '#dfe5f0', opacity = 0.5, vertexColors = false, colours = null } = {},
) {
  const geo = makePosGeo(ly, positions, vertexColors ? colours : null);
  const mat = pmMat(ly, ly.THREE.MeshBasicMaterial, {
    color: vertexColors ? '#ffffff' : colour,
    vertexColors: !!vertexColors,
    opacity,
    depthWrite: false,
    side: ly.THREE.DoubleSide,
  });
  const mesh = new ly.THREE.Mesh(geo, mat);
  mesh.renderOrder = 6;
  mesh.raycast = () => {};
  return mesh;
}

function makeLines(
  ly,
  lines,
  { colour = '#e6e9ef', opacity = 0.95, vertexColors = false, colours = null, dashed = false } = {},
) {
  const geo = makePosGeo(ly, lines, vertexColors ? colours : null);
  const Ctor = dashed ? ly.THREE.LineDashedMaterial : ly.THREE.LineBasicMaterial;
  const params = {
    color: vertexColors ? '#ffffff' : colour,
    vertexColors: !!vertexColors,
    opacity,
    depthWrite: false,
  };
  if (dashed) {
    params.dashSize = 0.02;
    params.gapSize = 0.012;
    params.scale = 1;
  }
  const mat = pmMat(ly, Ctor, params);
  const line = new ly.THREE.LineSegments(geo, mat);
  if (dashed && typeof line.computeLineDistances === 'function') line.computeLineDistances();
  line.renderOrder = 7;
  line.raycast = () => {};
  return line;
}

export function statusColour(ly) {
  return ly.curStatus.colour;
}

function needsDash(ly) {
  return ly.curStatus.code === 'needs-check' || ly.curStatus.code === 'unaligned';
}

export function tintFor(ly, o) {
  let c = statusColour(ly);
  if (ly.curHover === o.id) c = mixHex(c, '#ffffff', 0.45);
  if (ly.curSel === o.id) c = '#ffffff';
  return c;
}

// -- vertex colours -----------------------------------------------------------------------------------------------------
function vertexColours(ly, kind, positions, tint) {
  const out = [];
  const count = positions.length / 3;
  if (kind === 'axes') {
    for (let i = 0; i < count; i++) {
      const x = positions[i * 3],
        y = positions[i * 3 + 1],
        z = positions[i * 3 + 2];
      if (Math.hypot(x, y, z) <= 0.012) {
        pushColour(ly, out, '#e6e9ef');
        continue;
      }
      const ax = Math.abs(x),
        ay = Math.abs(y),
        az = Math.abs(z);
      if (ax >= ay && ax >= az) pushColour(ly, out, AXIS_COLOUR[0]);
      else if (ay >= az) pushColour(ly, out, AXIS_COLOUR[1]);
      else pushColour(ly, out, AXIS_COLOUR[2]);
    }
    return out;
  }
  if (kind === 'pillar') {
    for (let i = 0; i < count; i++)
      pushColour(ly, out, Math.floor(i / 36) % 2 === 0 ? '#dfe5f0' : '#8792a6');
    return out;
  }
  if (kind === 'pin') {
    for (let i = 0; i < count; i++) {
      const x = positions[i * 3],
        y = positions[i * 3 + 1] - 0.15,
        z = positions[i * 3 + 2];
      pushColour(ly, out, Math.hypot(x, y, z) <= 0.0105 ? tint : '#dfe5f0');
    }
    return out;
  }
  return null;
}

function gridLineColours(ly, lines, tint) {
  const base = colourOf(ly, tint);
  const white = colourOf(ly, '#ffffff');
  const out = [];
  const push = (c) => out.push(c.r, c.g, c.b);
  const minor = base.clone().multiplyScalar(0.45);
  const major = base.clone().lerp(white, 0.18);
  const centre = base.clone().lerp(white, 0.5);
  const perimeter = base.clone().multiplyScalar(0.55);
  const half = (v) => Math.abs(v / 0.5 - Math.round(v / 0.5)) < 1e-6;
  for (let i = 0; i + 5 < lines.length; i += 6) {
    const x0 = lines[i],
      z0 = lines[i + 2],
      x1 = lines[i + 3],
      z1 = lines[i + 5];
    const dx = Math.abs(x1 - x0),
      dz = Math.abs(z1 - z0);
    let c;
    if (dx < 1e-6 && dz > 1e-6) c = Math.abs(x0) < 1e-6 ? centre : half(x0) ? major : minor;
    else if (dz < 1e-6 && dx > 1e-6) c = Math.abs(z0) < 1e-6 ? centre : half(z0) ? major : minor;
    else c = perimeter;
    push(c);
    push(c);
  }
  return out;
}

// -- objects ------------------------------------------------------------------------------------------------------------
export function buildShape(ly, o, isGhost) {
  const kind = BUILD[o.kind] ? o.kind : 'cube';
  const data = BUILD[kind]({});
  const group = new ly.THREE.Group();
  const tint = isGhost ? statusColour(ly) : tintFor(ly, o);
  const dashed = needsDash(ly);
  const ghostOp = isGhost ? 0.45 : null;
  const op = (v) => (ghostOp != null ? ghostOp : v);
  if (kind === 'grid') {
    const colours = gridLineColours(ly, data.lines, tint);
    if (data.lines.length)
      group.add(
        makeLines(ly, data.lines, {
          opacity: op(0.3),
          vertexColors: true,
          colours,
          dashed,
        }),
      );
    return { group, kind };
  }
  const vcKinds = kind === 'axes' || kind === 'pillar' || kind === 'pin';
  const colours = vcKinds ? vertexColours(ly, kind, data.positions, tint) : null;
  if (kind === 'cube') {
    if (data.positions.length)
      group.add(makeMesh(ly, data.positions, { colour: '#dfe5f0', opacity: op(0.22) }));
    if (data.lines.length)
      group.add(makeLines(ly, data.lines, { colour: tint, opacity: op(0.95), dashed }));
  } else if (kind === 'axes') {
    if (data.positions.length)
      group.add(makeMesh(ly, data.positions, { vertexColors: true, colours, opacity: op(0.95) }));
  } else if (kind === 'ruler') {
    if (data.positions.length)
      group.add(makeMesh(ly, data.positions, { colour: '#dfe5f0', opacity: op(0.5) }));
    if (data.lines.length)
      group.add(makeLines(ly, data.lines, { colour: tint, opacity: op(0.95), dashed }));
  } else if (kind === 'pillar') {
    if (data.positions.length)
      group.add(makeMesh(ly, data.positions, { vertexColors: true, colours, opacity: op(0.55) }));
  } else if (kind === 'pin') {
    if (data.positions.length)
      group.add(makeMesh(ly, data.positions, { vertexColors: true, colours, opacity: op(0.95) }));
  } else {
    if (data.positions.length)
      group.add(makeMesh(ly, data.positions, { colour: '#dfe5f0', opacity: op(0.4) }));
    if (data.lines.length)
      group.add(makeLines(ly, data.lines, { colour: tint, opacity: op(0.95), dashed }));
  }
  return { group, kind };
}

function normObj(ly, raw) {
  return {
    id: raw.id,
    kind: BUILD[raw.kind] ? raw.kind : 'cube',
    n: isNum(raw.n) ? raw.n : 1,
    pos: vec3(raw.pos),
    rot: qnorm(raw.rot),
    created: typeof raw.created === 'string' ? raw.created : '',
    label: typeof raw.label === 'string' ? raw.label : '',
    ref: !!raw.ref,
  };
}

function objSig(ly, o) {
  return [
    o.id,
    o.kind,
    o.n,
    o.label,
    o.created,
    o.ref ? 1 : 0,
    o.pos.join(','),
    o.rot.join(','),
    ly.statusKey,
    ly.curHover === o.id ? 'h' : '',
    ly.curSel === o.id ? 's' : '',
  ].join('|');
}

export function disposeGroup(ly, group) {
  if (!group) return;
  if (group.parent) group.parent.remove(group);
  group.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  });
}

export function syncObjects(ly) {
  const seen = new Set();
  for (const raw of ly.rawObjects) {
    if (!raw || typeof raw.id !== 'string' || sameIdSeen(ly, seen, raw.id)) continue;
    // only the debug shapes are drawn here: another kind has its own layer, and one without is not shown
    if (!boundsOfKind(raw.kind)) continue;
    seen.add(raw.id);
    const o = normObj(ly, raw);
    const sig = objSig(ly, o);
    const cur = ly.placed.get(o.id);
    if (cur && cur.sig === sig) continue;
    if (cur) disposeGroup(ly, cur.group);
    const built = buildShape(ly, o, false);
    built.group.position.fromArray(o.pos);
    built.group.quaternion.fromArray(o.rot);
    ly.root.add(built.group);
    ly.placed.set(o.id, { obj: o, sig, group: built.group });
  }
  for (const [id, cur] of Array.from(ly.placed)) {
    if (!seen.has(id)) {
      disposeGroup(ly, cur.group);
      ly.placed.delete(id);
    }
  }
}

function sameIdSeen(ly, seen, id) {
  return seen.has(id);
}

function pick(ly, origin, dir) {
  if (ly.disposed || !ly.curT) return null;
  if (!Array.isArray(origin) || !Array.isArray(dir) || origin.length < 3 || dir.length < 3)
    return null;
  const dx = dir[0],
    dy = dir[1],
    dz = dir[2];
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 1e-9) || !isNum(len)) return null;
  const d = [dx / len, dy / len, dz / len];
  const ro = invApplyT(ly.curT, origin);
  const rd = qrot(qinv(ly.curT.q), d);
  let best = null;
  for (const [id, entry] of ly.placed) {
    const o = entry.obj;
    const box = BOUNDS[o.kind] || BOUNDS.cube;
    const inv = qinv(o.rot);
    const lo = qrot(inv, [ro[0] - o.pos[0], ro[1] - o.pos[1], ro[2] - o.pos[2]]);
    const ld = qrot(inv, rd);
    const t = rayBox(lo, ld, box);
    if (t == null || t > 8) continue;
    if (!best || t < best.t) {
      const lp = [lo[0] + ld[0] * t, lo[1] + ld[1] * t, lo[2] + ld[2] * t];
      const rp = qrot(o.rot, lp);
      const roomPoint = [rp[0] + o.pos[0], rp[1] + o.pos[1], rp[2] + o.pos[2]];
      const refPoint = applyT(ly.curT, roomPoint);
      best = { t, id, point: refPoint };
    }
  }
  if (!best) return null;
  return { kind: 'roomobj', id: best.id, point: best.point, dist: best.t };
}

function objectPose(ly, id) {
  const entry = ly.placed.get(id);
  if (!entry) return null;
  return { pos: entry.obj.pos.slice(), rot: entry.obj.rot.slice() };
}

function drawCount(ly, node) {
  if (!node || node.visible === false) return 0;
  let n = 0;
  if (node.isMesh || node.isLine || node.isPoints || node.isLineSegments) {
    const a = node.geometry && node.geometry.attributes && node.geometry.attributes.position;
    if (a && a.count > 0 && (!node.material || node.material.visible !== false)) n++;
  }
  if (node.children) for (const c of node.children) n += drawCount(ly, c);
  return n;
}

function stats(ly) {
  if (ly.disposed) return { drawCalls: 0, objects: 0 };
  return { drawCalls: drawCount(ly, ly.root) + drawCount(ly, ly.overlay), objects: ly.placed.size };
}

function dispose(ly) {
  if (ly.disposed) return;
  ly.disposed = true;
  const geos = new Set(),
    mats = new Set();
  for (const node of [ly.root, ly.overlay]) {
    if (!node) continue;
    node.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => mats.add(m));
        else mats.add(o.material);
      }
    });
  }
  for (const g of geos) {
    try {
      g.dispose();
    } catch {
      /* ignore */
    }
  }
  for (const m of mats) {
    try {
      m.dispose();
    } catch {
      /* ignore */
    }
  }
  if (ly.atlas) {
    try {
      ly.atlas.dispose();
    } catch {
      /* ignore */
    }
  }
  if (ly.root.parent) ly.root.parent.remove(ly.root);
  if (ly.overlay.parent) ly.overlay.parent.remove(ly.overlay);
  ly.placed.clear();
  ly.tips.clear();
  ly.ghost = null;
  ly.markerMesh = null;
  ly.anchorMesh = null;
  ly.labelMesh = null;
  ly.atlas = null;
  ly.activeLabelIds.clear();
}

export function createRoomLayer({ THREE, parent }) {
  const ly = { THREE, parent };
  if (!ly.THREE || !ly.parent) throw new Error('createRoomLayer needs THREE and parent');
  ly.root = new ly.THREE.Group();
  ly.root.name = 'xr-room';
  ly.overlay = new ly.THREE.Group();
  ly.overlay.name = 'xr-room-overlay';
  ly.parent.add(ly.root);
  ly.parent.add(ly.overlay);
  ly.root.visible = false;
  ly.PM = {
    blending: ly.THREE.CustomBlending,
    blendEquation: ly.THREE.AddEquation,
    blendSrc: ly.THREE.OneFactor,
    blendDst: ly.THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: ly.THREE.OneFactor,
    blendDstAlpha: ly.THREE.OneMinusSrcAlphaFactor,
    premultipliedAlpha: true,
  };
  ly.colourCache = new Map();
  // -- state --------------------------------------------------------------------------------------------------------------
  ly.curT = null;
  ly.curStatus = resolveStatus(null);
  ly.statusKey = ly.curStatus.code + ':' + ly.curStatus.colour;
  ly.rawObjects = [];
  ly.curHover = null;
  ly.curSel = null;
  ly.placed = new Map();
  ly.ghost = null;
  ly.curMarkers = [];
  ly.markerSig = '';
  ly.curAnchors = [];
  ly.anchorSig = '';
  ly.markerMesh = null;
  ly.anchorMesh = null;
  ly.markerMat = null;
  ly.anchorMat = null;
  ly.tipGeo = null;
  ly.tipMat = null;
  ly.tips = new Map();
  ly.atlas = null;
  ly.labelMesh = null;
  ly.labelMat = null;
  ly.activeLabelIds = new Set();
  ly.disposed = false;
  // -- origin gizmo -------------------------------------------------------------------------------------------------------
  ly.gizmo = new ly.THREE.Group();
  ly.gizmoPos = [];
  appendCylinder(ly.gizmoPos, [0, 0, 0], [0.12, 0, 0], 0.003, 4);
  appendCylinder(ly.gizmoPos, [0, 0, 0], [0, 0.12, 0], 0.003, 4);
  appendCylinder(ly.gizmoPos, [0, 0, 0], [0, 0, 0.12], 0.003, 4);
  appendSphere(ly.gizmoPos, 0, 0, 0, 0.008, 8, 4);
  ly.gizmoMat = pmMat(ly, ly.THREE.MeshBasicMaterial, {
    color: '#8b93a3',
    opacity: 0.9,
    depthWrite: false,
    side: ly.THREE.DoubleSide,
  });
  ly.gizmoMesh = new ly.THREE.Mesh(makePosGeo(ly, ly.gizmoPos, null), ly.gizmoMat);
  ly.gizmoMesh.renderOrder = 7;
  ly.gizmoMesh.raycast = () => {};
  ly.gizmo.add(ly.gizmoMesh);
  ly.root.add(ly.gizmo);
  // opts.r: the dot's radius (it keeps its angular size far away); opts.plumb: the far point's cross and a plumb line
  // down to the floor (y 0 of the reference space) so its height reads. Nothing here is culled by distance or the play area.
  ly.plumbLine = null;
  ly.plumbCross = null;
  return {
    root: ly.root,
    setTransform: bound(ly, setTransform),
    setObjects: bound(ly, setObjects),
    setGhost: bound(ly, setGhost),
    setMarkers: bound(ly, setMarkers),
    setTip: bound(ly, setTip),
    setAnchors: bound(ly, setAnchors),
    pick: bound(ly, pick),
    objectPose: bound(ly, objectPose),
    stats: bound(ly, stats),
    dispose: bound(ly, dispose),
  };
}
