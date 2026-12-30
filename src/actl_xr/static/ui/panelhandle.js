import { bound } from '../kernel/bound.js';
import { mark } from '../kernel/diag.js';
import { countPaint } from '../kernel/perf.js';
import { canvasLost, freeCanvas, measureFn, rgb, setSharp, watchCanvas } from './atlas.js';
import { audit, paintOrder } from './audit.js';
import { armLeft, hoverK, knobAt, shimmerWin, tipDue } from './feedback.js';
import {
  LIVE,
  buttonOf,
  hideTip,
  makeTexture,
  onRestore,
  placeQuad,
  showTip,
  syncHover,
} from './panel.js';
import {
  drawBackground,
  drawButton,
  drawDraft,
  drawOps,
  drawPrompt,
  drawRows,
} from './paneldraw.js';
import {
  applyZoom,
  drawDock,
  ensureTr,
  isDockBtn,
  paintTile,
  retryUploads,
  showTiles,
  tileSig,
  upload,
  viewH,
} from './paneltiles.js';
import {
  uxCard,
  uxChip,
  uxField,
  uxIcon,
  uxNav,
  uxPill,
  uxProgress,
  uxRow,
  uxSegment,
  uxSteps,
  uxSwitch,
  uxTab,
  uxTile,
  uxValue,
} from './panelwidgets.js';
import { FONT, TOK } from './text.js';
import * as T from './theme.js';
import { layout } from './ui.js';
import { hitWithSlop } from './widgets.js';

