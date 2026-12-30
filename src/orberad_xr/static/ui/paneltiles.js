import { bound } from '../kernel/bound.js';
import { mark } from '../kernel/diag.js';
import { countPaint, countUpload } from '../kernel/perf.js';
import {
  canvasLost,
  freeCanvas,
  measureFn,
  overlayQuad,
  rgb,
  sharpMaterial,
  watchCanvas,
} from './atlas.js';
import { paintOrder } from './audit.js';
import { LW, rr } from './icons.js';
import { buttonOps } from './ops.js';
import { onRestore, placeQuad } from './panel.js';
import { drawButton, drawDraft, drawGrips, drawRows } from './paneldraw.js';
import { FONT } from './text.js';
import * as T from './theme.js';
import * as UP from './upload.js';
import { previewSlices } from './zoom.js';

export function upload(pn, tex, cv) {
  if (UP.request(cv.width * cv.height)) {
    tex.needsUpdate = true;
    pn.pendingUp.delete(tex);
    countUpload(cv.width * cv.height);
    return true;
  }
  pn.pendingUp.set(tex, cv);
  return false;
}

export function retryUploads(pn) {
  for (const [tex, cv] of pn.pendingUp) {
    if (!cv.width || !cv.height) {
      pn.pendingUp.delete(tex);
      continue;
    }
    if (!UP.request(cv.width * cv.height)) break;
    tex.needsUpdate = true;
    pn.pendingUp.delete(tex);
    countUpload(cv.width * cv.height);
  }
}

export const isDockBtn = (pn, b) => b.y >= pn.H - pn.DOCK_H;

function layerQuad(pn, z, order) {
  const g = new pn.THREE.PlaneGeometry(1, 1);
  const mat = sharpMaterial(pn.THREE, {
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    ss: pn.ssNow,
  });
  pn.sharpMats.add(mat);
  const m = new pn.THREE.Mesh(g, mat);
  m.position.z = z;
  m.renderOrder = order;
  m.raycast = () => {};
  pn.mesh.add(m);
  return m;
}

function layerCanvas(pn, wPx, hPx) {
  const c = watchCanvas(document.createElement('canvas'), bound(pn, onRestore));
  c.width = wPx;
  c.height = hPx;
  const t = new pn.THREE.CanvasTexture(c);
  t.colorSpace = pn.THREE.SRGBColorSpace;
  t.minFilter = pn.THREE.LinearMipmapLinearFilter;
  t.magFilter = pn.THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = pn.aniso;
  return { c, x: c.getContext('2d'), t };
}

function ensureDock(pn) {
  const wantW = Math.round(pn.W * pn.k),
    wantH = Math.round(pn.DOCK_H * pn.k);
  if (pn.L.dock && pn.L.dock.c.width === wantW && pn.L.dock.c.height === wantH) return pn.L.dock;
  if (!pn.L.dock) pn.L.dock = { q: layerQuad(pn, 0.0005, pn.LAYER_ORDER), key: null, paints: 0 };
  if (pn.L.dock.t) {
    pn.L.dock.t.dispose();
    freeCanvas(pn.L.dock.c);
  }
  Object.assign(pn.L.dock, layerCanvas(pn, wantW, wantH));
  pn.L.dock.q.material.map = pn.L.dock.t;
  pn.L.dock.q.material.needsUpdate = true;
  placeDock(pn);
  pn.L.dock.key = null;
  return pn.L.dock;
}

function placeDock(pn) {
  pn.L.dock.q.scale.set(pn.w, (pn.DOCK_H / pn.H) * pn.h, 1);
  pn.L.dock.q.position.y = (0.5 - (pn.H - pn.DOCK_H / 2) / pn.H) * pn.h;
}

