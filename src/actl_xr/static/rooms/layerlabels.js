import { statusColour, tintFor } from './layer.js';
import {
  ANCHOR_COLOUR,
  ATLAS_SIZE,
  AXIS_COLOUR,
  LABEL_FRAG,
  LABEL_VERT,
  MARKER_COLOUR,
  applyT,
  fmtCreated,
  isNum,
  qrot,
} from './shapes.js';
import { createLabelAtlas } from '../ui/atlas.js';

// -- labels -------------------------------------------------------------------------------------------------------------
function ensureLabels(ly) {
  if (ly.labelMesh) return;
  ly.atlas = createLabelAtlas({ THREE: ly.THREE, size: ATLAS_SIZE });
  ly.atlas.texture.colorSpace = ly.THREE.NoColorSpace;
  ly.labelMat = new ly.THREE.ShaderMaterial({
    vertexShader: LABEL_VERT,
    fragmentShader: LABEL_FRAG,
    uniforms: { uAtlas: { value: ly.atlas.texture } },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: ly.THREE.DoubleSide,
    ...ly.PM,
  });
  ly.labelMesh = new ly.THREE.Mesh(new ly.THREE.BufferGeometry(), ly.labelMat);
  ly.labelMesh.frustumCulled = false;
  ly.labelMesh.renderOrder = 9;
  ly.labelMesh.raycast = () => {};
  ly.overlay.add(ly.labelMesh);
}

function setLabels(ly, specs) {
  if (!specs.length) {
    if (ly.labelMesh) {
      for (const id of ly.activeLabelIds) ly.atlas.remove(id);
      ly.activeLabelIds.clear();
      ly.atlas.flush();
      ly.labelMesh.visible = false;
    }
    return;
  }
  ensureLabels(ly);
  const used = new Set();
  const items = [];
  for (const s of specs) {
    if (!s || !s.id || !Array.isArray(s.pos) || used.has(s.id)) continue;
    used.add(s.id);
    const px = isNum(s.px) && s.px > 0 ? s.px : 40;
    ly.atlas.set(s.id, s.text == null ? '' : String(s.text), { colour: s.colour || '#e6e9ef', px });
    ly.activeLabelIds.add(s.id);
    items.push({
      id: s.id,
      pos: s.pos,
      px,
      height: isNum(s.height) && s.height > 0 ? s.height : 0.03,
    });
  }
  for (const id of Array.from(ly.activeLabelIds)) {
    if (!used.has(id)) {
      ly.atlas.remove(id);
      ly.activeLabelIds.delete(id);
    }
  }
  ly.atlas.flush();
  const pos = [],
    uv = [],
    rects = [],
    sizes = [];
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 0],
    [1, 1],
    [0, 1],
  ];
  let count = 0;
  for (const it of items) {
    const r = ly.atlas.rectOf(it.id);
    if (!r) continue;
    const aRect = [
      r.x / ATLAS_SIZE,
      1 - (r.y + r.h) / ATLAS_SIZE,
      r.w / ATLAS_SIZE,
      r.h / ATLAS_SIZE,
    ];
    const h = it.height;
    const w = h * (r.w / Math.max(1, r.h));
    for (const c of corners) {
      pos.push(it.pos[0], it.pos[1], it.pos[2]);
      uv.push(c[0], c[1]);
      rects.push(aRect[0], aRect[1], aRect[2], aRect[3]);
      sizes.push(w, h);
    }
    count++;
  }
  if (ly.labelMesh.geometry) ly.labelMesh.geometry.dispose();
  const geo = new ly.THREE.BufferGeometry();
  geo.setAttribute('position', new ly.THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new ly.THREE.BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute('aRect', new ly.THREE.BufferAttribute(new Float32Array(rects), 4));
  geo.setAttribute('aSize', new ly.THREE.BufferAttribute(new Float32Array(sizes), 2));
  ly.labelMesh.geometry = geo;
  ly.labelMesh.visible = count > 0;
}

