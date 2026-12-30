import { bound } from '../kernel/bound.js';
import { items as pointItems } from '../kernel/points.js';
import { measureFn, overlayQuad, rgb, sharpMaterial, watchCanvas } from './atlas.js';
import { hoverK } from './feedback.js';
import { BTN, LW, font, rr } from './icons.js';
import { panelHandle } from './panelhandle.js';
import { rasterFor } from './panelsize.js';
import { TOK } from './text.js';
import * as T from './theme.js';

// ---- the kind of a panel (GEOM / accent): from the id unless the caller passes one ---------------------------------------------------
const ID_KIND = {
  'xr-menu': 'menu',
  'xr-debug': 'debug',
  'xr-tuning': 'tuning',
  'xr-movesets': 'movesets',
  'xr-shots': 'shots',
  'xr-room': 'room',
  'xr-noroom': 'noroom',
  'xr-room-prompt': 'room-prompt',
  'xr-room-hint': 'hint',
  'xr-room-approx': 'room-prompt',
  'xr-toasts': 'toast',
  'xr-exit': 'exit',
  'xr-tag': 'tag',
  hello: 'hello',
};

// a page kind of another plugin names its panel ids (`ids`) and an id prefix (`idPrefix`) in its xr.panels item
function pluginKindOf(s) {
  let list = [];
  try {
    list = pointItems('xr.panels');
  } catch {
    return null;
  }
  for (const it of list) {
    if (!it) continue;
    if (Array.isArray(it.ids) && it.ids.includes(s)) return it.kind;
    if (typeof it.idPrefix === 'string' && it.idPrefix && s.startsWith(it.idPrefix)) return it.kind;
  }
  return null;
}

export function kindOfId(id) {
  const s = String(id == null ? '' : id);
  if (/-confirm$/.test(s)) return 'confirm';
  if (/-newgroup$/.test(s)) return 'newgroup';
  if (/^q-/.test(s)) return 'chat';
  if (ID_KIND[s]) return ID_KIND[s];
  if (/^xr-gallery/.test(s)) return 'gallery';
  return pluginKindOf(s) || 'menu';
}

// every live panel's last layout audit (the e2e hook: globalThis.__xrPanelAudit().get(id))
export const LIVE = new Map();

export function audits() {
  const out = new Map();
  for (const [id, h] of LIVE) {
    try {
      out.set(id, h.audit());
    } catch {
      out.set(id, []);
    }
  }
  return out;
}

try {
  globalThis.__xrPanelAudit = audits;
} catch {
  /* no global */
}

// e2e hook: one panel's handle (zoomCost / previewZoom / previewEnd / trInfo)
try {
  globalThis.__xrPanelHandle = (id) => LIVE.get(id) || null;
} catch {
  /* no global */
}

export const onRestore = (pn) => pn.restoreAll();

export const makeTexture = (pn) => {
  const t = new pn.THREE.CanvasTexture(pn.canvas);
  t.colorSpace = pn.THREE.SRGBColorSpace;
  t.minFilter = pn.THREE.LinearMipmapLinearFilter;
  t.magFilter = pn.THREE.LinearFilter;
  t.generateMipmaps = true;
  return t;
};

// ---- overlay ----------------------------------------------------------------------------------------------------
export const buttonOf = (pn, bid) => {
  const spec = pn.handle._spec;
  return spec && Array.isArray(spec.buttons)
    ? spec.buttons.find((b) => b.id === bid) || null
    : null;
};

export function placeQuad(pn, q, b, grow = 0, kk = 1) {
  const bw = (b.w + 8 + grow * 2) * kk,
    bh = (b.h + 8 + grow * 2) * kk;
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2;
  q.scale.set((bw / pn.W) * pn.w, (bh / pn.H) * pn.h, 1);
  q.position.x = (cx / pn.W - 0.5) * pn.w;
  q.position.y = (0.5 - cy / pn.H) * pn.h;
  q.material.uniforms.uSize.value.set(bw, bh);
  q.material.uniforms.uR.value = (Math.min(b.h / 2, b.r != null ? b.r : 22) + 4 + grow) * kk;
}