export function drawDock(pn, spec) {
  const d = ensureDock(pn);
  const btns = (Array.isArray(spec.buttons) ? spec.buttons : []).filter(bound(pn, isDockBtn));
  const key = JSON.stringify([
    spec.draft,
    spec.placeholder,
    spec.busy || null,
    spec.busyTone || null,
    !!spec.draftDim,
    btns,
    pn.handle.px,
  ]);
  if (key === d.key) return false;
  if (canvasLost(d.c)) {
    d.key = null;
    return false;
  } // keep the uploaded pixels; repainted when the context is back
  d.key = key;
  const t0 = globalThis.performance ? performance.now() : 0;
  const main = pn.ctx;
  pn.ctx = d.x;
  pn.dockOps = [];
  try {
    pn.ctx.setTransform(pn.k, 0, 0, pn.k, 0, -(pn.H - pn.DOCK_H) * pn.k);
    pn.ctx.clearRect(0, pn.H - pn.DOCK_H, pn.W, pn.DOCK_H);
    // opaque: the glyphs are antialiased against the colour they are seen on (inside the panel's rounded body; its stroke stays visible)
    pn.ctx.save();
    rr(pn.ctx, 4, 4, pn.W - 8, pn.H - 8, T.RADIUS.panel - 2);
    pn.ctx.clip();
    pn.ctx.fillStyle = T.C.surface;
    pn.ctx.fillRect(0, pn.H - pn.DOCK_H, pn.W, pn.DOCK_H);
    pn.ctx.restore();
    drawGrips(pn);
    drawDraft(pn, spec);
    for (const op of paintOrder(buttonOps(btns, { kind: pn.kind, measure: measureFn }))) {
      pn.dockOps.push(op);
      drawButton(pn, op);
    }
  } finally {
    pn.ctx = main;
  }
  upload(pn, d.t, d.c);
  d.paints++;
  countPaint((globalThis.performance ? performance.now() : 0) - t0);
  mark(
    'panel ' +
      pn.id +
      ' dock paint ' +
      Math.round(((globalThis.performance ? performance.now() : 0) - t0) * 10) / 10 +
      ' ms',
  );
  return true;
}

const nqFor = (pn, vh) => Math.max(pn.NQ_MIN, Math.ceil(Math.max(1, vh) / pn.TILE) + 1);

export function ensureTr(pn) {
  if (pn.L.tr) {
    while (pn.L.tr.quads.length < nqFor(pn, viewH(pn)))
      pn.L.tr.quads.push(layerQuad(pn, 0.0006, pn.LAYER_ORDER));
    return pn.L.tr;
  }
  pn.L.tr = { quads: [], paints: 0 };
  for (let i = 0; i < nqFor(pn, viewH(pn)); i++)
    pn.L.tr.quads.push(layerQuad(pn, 0.0006, pn.LAYER_ORDER));
  pn.L.bar = overlayQuad(pn.THREE, pn.quadGeo);
  pn.L.bar.position.z = 0.0013;
  pn.mesh.add(pn.L.bar);
  return pn.L.tr;
}

export const viewH = (pn) => Math.max(1, pn.TR.viewBot - pn.TR.viewTop);

const lineH0 = (pn) => FONT.body * FONT.line;

export function tileSig(pn, i) {
  const y0 = i * pn.TILE - lineH0(pn),
    y1 = (i + 1) * pn.TILE + lineH0(pn);
  let sig = pn.handle.px + '|' + pn.zoom + '|';
  for (const r of pn.TR.rows)
    if (r.y >= y0 && r.y <= y1)
      sig +=
        r.y +
        ':' +
        r.kind +
        ':' +
        (r.label || '') +
        ':' +
        r.text +
        (r.md ? ':' + r.md.sig : '') +
        '\n';
  return sig;
}