function objectLabels(ly, o, tint) {
  const out = [];
  const id = o.id,
    n = String(o.n);
  if (o.kind === 'pin') {
    const dt = fmtCreated(o.created);
    out.push({
      id: `obj:${id}:n`,
      text: dt ? `${n} · ${dt}` : n,
      colour: tint,
      px: 36,
      local: [0, 0.19, 0],
      height: 0.028,
    });
    return out;
  }
  if (o.kind === 'cube')
    out.push({
      id: `obj:${id}:n`,
      text: n,
      colour: tint,
      px: 44,
      local: [0.05, 0.135, 0.05],
      height: 0.032,
    });
  else if (o.kind === 'axes') {
    out.push({
      id: `obj:${id}:n`,
      text: n,
      colour: tint,
      px: 44,
      local: [0, 0.35, 0],
      height: 0.032,
    });
    out.push({
      id: `obj:${id}:x`,
      text: 'X',
      colour: AXIS_COLOUR[0],
      px: 40,
      local: [0.33, 0, 0],
      height: 0.028,
    });
    out.push({
      id: `obj:${id}:y`,
      text: 'Y',
      colour: AXIS_COLOUR[1],
      px: 40,
      local: [0, 0.33, 0],
      height: 0.028,
    });
    out.push({
      id: `obj:${id}:z`,
      text: 'Z',
      colour: AXIS_COLOUR[2],
      px: 40,
      local: [0, 0, 0.33],
      height: 0.028,
    });
  } else if (o.kind === 'ruler') {
    out.push({
      id: `obj:${id}:n`,
      text: n,
      colour: tint,
      px: 44,
      local: [0.5, 0.08, 0],
      height: 0.032,
    });
    for (let k = 0; k <= 10; k++) {
      out.push({
        id: `obj:${id}:dm:${k}`,
        text: String(k),
        colour: tint,
        px: 26,
        local: [k * 0.1, 0.035, 0],
        height: 0.018,
      });
    }
  } else if (o.kind === 'grid')
    out.push({
      id: `obj:${id}:n`,
      text: n,
      colour: tint,
      px: 44,
      local: [0, 0.07, 0],
      height: 0.032,
    });
  else if (o.kind === 'pillar')
    out.push({
      id: `obj:${id}:n`,
      text: n,
      colour: tint,
      px: 44,
      local: [0, 2.05, 0],
      height: 0.032,
    });
  else
    out.push({
      id: `obj:${id}:n`,
      text: n,
      colour: tint,
      px: 44,
      local: [0, 0.06, 0],
      height: 0.032,
    });
  return out;
}

function posePoint(ly, o, local) {
  const p = qrot(o.rot, local);
  return [p[0] + o.pos[0], p[1] + o.pos[1], p[2] + o.pos[2]];
}

export function refreshLabels(ly) {
  if (ly.disposed) return;
  const specs = [];
  if (ly.curT) {
    specs.push({
      id: 'room:gizmo',
      text: 'room',
      colour: statusColour(ly),
      px: 32,
      pos: applyT(ly.curT, [0, 0.16, 0]),
      height: 0.028,
    });
    for (const entry of ly.placed.values()) {
      const o = entry.obj;
      const tint = tintFor(ly, o);
      for (const l of objectLabels(ly, o, tint)) {
        specs.push({
          id: l.id,
          text: l.text,
          colour: l.colour,
          px: l.px,
          pos: applyT(ly.curT, posePoint(ly, o, l.local)),
          height: l.height,
        });
      }
    }
  }
  for (const m of ly.curMarkers) {
    const colour = MARKER_COLOUR[m.kind] || MARKER_COLOUR.captured;
    specs.push({
      id: `mk:${m.i}`,
      text: m.label ? `${m.i} · ${m.label}` : String(m.i),
      colour,
      px: 34,
      pos: [m.pos[0], m.pos[1] + 0.34, m.pos[2]],
      height: 0.028,
    });
  }
  for (const a of ly.curAnchors) {
    const colour = ANCHOR_COLOUR[a.kind] || ANCHOR_COLOUR.session;
    specs.push({
      id: `an:${a.id}`,
      text: '⚓',
      colour,
      px: 38,
      pos: [a.pos[0], a.pos[1] + 0.12, a.pos[2]],
      height: 0.032,
    });
  }
  setLabels(ly, specs);
}