export function syncHover(pn) {
  let bid = null;
  for (const v of pn.st.hover.values())
    if (v) {
      bid = v;
      break;
    }
  const b = bid ? buttonOf(pn, bid) : null;
  if ((b ? b.id : null) !== pn.handle._hover) pn.st.hoverChanges++;
  pn.handle._hover = b ? b.id : null;
  if (pn.handle._hover !== pn.st.hvId) {
    pn.st.hvId = pn.handle._hover;
    pn.st.hvT0 = Date.now();
    pn.st.tipShown = null;
    pn.st.tipForce = undefined;
  }
  if (!b || b.disabled || b.static) {
    pn.hoverQ.visible = false;
    if (pn.tip.shown && !pn.st.tipForce) hideTip(pn);
    return;
  } // a static control (a label, a card) is never pressed: no glow
  const pressed = pn.st.press && pn.st.press.id === b.id;
  placeQuad(pn, pn.hoverQ, b, 2, pressed ? T.PRESS_SHRINK : 1); // the press depression: the glow shrinks 3 % about the centre
  const u = pn.hoverQ.material.uniforms;
  const c =
    b.style === 'danger' || b.style === 'perm3'
      ? TOK.red
      : b.style === 'perm1'
        ? TOK.green
        : '#a9c1ff';
  u.uCol.value.set(...rgb(c));
  pn.st.hvBase = { fill: pressed ? 0.26 : 0.1, edge: 0.95 };
  const kf = hoverK(pn.st.hvT0, Date.now(), pn.st.motion);
  u.uFill.value = pn.st.hvBase.fill * kf;
  u.uEdge.value = pn.st.hvBase.edge * kf;
  u.uLine.value = 5;
  u.uProg.value = 1;
  pn.hoverQ.visible = true;
}

// ---- tooltip (a textured plane above / below the control; repainted only when its text changes) -------------------------------
function tipPaint(pn, textStr) {
  const f = T.font(pn.kind, 'meta'),
    size = f.size,
    tw = Math.min(560, Math.max(160, Math.ceil(measureFn(textStr, size, 650, 'sans') + 48))),
    th = Math.round(size * 1.3 + 28),
    kk = Math.max(1, Math.round(pn.handle.px / pn.W));
  const c = document.createElement('canvas');
  c.width = Math.round(tw * kk);
  c.height = Math.round(th * kk);
  const x = c.getContext('2d');
  x.scale(kk, kk);
  rr(x, 2, 2, tw - 4, th - 4, (th - 4) / 2);
  x.fillStyle = 'rgba(8, 10, 15, .96)';
  x.fill();
  x.lineWidth = 2;
  x.strokeStyle = T.C.line2;
  x.stroke();
  x.font = font(size, 650);
  x.fillStyle = T.C.text;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(textStr, tw / 2, th / 2 + 1);
  const tex = new pn.THREE.CanvasTexture(c);
  tex.colorSpace = pn.THREE.SRGBColorSpace;
  tex.minFilter = pn.THREE.LinearFilter;
  tex.generateMipmaps = false;
  if (pn.tip.tex) pn.tip.tex.dispose();
  pn.tip.canvas = c;
  pn.tip.tex = tex;
  pn.tip.text = textStr;
  pn.tip.w = tw;
  pn.tip.h = th;
  pn.tipMat.map = tex;
  pn.tipMat.needsUpdate = true;
  return { tw, th };
}

export function showTip(pn, b) {
  const label = String(b.tip || '');
  if (!label) return;
  const dims = pn.tip.text === label ? { tw: pn.tip.w, th: pn.tip.h } : tipPaint(pn, label);
  const above = b.y - 12 - dims.th >= 0,
    cy = above ? b.y - 12 - dims.th / 2 : b.y + b.h + 12 + dims.th / 2;
  const cx = Math.max(dims.tw / 2, Math.min(pn.W - dims.tw / 2, b.x + b.w / 2));
  pn.tipMesh.scale.set((dims.tw / pn.W) * pn.w, (dims.th / pn.H) * pn.h, 1);
  pn.tipMesh.position.x = (cx / pn.W - 0.5) * pn.w;
  pn.tipMesh.position.y = (0.5 - cy / pn.H) * pn.h;
  pn.tipMesh.visible = true;
  pn.tip.shown = b.id;
  pn.st.tipShown = b.id;
}

export function hideTip(pn) {
  pn.tipMesh.visible = false;
  pn.tip.shown = null;
}

