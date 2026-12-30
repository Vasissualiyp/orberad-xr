import * as spin from '../grab/spin.js';
import { bound } from '../kernel/bound.js';
import { buildApis } from './apis.js';
import { setBackground, setGlass, setSide, setVignette } from './backdrop.js';
import { buildScene } from './build.js';
import {
  capture,
  dispose,
  frame,
  getFloorOffset,
  head,
  screenOf,
  setFloorOffset,
  setHome,
  setReducedMotion,
  stats,
} from './frame.js';
import {
  panelPoint,
  setArrow,
  setCarried,
  setGhost,
  setGhostRot,
  setHover,
  setLock,
  setSelected,
} from './hover.js';
import { setErrorHook, setLabelState, setLite } from './labels.js';
import {
  isolated,
  isolation,
  isolationInfo,
  prewarm,
  setBare,
  setIsolation,
  zorderPass,
  zorderSet,
} from './layers.js';
import {
  addPanel,
  panelStats,
  removePanel,
  resetWrist,
  setWrist,
  setWristHand,
  setWristSlot,
  slotPos,
  wristNear,
} from './panels.js';
import { itemLocal, pick, pickAll, toItemLocal } from './pick.js';
import {
  addRays,
  beamInfo,
  controllers,
  gripPose,
  gripPoseLegacy,
  gripPoses,
  nearCandidates,
  rayOf,
  rays,
  setBeamHidden,
  setRayHand,
  setRayStop,
  slots,
} from './rays.js';
import { update } from './update.js';
import { FIT_CASES as TAG_FIT_CASES, TAG, tagSpec } from '../ui/tag.js';
import * as THREE from '../vendor/three.module.min.js';

export const FIT_CASES = TAG_FIT_CASES;

export const LABEL_MIN_M_PER_M = 0.0175; // 1.0 degree of em height = 1.75 cm per metre of distance

export const MAX = 400,
  MAXG = 40,
  MAXP = 64,
  MAXL = 520,
  MOTES = 300,
  MAXB = 64,
  BW = 7,
  PULLED0 = 48,
  DISPN = 512,
  IDLE_SLOT = DISPN - 1;

export const r4 = (n) => Math.round(n * 1e4) / 1e4;

export const { AMB, ambientRates, breathStep, breathOf } = spin;

export const r2 = (n) => Math.round(n * 100) / 100;

export const arr = (p) =>
  Array.isArray(p)
    ? [p[0] || 0, p[1] || 0, p[2] || 0]
    : p && typeof p === 'object'
      ? [p.x || 0, p.y || 0, p.z || 0]
      : [0, 0, 0];

export const hitKey = (h) =>
  h ? [h.kind, h.id || '', h.panel || '', h.button || ''].join(':') : '';

