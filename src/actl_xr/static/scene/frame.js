import { bound } from '../kernel/bound.js';
import { perfFeed } from '../kernel/perf.js';
import * as xrcont from '../math/cont.js';
import { stepBodies } from './bodies.js';
import { HL } from './hl.js';
import { beadLabels, labelFade, lodPickable, setLite, tick, updateBillboards } from './labels.js';
import { bareApply, countLayers, isoApply, preUpload, zorderPass } from './layers.js';
import { updateWrist } from './panels.js';
import { writeDisp } from './pick.js';
import { onPointerMove, updateRays } from './rays.js';
import { arr, disposeObject, r2, r4 } from './scene.js';
import { aspectOf, fitSize } from './shot.js';
import * as xrupload from '../ui/upload.js';
import * as THREE from '../vendor/three.module.min.js';

export function capture(scn, opts = {}) {
  return new Promise((resolve, reject) => {
    if (scn.shotReq) {
      reject(new Error('busy'));
      return;
    }
    const req = { opts, resolve, reject };
    scn.shotReq = req;
    setTimeout(() => {
      if (scn.shotReq === req) {
        scn.shotReq = null;
        reject(new Error('no frame'));
      }
    }, 3000);
  });
}

function grabShot(scn, opts) {
  const t0s = globalThis.performance ? performance.now() : 0;
  const presenting = !!(scn.xr && scn.renderer.xr.isPresenting);
  const rig = presenting ? scn.renderer.xr.getCamera() : null;
  const eye = rig && rig.cameras && rig.cameras[0] ? rig.cameras[0] : scn.camera;
  const { w, h } = fitSize(aspectOf(eye.projectionMatrix.elements), opts.size);
  const cam = new THREE.PerspectiveCamera();
  cam.matrixAutoUpdate = false;
  cam.matrixWorldAutoUpdate = false;
  cam.matrixWorld.copy(eye.matrixWorld);
  cam.matrixWorldInverse.copy(eye.matrixWorld).invert();
  cam.projectionMatrix.copy(eye.projectionMatrix);
  cam.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
  const rt = new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: true,
    samples: 0,
    colorSpace: THREE.SRGBColorSpace,
  });
  rt.isXRRenderTarget = true;
  const hidden = [];
  for (const id of Array.isArray(opts.hide) ? opts.hide : []) {
    const pn = scn.panels.get(id);
    if (pn && pn.mesh && pn.mesh.visible) {
      pn.mesh.visible = false;
      hidden.push(pn);
    }
  }
  const timing = {};
  const prevTarget = scn.renderer.getRenderTarget(),
    prevXr = scn.renderer.xr.enabled;
  const raw = new Uint8Array(w * h * 4);
  try {
    scn.renderer.xr.enabled = false;
    scn.renderer.setRenderTarget(rt);
    scn.renderer.render(scn.scene, cam);
    const tr = globalThis.performance ? performance.now() : 0;
    scn.renderer.readRenderTargetPixels(rt, 0, 0, w, h, raw);
    timing.render = tr - t0s;
    timing.read = (globalThis.performance ? performance.now() : 0) - tr;
  } finally {
    scn.renderer.setRenderTarget(prevTarget);
    scn.renderer.xr.enabled = prevXr;
    for (const pn of hidden) pn.mesh.visible = true;
    rt.dispose();
  }
  const head = new THREE.Vector3(),
    q = new THREE.Quaternion();
  eye.matrixWorld.decompose(head, q, new THREE.Vector3());
  return {
    raw,
    w,
    h,
    ms: (globalThis.performance ? performance.now() : 0) - t0s,
    eye: eye === scn.camera ? 'view' : 'left',
    pos: head.toArray(),
    hidden: hidden.map((x) => x.id),
    timing,
  };
}