export function panelHandle(pn) {
  // Resolution of the static layer: a chat is rasterised at 2560 px while focused and 1536 px otherwise (memory), menus at 2048.
  pn.handle.setPx = (n, redraw = true) => {
    const want = Math.max(256, Math.round(Number(n) || pn.px));
    if (want === pn.handle.px) return false;
    const kk = want / pn.W,
      nc = watchCanvas(document.createElement('canvas'), bound(pn, onRestore));
    nc.width = Math.round(pn.W * kk);
    nc.height = Math.round(pn.H * kk);
    // no memory for the new raster: keep the old one (a blank new texture would hide the whole chat)
    if (canvasLost(nc)) {
      freeCanvas(nc);
      return false;
    }
    pn.handle.px = want;
    pn.k = kk;
    pn.texture.dispose();
    freeCanvas(pn.canvas);
    pn.canvas = nc;
    pn.ctx = pn.canvas.getContext('2d');
    pn.mesh.userData.canvas = pn.canvas;
    pn.texture = makeTexture(pn);
    pn.texture.anisotropy = pn.aniso;
    pn.material.map = pn.texture;
    pn.st.lastKey = null;
    if (redraw && pn.handle._spec) pn.handle.draw(pn.handle._spec);
    if (pn.L.tr) pn.handle.setScroll(pn.TR.pos);
    return true;
  };
  pn.handle.measure = (text, size = FONT.body, weight = FONT.weight, family = null) =>
    measureFn(text, size, weight, family);
  pn.handle.measureFn = measureFn;
  // one panel shows several page kinds (the Debug panel's Log / Tuning / Sets / Shots tabs): the kind its next page is laid out in
  // (fonts, the audit); the raster, the mesh and the hit target stay
  pn.handle.setKind = (k) => {
    const n = String(k || '') || pn.kind;
    if (n === pn.kind) return false;
    pn.kind = n;
    pn.handle.kind = n;
    pn.st.lastKey = null;
    return true;
  };
  // the material's supersampling: 4 taps (default) or 1 (lite mode)
  pn.handle.setSharp = (ss) => {
    pn.ssNow = ss > 1 ? 4 : 1;
    let any = false;
    for (const m of pn.sharpMats) any = setSharp(m, pn.ssNow) || any;
    return any;
  };
  // with `opts.hand` the ray gets aiming tolerance: a hit within 1 cm outside a control (over no other control) counts as it, and a
  // control the hand already hovers stays hovered until the point is 1.2 cm outside. Without opts the hit is exact (as before).
  pn.slopOf = {};
  pn.handle.hitButton = (u, v, opts) => {
    const spec = pn.handle._spec;
    const x = u,
      y = v;
    if (!spec) return y <= 64 ? 'header' : null;
    const buttons = Array.isArray(spec.buttons) ? spec.buttons : [];
    if (opts && opts.hand) {
      const hand = opts.hand;
      const slop = opts.slop || {
        enter: T.cmUnits(T.SLOP_CM.enter, pn.w, pn.W),
        stay: T.cmUnits(T.SLOP_CM.stay, pn.w, pn.W),
      };
      const hit = hitWithSlop(buttons, x, y, pn.slopOf[hand] || null, slop);
      pn.slopOf[hand] = hit;
      if (hit) return hit;
    } else {
      for (const b of buttons) {
        if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
      }
    }
    if (!spec.bare && y >= 0 && y <= 64) return 'header';
    return null;
  };
  pn.handle.setPlace = (place) => {
    if (!place) return;
    const p = place.pos || [0, 0, 0],
      r = place.rot || [0, 0, 0, 1];
    pn.mesh.position.set(p[0], p[1], p[2]);
    pn.mesh.quaternion.set(r[0], r[1], r[2], r[3]);
  };
  // a hand (or the mouse) points at a button of this panel, or at nothing (null): only the overlay moves
  pn.handle.setHover = (hand, bid) => {
    const key = hand || 'mouse';
    if ((pn.st.hover.get(key) || null) === (bid || null)) return;
    if (bid) pn.st.hover.set(key, bid);
    else pn.st.hover.delete(key);
    syncHover(pn);
  };
  // which hands' rays are on this panel at all (a button or its background) and the buttons they light
  pn.pointedBy = new Set();
  pn.handle.setPointed = (hand, on) => {
    const key = hand || 'mouse';
    if (on) pn.pointedBy.add(key);
    else pn.pointedBy.delete(key);
  };
  pn.handle.pointed = () => ({
    any: pn.pointedBy.size > 0 || pn.st.hover.size > 0,
    buttons: Array.from(pn.st.hover.values()),
  });
  pn.handle.flash = (bid, now = Date.now()) => {
    pn.st.press = { id: bid, until: now + 160 };
    syncHover(pn);
  };
  // the confirm panel's 600 ms: a bar fills the disabled Confirm button, then the static layer shows it enabled
  pn.handle.setBar = (bid, start, dur, colour = TOK.red) => {
    pn.st.bar = bid ? { id: bid, start, dur, colour } : null;
    if (!bid) pn.barQ.visible = false;
  };
  // arm = a danger ring draining over `ms`; busy = a shimmer sweeping the control; tip = force a tooltip (null hides / disables the auto one)
  pn.handle.setArm = (bid, until, ms = T.MOTION.arm) => {
    pn.st.arm = bid ? { id: bid, until: Number(until) || Date.now() + ms, ms } : null;
    if (!bid) pn.armQ.visible = false;
  };
  pn.handle.setBusy = (bid, on = true) => {
    if (on && bid) pn.st.busyId = bid;
    else if (!on && pn.st.busyId === bid) pn.st.busyId = null;
    if (!pn.st.busyId) pn.busyQ.visible = false;
  };
  pn.handle.setTip = (bid) => {
    if (bid == null) {
      pn.st.tipForce = null;
      hideTip(pn);
      return;
    }
    const b = buttonOf(pn, bid);
    pn.st.tipForce = bid;
    if (b && b.tip) showTip(pn, b);
  };
  pn.handle.setMotion = (on) => {
    pn.st.motion = on !== false;
  };
  pn.handle.tick = (now = Date.now()) => {
    retryUploads(pn);
    if (pn.handle.tickTiles) pn.handle.tickTiles();
    if (pn.st.press && now >= pn.st.press.until) {
      pn.st.press = null;
      syncHover(pn);
    }
    if (pn.hoverQ.visible && pn.st.hvBase) {
      // the 80 ms fade-in of the glow
      const kf = hoverK(pn.st.hvT0, now, pn.st.motion),
        u = pn.hoverQ.material.uniforms;
      u.uFill.value = pn.st.hvBase.fill * kf;
      u.uEdge.value = pn.st.hvBase.edge * kf;
    }
    if (pn.st.arm) {
      const b = buttonOf(pn, pn.st.arm.id),
        left = armLeft(pn.st.arm.until, now, pn.st.arm.ms);
      if (!b || left <= 0) {
        pn.st.arm = null;
        pn.armQ.visible = false;
      } else {
        placeQuad(pn, pn.armQ, b, 4);
        const u = pn.armQ.material.uniforms;
        u.uCol.value.set(...rgb(TOK.red));
        u.uFill.value = 0;
        u.uEdge.value = 1;
        u.uLine.value = 7;
        u.uArc.value = 1;
        u.uProg.value = left;
        pn.armQ.visible = true;
      }
    }
    if (pn.st.busyId) {
      const b = buttonOf(pn, pn.st.busyId);
      if (!b || !pn.st.motion) {
        pn.busyQ.visible = false;
      } else {
        placeQuad(pn, pn.busyQ, b, 0);
        const u = pn.busyQ.material.uniforms,
          win = shimmerWin(now);
        u.uCol.value.set(1, 1, 1);
        u.uFill.value = 0.2;
        u.uEdge.value = 0;
        u.uWin.value.set(win[0], win[1]);
        pn.busyQ.visible = true;
      }
    }
    if (pn.st.knob) {
      const kn = pn.st.knob,
        b = buttonOf(pn, kn.id);
      if (!b || !pn.st.motion) {
        pn.st.knob = null;
        pn.knobQ.visible = false;
      } else {
        const a = knobAt(b, kn.from, kn.to, kn.t0, now);
        if (a.done) {
          pn.st.knob = null;
          pn.knobQ.visible = false;
        } else {
          const d = a.r * 2 + 8;
          pn.knobQ.scale.set((d / pn.W) * pn.w, (d / pn.H) * pn.h, 1);
          pn.knobQ.position.x = (a.x / pn.W - 0.5) * pn.w;
          pn.knobQ.position.y = (0.5 - a.y / pn.H) * pn.h;
          const u = pn.knobQ.material.uniforms;
          u.uSize.value.set(d, d);
          u.uR.value = d / 2;
          u.uCol.value.set(1, 1, 1);
          u.uFill.value = 1;
          u.uEdge.value = 0;
          pn.knobQ.visible = true;
        }
      }
    }
    if (pn.st.tipForce === undefined) {
      // the automatic tooltip: 450 ms of hover on a control that has a tip
      const b = pn.st.hvId ? buttonOf(pn, pn.st.hvId) : null;
      if (pn.tip.shown && (!b || pn.tip.shown !== b.id || !b.tip)) hideTip(pn); // the tip goes with its hover
      if (
        b &&
        b.tip &&
        !b.disabled &&
        !(pn.st.press && pn.st.press.id === b.id) &&
        tipDue(pn.st.hvT0, now) &&
        pn.tip.shown !== b.id
      )
        showTip(pn, b);
    }
    if (pn.st.bar) {
      const b = buttonOf(pn, pn.st.bar.id);
      const p = Math.max(0, Math.min(1, (now - pn.st.bar.start) / Math.max(1, pn.st.bar.dur)));
      pn.st.barP = p;
      if (!b || p >= 1) {
        pn.st.bar = null;
        pn.barQ.visible = false;
        return;
      }
      placeQuad(pn, pn.barQ, b, 0);
      const u = pn.barQ.material.uniforms;
      u.uCol.value.set(...rgb(pn.st.bar.colour));
      u.uFill.value = 0.42;
      u.uEdge.value = 0;
      u.uProg.value = p;
      pn.barQ.visible = true;
    }
  };
  pn.handle.stats = () => ({
    id: pn.id,
    paints: pn.st.paints + (pn.L.dock ? pn.L.dock.paints : 0) + (pn.L.tr ? pn.L.tr.paints : 0),
    staticPaints: pn.st.paints,
    dockPaints: pn.L.dock ? pn.L.dock.paints : 0,
    trPaints: pn.L.tr ? pn.L.tr.paints : 0,
    skipped: pn.st.skipped,
    px: [pn.canvas.width, pn.canvas.height],
    ms: Math.round(pn.st.ms * 10) / 10,
    hover: pn.hoverQ.visible ? pn.handle._hover : null,
    hoverChanges: pn.st.hoverChanges,
    bar: pn.barQ.visible ? Math.round((pn.st.barP || 0) * 100) / 100 : null,
    arm: pn.armQ.visible ? pn.st.arm && pn.st.arm.id : null,
    busy: pn.busyQ.visible ? pn.st.busyId : null,
    knob: pn.knobQ.visible,
    knobStarts: pn.st.knobStarts || 0,
    tip: pn.tipMesh.visible ? pn.tip.shown : null,
    motion: pn.st.motion,
  });
  // the panel chrome: an opaque rounded body (vertical gradient; flat in a split chat whose layers are opaque flat surfaces), a 2-unit
  // stroke (the focus frame 5 units in the kind's accent, the confirm frame 5 units red) and the 2-unit top highlight
  pn.BODY_TOP = '#131721';
  pn.BODY_BOT = '#0d1017';
  pn.UXP = {
    seg: bound(pn, uxSegment),
    tile: bound(pn, uxTile),
    tabs: bound(pn, uxTab),
    navrow: bound(pn, uxNav),
    row: bound(pn, uxRow),
    card: bound(pn, uxCard),
    chip: bound(pn, uxChip),
    steps: bound(pn, uxSteps),
    progress: bound(pn, uxProgress),
    field: bound(pn, uxField),
    icon: bound(pn, uxIcon),
    value: bound(pn, uxValue),
    pill: bound(pn, uxPill),
  };
  pn.UXP.switch = bound(pn, uxSwitch);
  // the upload gate: a texture whose upload the frame budget refused keeps its paint and goes up on a later frame
  pn.pendingUp = new Map(); // texture -> canvas
  // Returns true when the static layer was repainted (and re-uploaded), false when the spec did not change.
  pn.DOCK_H = 250;
  pn.L = { dock: null, tr: null, bar: null };
  pn.dockOps = [];
  pn.staticOps = [];
  // The dock and the transcript tiles are drawn strictly AFTER their panel (renderOrder 5.5 > 5): with the same renderOrder three.js
  // sorts transparent meshes by the depth of their centres, so a tile whose centre lay behind the panel's centre (the half tilted
  // away from the eye) was drawn first and then covered by the panel's opaque background: half a chat black, flipping as the head
  // moved. The panel writes depth, so a layer still hides behind another panel in front of it.
  pn.LAYER_ORDER = 5.5;
  // ---- the transcript tiles
  // Fixed 512-unit tiles of content; three quads show the visible parts by UV offset (scrolling paints nothing); a tile is painted
  // only when its rows change, at most one per frame. `pos` = the view's distance from the end.
  // the number of tile quads follows the view's height (a view of v units spans up to ceil(v / TILE) + 1 tiles). It was a fixed
  // 3: a chat zoomed out to 50 % has a ~2200-unit view, so only its top 1536 units were drawn and the bottom of the chat stayed blank.
  pn.TILE = 512;
  pn.NQ_MIN = 3;
  pn.KEEP_EXTRA = 3;
  pn.TR = {
    rows: [],
    contentH: 0,
    version: -1,
    viewTop: 104,
    viewBot: pn.H - pn.DOCK_H,
    pos: 0,
    tiles: new Map(),
    paints: 0,
    want: [],
    preview: 1,
  };
  // GPU preview of a zoom gesture (the controller calls this with wanted / drawn while two grips hold the panel)
  pn.handle.previewZoom = (r) => {
    if (!pn.L.tr) return false;
    const v = Number(r);
    pn.TR.preview = Number.isFinite(v) && v > 0 ? v : 1;
    pn.TR.stale = showTiles(pn);
    return true;
  };
  pn.handle.previewEnd = () => {
    pn.TR.preview = 1;
    if (!pn.L.tr) return false;
    for (const q of pn.L.tr.quads) {
      q.position.x = 0;
      const m = q.material && q.material.map;
      if (m) {
        m.repeat.x = 1;
        m.offset.x = 0;
      }
    }
    pn.TR.stale = showTiles(pn);
    return true;
  };
  pn.handle.zoomCost = () => ({
    tilePaints: pn.st.tilePaints || 0,
    tileUploadPx: pn.st.tileUploadPx || 0,
    reallocs: pn.st.reallocs || 0,
    layoutMs: pn.st.layoutMs || 0,
  });
  // rows (y = baseline in content coordinates), content height, a version that changes with the text
  pn.handle.setTranscript = ({
    rows = [],
    contentH = 0,
    version = 0,
    viewTop = 104,
    viewBot = pn.H - pn.DOCK_H,
    layoutMs,
  } = {}) => {
    ensureTr(pn);
    pn.TR.rows = rows;
    pn.TR.contentH = contentH;
    pn.TR.viewTop = viewTop;
    pn.TR.viewBot = viewBot;
    pn.TR.version = version;
    if (typeof layoutMs === 'number' && Number.isFinite(layoutMs)) pn.st.layoutMs = layoutMs;
    pn.handle.setScroll(pn.TR.pos);
  };
  // pos: units from the end (input/scroll.js); moves the quads only. tick() paints one missing or changed tile per frame.
  pn.handle.setScroll = (pos) => {
    pn.TR.pos = Number(pos) || 0;
    if (!pn.L.tr) return;
    pn.TR.stale = showTiles(pn);
  };
  pn.handle.tickTiles = () => {
    if (!pn.L.tr || pn.TR.stale == null) return false;
    const i = pn.TR.stale;
    paintTile(pn, i, tileSig(pn, i));
    pn.TR.stale = showTiles(pn);
    return true;
  };
  pn.handle.areaAt = (y) => (pn.L.tr && y >= pn.TR.viewTop && y <= pn.TR.viewBot ? 'body' : null); // the transcript: a trigger there grabs the text
  pn.handle.trInfo = () => ({
    viewTop: pn.TR.viewTop,
    viewBot: pn.TR.viewBot,
    contentH: pn.TR.contentH,
    pos: pn.TR.pos,
    view: viewH(pn),
    tiles: [...pn.TR.tiles.keys()].sort((a, b) => a - b),
    want: pn.TR.want.slice(),
    paints: pn.L.tr ? pn.L.tr.paints : 0,
    quads: pn.L.tr ? pn.L.tr.quads.length : 0,
    covered: pn.TR.covered || 0,
    shown: Math.max(0, Math.min(viewH(pn), pn.TR.contentH)),
    dock: pn.L.dock ? pn.L.dock.paints : 0,
    stale: pn.TR.stale == null ? null : pn.TR.stale,
  });
  // a canvas came back (blank): forget every paint key and repaint what is on view (the static layer, the dock, the visible tiles)
  pn.restoreAll = () => {
    pn.st.lastKey = null;
    pn.st.restores = (pn.st.restores || 0) + 1;
    if (pn.L.dock) pn.L.dock.key = null;
    for (const t of pn.TR.tiles.values()) t.sig = null;
    try {
      if (pn.handle._spec) pn.handle.draw(pn.handle._spec);
      if (pn.L.tr) pn.handle.setScroll(pn.TR.pos);
    } catch {
      /* gone */
    }
    mark('panel ' + pn.id + ' canvas restored: repaint');
  };
  pn.handle.canvases = () => [
    pn.canvas,
    ...(pn.L.dock ? [pn.L.dock.c] : []),
    ...[...pn.TR.tiles.values()].map((t) => t.c),
  ];
  pn.handle.lostInfo = () => ({ lostSkips: pn.st.lostSkips || 0, restores: pn.st.restores || 0 });
  pn.zoomBusy = false;
  pn.handle.zoomRedraw = null; // set by the owner / controller: () => redraw this panel inside its zoom context
  pn.handle.setZoom = (z, redraw = true) => {
    pn.wantZoom = Number(z) > 0 ? Number(z) : 1;
    if (redraw && typeof pn.handle.zoomRedraw === 'function') {
      pn.zoomBusy = true;
      try {
        pn.handle.zoomRedraw();
      } finally {
        pn.zoomBusy = false;
      }
    }
    return pn.zoom === pn.wantZoom; // false: the page does not know zoom (its spec carries none) and stays at its own
  };
  pn.handle.draw = (spec = {}) => {
    const sz = Number(spec.zoom) > 0 ? Number(spec.zoom) : 1;
    if (
      pn.wantZoom !== undefined &&
      sz !== pn.wantZoom &&
      !pn.zoomBusy &&
      typeof pn.handle.zoomRedraw === 'function'
    ) {
      pn.zoomBusy = true;
      try {
        pn.handle.zoomRedraw();
      } finally {
        pn.zoomBusy = false;
      }
      return false;
    }
    applyZoom(pn, sz);
    const split = !!spec.split;
    const staticSpec = split
      ? {
          ...spec,
          rows: [],
          draft: '',
          placeholder: '',
          busy: null,
          buttons: (spec.buttons || []).filter((b) => !isDockBtn(pn, b)),
        }
      : spec;
    const key =
      JSON.stringify(staticSpec, (kk, v) => (kk === 'hover' ? undefined : v)) + '|' + pn.handle.px;
    // a redesigned switch that changed state slides its knob (an overlay quad; the static layer already shows the new state)
    if (pn.handle._spec && pn.st.motion) {
      const prev = new Map(
        (pn.handle._spec.buttons || [])
          .filter((x) => x.widget === 'switch' && x.ux)
          .map((x) => [x.id, !!x.on]),
      );
      for (const x of spec.buttons || [])
        if (x.widget === 'switch' && x.ux && prev.has(x.id) && prev.get(x.id) !== !!x.on) {
          pn.st.knob = { id: x.id, from: prev.get(x.id), to: !!x.on, t0: Date.now() };
          pn.st.knobStarts = (pn.st.knobStarts || 0) + 1;
        }
    }
    pn.handle._spec = spec;
    const dockPainted = split ? drawDock(pn, spec) : false;
    if (key === pn.st.lastKey) {
      pn.st.skipped++;
      syncHover(pn);
      return dockPainted;
    }
    if (canvasLost(pn.canvas)) {
      pn.st.lastKey = null;
      pn.st.lostSkips = (pn.st.lostSkips || 0) + 1;
      syncHover(pn);
      return dockPainted;
    }
    pn.st.lastKey = key;
    const t0 = globalThis.performance ? performance.now() : 0;
    // every string is laid out (measured, wrapped, shrunk, cut) before anything is painted; the audit of the last layout is kept
    pn.staticOps = layout(staticSpec, { W: pn.W, H: pn.H, kind: pn.kind, measure: measureFn });
    pn.ctx.setTransform(pn.k, 0, 0, pn.k, 0, 0);
    pn.ctx.clearRect(0, 0, pn.W, pn.H);
    drawBackground(pn, spec);
    pn.ctx.save();
    drawOps(pn, pn.staticOps);
    pn.ctx.restore();
    const hasPrompt = !!spec.prompt;
    const bodyBottom = hasPrompt ? Math.round(pn.H * 0.46) : spec.noDraft ? pn.H - 20 : pn.H - 250;
    // rows are clipped below the header (104) except on the header-less toast pill, whose rows start at the top (hover tag)
    if (!split)
      drawRows(
        pn,
        spec.rows,
        bodyBottom,
        spec.variant === 'toast' ? 0 : undefined,
        pn.staticOps.filter((o) => /^row\d/.test(o.id) && o.t === 'text'),
      );
    if (hasPrompt) drawPrompt(pn, spec, pn.staticOps);
    if (!split && !spec.noDraft && !spec.bare && spec.variant !== 'toast') drawDraft(pn, spec);
    for (const op of paintOrder(pn.staticOps)) if (op.t === 'button') drawButton(pn, op); // containers first: a card never covers its own buttons
    pn.ctx.textAlign = 'left';
    pn.ctx.textBaseline = 'alphabetic';
    upload(pn, pn.texture, pn.canvas);
    pn.st.paints++;
    pn.st.ms = (globalThis.performance ? performance.now() : 0) - t0;
    countPaint(pn.st.ms);
    mark('panel ' + pn.id + ' paint ' + Math.round(pn.st.ms * 10) / 10 + ' ms');
    syncHover(pn);
    return true;
  };
  // the layout problems of what is on the panel now (static layer + the chat dock's buttons); [] = good
  pn.handle.audit = () =>
    audit(pn.staticOps.concat(pn.dockOps), { W: pn.W, H: pn.H, kind: pn.kind });
  pn.handle.ops = () => pn.staticOps.concat(pn.dockOps);
  pn.handle.dispose = () => {
    if (LIVE.get(pn.id) === pn.handle) LIVE.delete(pn.id);
    pn.pendingUp.clear();
    if (pn.L.dock) {
      pn.L.dock.t.dispose();
      pn.L.dock.q.geometry.dispose();
      pn.L.dock.q.material.dispose();
      pn.L.dock.c.width = pn.L.dock.c.height = 0;
    }
    if (pn.L.tr) {
      for (const q of pn.L.tr.quads) {
        q.geometry.dispose();
        q.material.dispose();
      }
      for (const t of pn.TR.tiles.values()) {
        t.t.dispose();
        t.c.width = t.c.height = 0;
      }
      pn.TR.tiles.clear();
    }
    if (pn.L.bar) pn.L.bar.material.dispose();
    pn.geometry.dispose();
    pn.material.dispose();
    pn.texture.dispose();
    pn.quadGeo.dispose();
    pn.hoverQ.material.dispose();
    pn.barQ.material.dispose();
    pn.armQ.material.dispose();
    pn.busyQ.material.dispose();
    pn.knobQ.material.dispose();
    pn.tipMat.dispose();
    if (pn.tip.tex) pn.tip.tex.dispose();
    pn.tip.canvas = null;
    pn.canvas.width = 0;
    pn.canvas.height = 0;
  };
  LIVE.set(pn.id, pn.handle);
}