export const hexRgb = (h) => {
  const x = String(h || '#8b93a3').replace('#', '');
  const n = parseInt(
    x.length === 3
      ? x
          .split('')
          .map((c) => c + c)
          .join('')
      : x.slice(0, 6),
    16,
  );
  return Number.isFinite(n)
    ? [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
    : [0.55, 0.58, 0.64];
};

export function disposeObject(o, keepMat) {
  if (!o) return;
  o.traverse((x) => {
    if (x.geometry) x.geometry.dispose();
    const ms = Array.isArray(x.material) ? x.material : x.material ? [x.material] : [];
    for (const m of ms) if (m !== keepMat) m.dispose();
  });
}

export function createScene({ canvas, xr }) {
  const scn = { canvas, xr };
  buildScene(scn);
  buildApis(scn);
  return {
    THREE,
    renderer: scn.renderer,
    scene: scn.scene,
    camera: scn.camera,
    world: scn.world,
    onPerf: (fn) => {
      scn.perfHook = typeof fn === 'function' ? fn : null;
    },
    setFloorOffset: bound(scn, setFloorOffset),
    floorOffset: bound(scn, getFloorOffset),
    setWristHand: bound(scn, setWristHand),
    wristHand: () => scn.wristHand,
    setHome: bound(scn, setHome),
    setBackground: bound(scn, setBackground),
    update: bound(scn, update),
    setHover: bound(scn, setHover),
    panelPoint: bound(scn, panelPoint),
    setGhost: bound(scn, setGhost),
    setCarried: bound(scn, setCarried),
    setSelected: bound(scn, setSelected),
    panelCanvases: (id) => {
      const pn = id === 'xr-tag' ? scn.tag : scn.panels.get(id);
      return pn && typeof pn.canvases === 'function' ? pn.canvases() : [];
    },
    addPanel: bound(scn, addPanel),
    removePanel: bound(scn, removePanel),
    addRays: bound(scn, addRays),
    rays: bound(scn, rays),
    rayOf: bound(scn, rayOf),
    beamInfo: bound(scn, beamInfo),
    controllers: bound(scn, controllers),
    setRayHand: bound(scn, setRayHand),
    slots: bound(scn, slots),
    pick: bound(scn, pick),
    pickAll: bound(scn, pickAll),
    head: bound(scn, head),
    screenOf: bound(scn, screenOf),
    panelStats: bound(scn, panelStats),
    setWrist: bound(scn, setWrist),
    wristNear: bound(scn, wristNear),
    slotPos: bound(scn, slotPos),
    setWristSlot: bound(scn, setWristSlot),
    resetWrist: bound(scn, resetWrist),
    wristSlot: () => (scn.wristSlot === undefined ? null : scn.wristSlot),
    setLabelState: bound(scn, setLabelState),
    atlasPaints: () => scn.atlas.paints(),
    updates: () => scn.updateCount,
    frame: bound(scn, frame),
    stats: bound(scn, stats),
    dispose: bound(scn, dispose),
    setReducedMotion: bound(scn, setReducedMotion),
    maxAniso: scn.maxAniso,
    setErrorHook: bound(scn, setErrorHook),
    capture: bound(scn, capture),
    setBare: bound(scn, setBare),
    isBare: () => scn.bare,
    setIsolation: bound(scn, setIsolation),
    isolation: bound(scn, isolation),
    isolated: bound(scn, isolated),
    isolationInfo: bound(scn, isolationInfo),
    prewarm: bound(scn, prewarm),
    uploadTotals: () => ({ ...scn.uploadTotals }),
    setLite: (v) => setLite(scn, v),
    isLite: () => scn.lite,
    onLite: (fn) => {
      scn.liteHook = typeof fn === 'function' ? fn : null;
    },
    setAutoLite: (v) => {
      scn.autoLite = !!v;
    },
    frameTimes: () => scn.frameTimes.slice(),
    bodies: scn.bodyApi,
    setLock: bound(scn, setLock),
    setSide: bound(scn, setSide),
    gripPose: bound(scn, gripPose),
    gripPoses: bound(scn, gripPoses),
    gripPoseLegacy: bound(scn, gripPoseLegacy),
    setBeamHidden: bound(scn, setBeamHidden),
    setRayStop: bound(scn, setRayStop),
    rayStop: (hand) => scn.rayStops.get(hand) || null,
    nearCandidates: bound(scn, nearCandidates),
    beamHiddenOf: (i) => !!scn.beamHidden[i],
    setGlass: bound(scn, setGlass),
    glass: () => ({
      strength: scn.glassStrength,
      uniform: scn.GLASS_U.uGlass.value,
      mode: scn.bgMode,
    }),
    // the names that show now (the controller's hook): label slots whose aInfo.y is 1
    labelsShown: () => {
      const agents = [],
        projects = [];
      for (const sl of scn.labelSlots.values()) {
        if ((sl.agent && sl.tgt != null ? sl.tgt : scn.labelA.aInfo.getY(sl.idx)) !== 1) continue;
        if (sl.agent) agents.push(sl.agent);
        else if (sl.project) projects.push(sl.project);
      }
      return { agents, projects };
    },
    disp: scn.dispApi,
    itemLocal: bound(scn, itemLocal),
    toItemLocal: bound(scn, toItemLocal),
    setVignette: bound(scn, setVignette),
    shellLevel: (gid) => scn.currentLevels.get(gid) || 0,
    setGhostRot: bound(scn, setGhostRot),
    setArrow: bound(scn, setArrow),
    arrowOf: (i) =>
      scn.arrows[i]
        ? {
            visible: scn.arrows[i].g.visible,
            on: scn.arrows[i].on,
            kind: scn.arrows[i].kind,
            opacity: scn.arrows[i].mat.opacity,
            last: scn.arrows[i].last,
          }
        : null,
    ghostOf: (hand) => {
      const g = scn.ghosts.get(hand);
      return g ? { pos: g.group.position.toArray(), rot: g.group.quaternion.toArray() } : null;
    },
    // the premultiplied pixel our framebuffer holds at canvas pixel (x, y): what a compositor blends over the camera
    readPixel(x, y) {
      const gl = scn.renderer.getContext();
      scn.renderer.render(scn.scene, scn.camera);
      const px = new Uint8Array(4);
      const h = gl.drawingBufferHeight;
      gl.readPixels(Math.round(x), Math.round(h - 1 - y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return Array.from(px);
    },
    // several canvas pixels from ONE render (the panel tests sample a band of a chat)
    readPixels(points) {
      const gl = scn.renderer.getContext();
      try {
        zorderPass(scn, true);
      } catch {
        /* cosmetic */
      }
      scn.renderer.render(scn.scene, scn.camera);
      const h = gl.drawingBufferHeight,
        px = new Uint8Array(4);
      return (Array.isArray(points) ? points : []).map(([x, y]) => {
        gl.readPixels(Math.round(x), Math.round(h - 1 - y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return Array.from(px);
      });
    },
    // test hooks: switch the ordering pass off (old orders) and read back what it decided
    zorder(on) {
      zorderSet(scn, on);
      return scn.zoOn;
    },
    // test hook: show / hide one fleet layer (orbs, octas, glyphs, auras, shells, labels) for the glyph pixel comparison
    fleetShow(part, on) {
      const m = {
        orbs: scn.orbs,
        octas: scn.octas,
        glyphs: scn.glyphs,
        auras: scn.auras,
        shells: scn.shells,
        labels: scn.labels,
      }[part];
      if (!m) return null;
      m.visible = !!on;
      return m.visible;
    },
    zorderState() {
      zorderPass(scn, true);
      const over = [];
      scn.scene.traverse((o) => {
        if (o.userData.zcls)
          over.push({ cls: o.userData.zcls, o0: o.userData.zo0, order: o.renderOrder });
      });
      return {
        on: scn.zoOn,
        fleet: {
          shell: scn.shells.renderOrder,
          thread: scn.threads.renderOrder,
          aura: scn.auras.renderOrder,
          glyph: scn.glyphs.renderOrder,
          label: scn.labels.renderOrder,
        },
        overlays: over,
      };
    },
    fleetInfo: () => ({
      agents: scn.orbs.count + scn.octas.count,
      masters: scn.octas.count,
      groups: scn.shells.count,
      projects: scn.crystals.count,
      glyphs: scn.glyphs.count,
      labels: scn.labels.count,
      motes: MOTES,
      bodies: scn.bodyByKey.size,
    }),
  };
}