export function frame(scn, cb) {
  scn.loopCb = cb;
  scn.renderer.setAnimationLoop((time, xrFrame) => {
    const w0 = globalThis.performance ? performance.now() : 0;
    const t = typeof time === 'number' && time > 0 ? time : w0;
    const prevT = scn.lastFrameT;
    tick(scn, t);
    scn.frameNo++;
    xrupload.frame();
    scn.atlas.flush(); // a refused atlas upload is retried first (a clean atlas costs nothing)
    if (scn.bare) bareApply(scn);
    if (scn.t0 == null) scn.t0 = t;
    if (!scn.reducedMotion) scn.U.uTime.value = (t - scn.t0) / 1000;
    if (!scn.reducedMotion && (!scn.lite || (scn.frameNo & 1) === 0))
      scn.AURA_U.uAuraT.value = scn.U.uTime.value;
    if (scn.autoLite && !scn.lite && prevT) {
      const r = scn.liteMon.feed(t - prevT, t);
      if (r.changed) setLite(scn, true, 'frame p95 ' + Math.round(r.p95 * 10) / 10 + ' ms for 3 s');
    }
    const u0 = globalThis.performance ? performance.now() : 0;
    if (scn.loopCb) {
      try {
        scn.loopCb(t, xrFrame || null);
      } catch (e) {
        if (scn.errHook) scn.errHook(e);
      }
    }
    const ph0 = globalThis.performance ? performance.now() : 0;
    const fdt = prevT ? Math.min(0.1, Math.max(0, (t - prevT) / 1000)) : 0;
    stepBodies(scn, fdt);
    labelFade(scn, fdt);
    xrcont.step(scn.cont, scn.reducedMotion ? 0 : fdt);
    writeDisp(scn);
    scn.HL_U.uHl.value.set(HL.bright, HL.inner, HL.innerTint);
    scn.HL_U.uHlOn.value = HL.on ? 1 : 0;
    const ph1 = globalThis.performance ? performance.now() : 0;
    if (globalThis.performance) {
      scn.physTimes.push(ph1 - ph0);
      if (scn.physTimes.length > 300) scn.physTimes.shift();
    }
    if (scn.frameNo % 10 === 0) beadLabels(scn);
    if (scn.frameNo % 20 === 0) lodPickable(scn);
    updateBillboards(scn);
    updateRays(scn);
    updateWrist(scn);
    const nowMs = Date.now();
    for (const p of scn.panels.values()) if (p.tick) p.tick(nowMs);
    if (scn.xr && scn.bgMode === 'void' && !scn.bare) {
      scn.camera.getWorldPosition(scn.tmpVec);
      scn.footRing.position.set(scn.tmpVec.x, scn.floorOffset + 0.005, scn.tmpVec.z);
      scn.footRing.visible = true;
    } else scn.footRing.visible = false;
    if (scn.iso) isoApply(scn); // after the controller's frame: nothing it re-showed this frame is drawn
    try {
      zorderPass(scn);
    } catch {
      /* ordering is cosmetic */
    }
    const up0 = globalThis.performance ? performance.now() : 0;
    preUpload(scn);
    const r0 = globalThis.performance ? performance.now() : 0;
    const timed = scn.gpuTimer.begin();
    scn.renderer.render(scn.scene, scn.camera);
    if (timed) scn.gpuTimer.end();
    if (scn.frameNo % 30 === 0) countLayers(scn);
    if (scn.shotReq) {
      const rq = scn.shotReq;
      scn.shotReq = null;
      try {
        rq.resolve(grabShot(scn, rq.opts));
      } catch (e) {
        rq.reject(e);
      }
    }
    if (globalThis.performance) {
      const end = performance.now();
      scn.workTimes.push(end - w0);
      if (scn.workTimes.length > 300) scn.workTimes.shift();
      // the 5 s breakdown (update = the controller's tick incl. panel paints, reported apart; render incl. uploads)
      const us = xrupload.stats();
      scn.uploadTotals.granted += us.granted;
      scn.uploadTotals.deferred += us.deferred;
      scn.uploadTotals.px += us.px;
      const sum = perfFeed(
        scn.perfAcc,
        end,
        {
          update: ph0 - u0,
          physics: ph1 - ph0,
          scene: up0 - ph1 + (u0 - w0),
          render: end - r0,
          upload: r0 - up0,
          work: end - w0,
          gpu: scn.gpuTimer.take(),
          deferred: us.deferred,
          layers: scn.layersLast,
        },
        prevT ? t - prevT : NaN,
      );
      if (sum) {
        sum.bare = scn.bare ? 1 : 0;
        scn.perfLast = sum;
        if (scn.perfHook) {
          try {
            scn.perfHook(sum);
          } catch {
            /* ignore */
          }
        }
      }
    }
  });
}

export function setFloorOffset(scn, dy) {
  scn.floorOffset = Number(dy) || 0;
  scn.world.position.y = scn.floorOffset;
}

export const getFloorOffset = (scn) => scn.floorOffset;

export function setHome(scn, yaw, pos) {
  scn.homeYaw = Number(yaw) || 0;
  scn.world.rotation.y = scn.homeYaw;
  if (Array.isArray(pos) && pos.length === 3) scn.homePos = pos.slice();
  scn.world.position.set(scn.homePos[0], scn.floorOffset, scn.homePos[2]);
}