export function createPanel({ id, w = 0.6, h = 0.75, px, THREE, kind: kindArg }) {
  const pn = { id, w, h, px, THREE, kindArg };
  pn.kind = pn.kindArg || kindOfId(pn.id);
  if (!(pn.px > 0)) pn.px = rasterFor(pn.kind, pn.w);
  // W / H / k follow the zoom (applyZoom): the layout space is LW / zoom wide, the canvas keeps its pixels (W * k = px)
  pn.H0 = Math.round((LW * pn.h) / pn.w);
  pn.zoom = 1;
  pn.W = LW;
  pn.H = pn.H0;
  pn.wantZoom = undefined;
  pn.k = pn.px / pn.W;
  pn.restoreAll = () => {};
  pn.canvas = watchCanvas(document.createElement('canvas'), bound(pn, onRestore));
  pn.canvas.width = Math.round(pn.W * pn.k);
  pn.canvas.height = Math.round(pn.H * pn.k);
  pn.ctx = pn.canvas.getContext('2d');
  pn.texture = makeTexture(pn);
  pn.aniso = 1;
  pn.geometry = new pn.THREE.PlaneGeometry(pn.w, pn.h);
  // depth-writing (rounded corners discarded by alphaTest) so labels and platters behind a panel are hidden by it, not drawn over it
  pn.material = sharpMaterial(pn.THREE, {
    map: pn.texture,
    transparent: true,
    alphaTest: 0.04,
    depthWrite: true,
    side: pn.THREE.DoubleSide,
  });
  pn.sharpMats = new Set([pn.material]);
  pn.ssNow = 4;
  pn.mesh = new pn.THREE.Mesh(pn.geometry, pn.material);
  pn.mesh.renderOrder = 5;
  pn.mesh.userData.hit = { kind: 'panel', id: pn.id };
  pn.mesh.userData.canvas = pn.canvas;
  pn.quadGeo = new pn.THREE.PlaneGeometry(1, 1);
  pn.hoverQ = overlayQuad(pn.THREE, pn.quadGeo);
  pn.barQ = overlayQuad(pn.THREE, pn.quadGeo);
  pn.barQ.position.z = 0.001;
  // the armed ring, the busy shimmer and the sliding switch knob are three more uniform-driven quads; the tooltip is a small textured plane
  pn.armQ = overlayQuad(pn.THREE, pn.quadGeo);
  pn.busyQ = overlayQuad(pn.THREE, pn.quadGeo);
  pn.knobQ = overlayQuad(pn.THREE, pn.quadGeo);
  pn.armQ.position.z = 0.0011;
  pn.busyQ.position.z = 0.0009;
  pn.knobQ.position.z = 0.0013;
  pn.mesh.add(pn.barQ);
  pn.mesh.add(pn.busyQ);
  pn.mesh.add(pn.armQ);
  pn.mesh.add(pn.hoverQ);
  pn.mesh.add(pn.knobQ);
  pn.tipMat = sharpMaterial(pn.THREE, { map: null, transparent: true, depthWrite: false, ss: 1 });
  pn.tipMesh = new pn.THREE.Mesh(pn.quadGeo, pn.tipMat);
  pn.tipMesh.visible = false;
  pn.tipMesh.renderOrder = 7;
  pn.tipMesh.position.z = 0.0016;
  pn.tipMesh.raycast = () => {};
  pn.mesh.add(pn.tipMesh);
  pn.tip = { canvas: null, tex: null, text: null, w: 0 };
  pn.handle = {
    id: pn.id,
    mesh: pn.mesh,
    W: pn.W,
    H: pn.H,
    w: pn.w,
    h: pn.h,
    kind: pn.kind,
    _spec: null,
    _hover: null,
    px: pn.px,
    zoom: 1,
  };
  pn.st = {
    paints: 0,
    skipped: 0,
    lastKey: null,
    hover: new Map(),
    press: null,
    bar: null,
    ms: 0,
    hoverChanges: 0,
    barP: null,
    motion: true,
    hvId: null,
    hvT0: 0,
    hvBase: null,
    arm: null,
    busyId: null,
    knob: null,
    tipId: null,
    tipForce: undefined,
    tipShown: null,
  };
  pn.handle.setAniso = (n) => {
    pn.aniso = Math.max(1, Number(n) || 1);
    pn.texture.anisotropy = pn.aniso;
    if (pn.L.dock && pn.L.dock.t) pn.L.dock.t.anisotropy = pn.aniso;
    if (typeof pn.TR !== 'undefined')
      for (const t of pn.TR.tiles.values()) t.t.anisotropy = pn.aniso;
  };
  pn.handle.setSize = (width) => {
    const f = (Number(width) || pn.w) / pn.w;
    pn.mesh.scale.set(f, f, 1);
    pn.handle.scale = f;
  };
  pn.handle.scale = 1;
  panelHandle(pn);
  return pn.handle;
}