export function paintTile(pn, i, sig) {
  let t = pn.TR.tiles.get(i);
  const wPx = Math.round(pn.W * pn.k),
    hPx = Math.round(pn.TILE * pn.k);
  if (t && canvasLost(t.c)) {
    t.sig = null;
    return;
  } // keep the uploaded tile; repainted when the context is back
  if (!t || t.c.width !== wPx || t.c.height !== hPx) {
    if (!t) {
      const nt = layerCanvas(pn, wPx, hPx);
      if (canvasLost(nt.c)) {
        nt.t.dispose();
        freeCanvas(nt.c);
        return;
      } // no memory for it now: keep the old one
      t = nt;
      pn.TR.tiles.set(i, t);
      pn.st.reallocs = (pn.st.reallocs || 0) + 1;
    } else {
      // resize the existing tile canvas in place and re-point its texture (one allocation per tile per commit,
      // instead of a new canvas + GPU texture on every zoom apply)
      // three allocates a texture's GPU storage once (texStorage2D at the first upload, then only texSubImage2D): a canvas of another
      // size never reaches the GPU (GL_INVALID_VALUE, the old pixels stay) unless the GL texture is freed first. dispose() keeps the
      // Texture object (the material keeps its map); the next upload allocates the new size.
      t.c.width = wPx;
      t.c.height = hPx;
      t.t.dispose();
      t.t.image = t.c;
      t.t.needsUpdate = true;
      pn.st.reallocs = (pn.st.reallocs || 0) + 1;
    }
  }
  const t0 = globalThis.performance ? performance.now() : 0;
  const main = pn.ctx;
  pn.ctx = t.x;
  try {
    const top = i * pn.TILE;
    pn.ctx.setTransform(pn.k, 0, 0, pn.k, 0, -top * pn.k);
    pn.ctx.clearRect(0, top, pn.W, pn.TILE);
    pn.ctx.fillStyle = T.C.surface;
    pn.ctx.fillRect(4, top, pn.W - 8, pn.TILE); // opaque flat surface under the glyphs (the panel's side strokes stay visible)
    const rows = pn.TR.rows.filter(
      (r) => r.y >= top - lineH0(pn) && r.y <= top + pn.TILE + lineH0(pn) * 2,
    );
    drawRows(pn, rows, top + pn.TILE, top);
  } finally {
    pn.ctx = main;
  }
  const up = upload(pn, t.t, t.c);
  if (up) pn.st.tileUploadPx = (pn.st.tileUploadPx || 0) + wPx * hPx;
  t.sig = sig;
  t.used = ++pn.TR.paints;
  pn.st.tilePaints = (pn.st.tilePaints || 0) + 1;
  pn.L.tr.paints++;
  countPaint((globalThis.performance ? performance.now() : 0) - t0);
  mark(
    'panel ' +
      pn.id +
      ' tile ' +
      i +
      ' paint ' +
      Math.round(((globalThis.performance ? performance.now() : 0) - t0) * 10) / 10 +
      ' ms',
  );
  if (pn.TR.tiles.size > nqFor(pn, viewH(pn)) + pn.KEEP_EXTRA) {
    // forget the least recently used tile that is not on view
    let old = null;
    for (const [j, x] of pn.TR.tiles)
      if (!pn.TR.want.includes(j) && (!old || x.used < old[1].used)) old = [j, x];
    if (old) {
      pn.pendingUp.delete(old[1].t);
      old[1].t.dispose();
      old[1].c.width = old[1].c.height = 0;
      pn.TR.tiles.delete(old[0]);
    }
  }
}