// reduced motion: every fleet shader's time stops (no drift, bob, flow, orbit or breathing) and the ripple stands still at half way
export function setReducedMotion(scn, v) {
  scn.reducedMotion = !!v;
  scn.reducedSpin = scn.reducedMotion;
  scn.AURA_U.uStill.value = scn.reducedMotion ? 1 : 0;
  if (scn.reducedMotion && scn.cont && scn.cont.m && typeof scn.cont.m.clear === 'function')
    scn.cont.m.clear();
}

export function head(scn) {
  scn.camera.updateMatrixWorld();
  const p = new THREE.Vector3(),
    d = new THREE.Vector3();
  scn.camera.getWorldPosition(p);
  scn.camera.getWorldDirection(d);
  const q = new THREE.Quaternion();
  scn.camera.getWorldQuaternion(q); // the full viewer rotation (the headset camera route needs pitch and roll)
  return {
    pos: [r4(p.x), r4(p.y), r4(p.z)],
    yaw: Math.atan2(-d.x, -d.z),
    dir: [r4(d.x), r4(d.y), r4(d.z)],
    quat: [r4(q.x), r4(q.y), r4(q.z), r4(q.w)],
  };
}

export function screenOf(scn, pos) {
  const p = arr(pos);
  scn.scene.updateMatrixWorld(true);
  scn.camera.updateMatrixWorld();
  const v = new THREE.Vector3(p[0], p[1], p[2]).project(scn.camera);
  const r = scn.canvas.getBoundingClientRect
    ? scn.canvas.getBoundingClientRect()
    : { left: 0, top: 0, width: globalThis.innerWidth || 1, height: globalThis.innerHeight || 1 };
  return {
    x: r2(r.left + ((v.x + 1) / 2) * r.width),
    y: r2(r.top + (1 - (v.y + 1) / 2) * r.height),
  };
}

export function stats(scn) {
  let sum = 0;
  for (const x of scn.frameTimes) sum += x;
  const n = scn.frameTimes.length;
  let p95 = 0;
  if (n) {
    const s = scn.frameTimes.slice().sort((a, b) => a - b);
    p95 = s[Math.min(n - 1, Math.floor(n * 0.95))];
  }
  let wp95 = 0;
  if (scn.workTimes.length) {
    const s = scn.workTimes.slice().sort((a, b) => a - b);
    wp95 = s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
  }
  let pp95 = 0;
  if (scn.physTimes.length) {
    const s = scn.physTimes.slice().sort((a, b) => a - b);
    pp95 = s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
  }
  return {
    workP95: r2(wp95),
    physP95: Math.round(pp95 * 1000) / 1000,
    bodies: scn.bodyByKey.size,
    drawCalls: scn.renderer.info.render.calls || 0,
    triangles: scn.renderer.info.render.triangles || 0,
    textures: scn.renderer.info.memory.textures || 0,
    fpsAvg: n ? r2(1000 / (sum / n)) : 0,
    p95ms: n ? r2(p95) : 0,
    perf: scn.perfLast,
    uploads: { ...scn.uploadTotals },
    bare: scn.bare,
    lite: scn.lite,
  };
}

export function dispose(scn) {
  if (scn.disposed) return;
  scn.disposed = true;
  if (!scn.xr) scn.canvas.removeEventListener('pointermove', bound(scn, onPointerMove));
  if (scn.onResize) globalThis.removeEventListener('resize', scn.onResize);
  for (const fn of scn.connHandlers) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
  scn.renderer.setAnimationLoop(null);
  for (const g of scn.ghosts.values()) {
    scn.scene.remove(g.group);
    disposeObject(g.group);
  }
  scn.ghosts.clear();
  for (const p of scn.panels.values()) {
    try {
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
    } catch {
      /* ignore */
    }
  }
  scn.panels.clear();
  scn.scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
  });
  scn.glyphTex.dispose();
  scn.dispTex.dispose();
  scn.atlas.dispose();
  if (scn.tag) {
    try {
      scn.tag.dispose();
    } catch {
      /* gone */
    }
  }
  // no xr.setSession(null): three's own 'end' handler releases its session state when the session's end arrives (setting it to null
  // first made that handler throw); the session itself is ended by page/session.js
  if (scn.xr) scn.renderer.xr.enabled = false;
  scn.renderer.dispose();
  try {
    scn.renderer.forceContextLoss();
  } catch {
    /* already lost */
  } // a stale XR-compatible context must not outlive the session
}