// Show the tiles under the view (no paint); returns the first visible tile that still needs painting
export function showTiles(pn) {
  const tr = ensureTr(pn);
  const vh = viewH(pn),
    r = Number.isFinite(pn.TR.preview) && pn.TR.preview > 0 ? pn.TR.preview : 1;
  const bar = pn.L.bar,
    total = pn.TR.contentH;
  pn.TR.want = [];
  let stale = null;
  tr.quads.forEach((q) => {
    q.visible = false;
  });
  let qi = 0;
  pn.TR.covered = 0;
  if (r !== 1) {
    // GPU preview during a zoom gesture: quads only, no tileSig check, no stale marking, no painting
    const need = nqFor(pn, vh / r);
    while (tr.quads.length < need) tr.quads.push(layerQuad(pn, 0.0006, pn.LAYER_ORDER));
    const slices = previewSlices({
      contentH: total,
      pos: pn.TR.pos,
      viewTop: pn.TR.viewTop,
      viewH: vh,
      H: pn.H,
      w: pn.w,
      h: pn.h,
      TILE: pn.TILE,
      r,
    });
    for (const s of slices) {
      pn.TR.want.push(s.i);
      const t = pn.TR.tiles.get(s.i);
      if (!t) continue; // a tile never painted stays invisible
      if (qi >= tr.quads.length) break;
      const q = tr.quads[qi++];
      if (q.material.map !== t.t) {
        q.material.map = t.t;
        q.material.needsUpdate = true;
      }
      t.t.repeat.set(s.repeatX, s.repeatY);
      t.t.offset.set(0, s.offsetY);
      q.scale.set(s.sx, s.sy, 1);
      q.position.x = s.x;
      q.position.y = s.y;
      q.visible = true;
      pn.TR.covered += s.b - s.a;
      t.used = ++pn.TR.paints;
    }
    if (total > vh / r + 1) {
      const size = Math.max(0.08, vh / r / total),
        max = Math.max(1, total - vh / r);
      const pp = Math.max(0, Math.min(max, pn.TR.pos));
      const top = (1 - size) * (1 - pp / max);
      placeQuad(
        pn,
        bar,
        {
          x: pn.W - 17,
          y: pn.TR.viewTop + 6 + top * (vh - 12),
          w: 6,
          h: Math.max(24, size * (vh - 12)),
          r: 3,
        },
        -4,
      );
      const u = bar.material.uniforms;
      u.uCol.value.set(...rgb('#9aa6bd'));
      u.uFill.value = 0.55;
      u.uEdge.value = 0;
      u.uProg.value = 1;
      bar.visible = true;
    } else bar.visible = false;
    return null;
  }
  const vTop = pn.TR.contentH - vh - pn.TR.pos,
    vBot = vTop + vh;
  const first = Math.max(0, Math.floor(vTop / pn.TILE)),
    last = Math.floor((vBot - 1e-6) / pn.TILE);
  for (let i = first; i <= last && qi < tr.quads.length; i++) {
    if ((i + 1) * pn.TILE <= 0 || i * pn.TILE >= Math.max(pn.TR.contentH, 1)) continue;
    pn.TR.want.push(i);
    const t = pn.TR.tiles.get(i);
    if (!t || t.sig !== tileSig(pn, i)) {
      if (stale == null) stale = i;
    }
    if (!t) continue;
    const a = Math.max(vTop, i * pn.TILE),
      b = Math.min(vBot, (i + 1) * pn.TILE);
    if (b <= a) continue;
    const q = tr.quads[qi++];
    if (q.material.map !== t.t) {
      q.material.map = t.t;
      q.material.needsUpdate = true;
    }
    t.t.repeat.set(1, (b - a) / pn.TILE);
    t.t.offset.set(0, 1 - (b - i * pn.TILE) / pn.TILE);
    q.scale.set(pn.w, ((b - a) / pn.H) * pn.h, 1);
    q.position.x = 0;
    q.position.y = (0.5 - (pn.TR.viewTop + (a - vTop) + (b - a) / 2) / pn.H) * pn.h;
    q.visible = true;
    pn.TR.covered += b - a;
    t.used = ++pn.TR.paints;
  }
  if (total > vh + 1) {
    const size = Math.max(0.08, vh / total),
      max = Math.max(1, total - vh);
    const pp = Math.max(0, Math.min(max, pn.TR.pos));
    const top = (1 - size) * (1 - pp / max);
    placeQuad(
      pn,
      bar,
      {
        x: pn.W - 17,
        y: pn.TR.viewTop + 6 + top * (vh - 12),
        w: 6,
        h: Math.max(24, size * (vh - 12)),
        r: 3,
      },
      -4,
    );
    const u = bar.material.uniforms;
    u.uCol.value.set(...rgb('#9aa6bd'));
    u.uFill.value = 0.55;
    u.uEdge.value = 0;
    u.uProg.value = 1;
    bar.visible = true;
  } else bar.visible = false;
  return stale;
}

// Returns true when a layer was repainted (and re-uploaded), false when the spec did not change.
// the layout space of the panel. The spec says which zoom it was laid out for (page / chatPage stamp `zoom`, absent = 1);
// the panel is painted at that zoom. The controller asks for a zoom with setZoom; a spec built outside the zoom context (wantZoom set, the
// spec's zoom differs) is rebuilt once through `zoomRedraw` instead of being drawn at the wrong zoom.
export function applyZoom(pn, z) {
  if (z === pn.zoom) return false;
  pn.zoom = z;
  pn.W = LW / z;
  pn.H = Math.round(pn.H0 / z);
  pn.k = pn.handle.px / pn.W;
  pn.handle.W = pn.W;
  pn.handle.H = pn.H;
  pn.handle.zoom = z;
  pn.st.lastKey = null;
  if (pn.L.dock) {
    pn.L.dock.key = null;
    placeDock(pn);
  }
  for (const t of pn.TR.tiles.values()) t.sig = null;
  return true;
}
