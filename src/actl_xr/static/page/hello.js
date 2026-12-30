import * as xrspace from '../fleet/space.js';
import { EARLY_END_MS, REFUSED, RETRY_WAIT_MS, shouldRetry } from '../kernel/diag.js';
import { BUILD, HELLO, S, helloSpec, prefs, publishBoot, setMsg, sleep } from './boot.js';
import { probeItems, report, runProbe } from './probe.js';
import {
  captureXrInfo,
  crashBegin,
  endSession,
  onXrEnd,
  persistLog,
  watchVisibility,
} from './session.js';
import { createScene } from '../scene/scene.js';
import { createPanel } from '../ui/panel.js';

function startHello(scene, mode, xrSession) {
  const THREE = scene.THREE;
  const colours = ['#4aa3ff', '#3ecf6e', '#ffb020', '#ff6b3d', '#c084fc'];
  const mat = new THREE.MeshBasicMaterial({ color: colours[0] });
  const cube = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), mat);
  cube.position.set(0, 1.5, -1);
  scene.scene.add(cube);
  const hs = { colours, index: 0, cube, mat };
  S.helloState = hs;
  const cycle = () => {
    hs.index = (hs.index + 1) % colours.length;
    hs.mat.color.set(colours[hs.index]);
  };
  const label = createPanel({ id: 'hello', w: HELLO.w, h: HELLO.h, kind: 'hello', THREE });
  label.draw(helloSpec(label.measureFn));
  S.helloLabel = label;
  label.setPlace({ pos: [0, 1.72, -1], rot: [0, 0, 0, 1], space: 'local-floor' });
  scene.scene.add(label.mesh);
  scene.addRays();
  const ray = new THREE.Raycaster(),
    ndc = new THREE.Vector2();
  const canvas = document.getElementById('xr-canvas');
  const click = (ev) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(
      ((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1,
      -((ev.clientY - r.top) / Math.max(1, r.height)) * 2 + 1,
    );
    scene.camera.updateMatrixWorld();
    ray.setFromCamera(ndc, scene.camera);
    if (ray.intersectObject(cube, false).length) cycle();
  };
  const cleanup = [];
  if (!mode || mode === 'preview') {
    canvas.addEventListener('click', click);
    cleanup.push(() => canvas.removeEventListener('click', click));
  } else if (xrSession) {
    const o = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      d = new THREE.Vector3();
    for (let i = 0; i < 2; i++) {
      const ctrl = scene.renderer.xr.getController(i);
      const sel = () => {
        ctrl.updateMatrixWorld(true);
        o.setFromMatrixPosition(ctrl.matrixWorld);
        q.setFromRotationMatrix(ctrl.matrixWorld);
        d.set(0, 0, -1).applyQuaternion(q).normalize();
        ray.set(o, d);
        if (ray.intersectObject(cube, false).length) cycle();
      };
      ctrl.addEventListener('select', sel);
      cleanup.push(() => ctrl.removeEventListener('select', sel));
    }
  }
  S.cleanup = () => {
    for (const fn of cleanup) fn();
    S.helloLabel = null;
    try {
      label.dispose();
    } catch {
      /* ignore */
    }
  };
  publishBoot();
  scene.frame(() => {
    if (!S.ready) {
      S.ready = true;
      publishBoot();
    }
  });
}

async function startFleet(scene, mode, xrSession) {
  const { start } = await import('../ctl/start.js');
  // the controller starts the frame loop (scene.frame) once its panels exist; compile and upload everything first
  if (typeof scene.prewarm === 'function' && typeof scene.frame === 'function') {
    const frame0 = scene.frame;
    scene.frame = (cb) => {
      scene.frame = frame0;
      scene.prewarm().then(
        (r) =>
          S.log.add(
            'perf',
            'prewarm: ' +
              (r.compiled ? 'compiled' : 'compile failed') +
              ', ' +
              r.textures +
              ' textures uploaded',
          ),
        () => {},
      );
      return frame0(cb);
    };
  }
  const fakeCam =
    mode === 'preview' &&
    typeof document !== 'undefined' &&
    document.body.classList.contains('xr-fakecam');
  const ctl = await start({
    scene,
    mode,
    session: S.session,
    csrf: S.csrf,
    xrSession,
    log: S.log,
    onExit: () => {
      endSession('exit');
    },
    fakeCam,
    build: BUILD,
    inputsLive: () => (S.xrInfo ? S.xrInfo.inputs : []),
    prefs,
    vis: S.vis || null,
    sendReport: () => report({}), // the Debug panel's Send report = the 2D page's button
    // the probes of other plugins that run inside the session (no second requestSession): by id, with the chosen value
    probes: () =>
      probeItems('session').map((it) => ({
        id: it.id,
        label: it.label,
        choice: it.choice || null,
      })),
    runProbe: async (id, choice) => {
      const it = probeItems('session').find((x) => x.id === id);
      if (!it) return '';
      if (choice !== undefined) S.probeChoice[id] = choice;
      let gl = null;
      try {
        gl =
          scene && scene.renderer && typeof scene.renderer.getContext === 'function'
            ? scene.renderer.getContext()
            : null;
      } catch {
        gl = null;
      }
      return runProbe(it, { gl });
    },
  });
  S.ctl = ctl;
  if (typeof window !== 'undefined') window.__xr = ctl;
  publishBoot();
  if (typeof requestAnimationFrame === 'function')
    requestAnimationFrame(() => {
      S.ready = true;
      publishBoot();
    });
  else {
    S.ready = true;
    publishBoot();
  }
}

// Input sources are captured DURING the session (every change and every 5 s) and kept as a peak list for the report.
// the render scale the Tuning panel asks for (ctl keeps this device's last tuning in localStorage `xr-tune`); 1.5
// when there is none, clamped 1-2
function tunePref(key, def, lo, hi) {
  try {
    const raw = (JSON.parse(localStorage.getItem('xr-tune') || '{}') || {})[key];
    const v = Number(raw);
    return raw != null && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def;
  } catch {
    return def;
  }
}

const fbScalePref = () => tunePref('raster.fbScale', 1.5, 1, 2);

// an AR session renders at its own scale (default 1.2: the compositor downsample has less to discard and the frame
// rate improves) and starts in lite mode unless Tuning raster.arLite is 0; VR keeps raster.fbScale
const fbScaleArPref = () => tunePref('raster.fbScaleAr', 1.2, 1, 2);

const arLitePref = () => tunePref('raster.arLite', 1, 0, 1) >= 0.5;

export const bareWanted = (search = typeof location !== 'undefined' ? location.search : '') =>
  new URLSearchParams(search).get('bare') === '1';

// the floor correction: an offset reference space (everything N m too high -> N moves our scene down by N), set after
// three has its own space; without getOffsetReferenceSpace the world group takes the shift instead (rooms then see the raw floor)
function applyFloor(scene, refType) {
  const plan = xrspace.floorPlan(refType, tunePref('floor.offset', 0, -3, 3));
  let how = 'none';
  if (plan.offset) {
    try {
      const xr = scene.renderer.xr,
        base = xr.getReferenceSpace();
      const T = typeof XRRigidTransform === 'function' ? XRRigidTransform : null;
      if (base && typeof base.getOffsetReferenceSpace === 'function' && T) {
        xr.setReferenceSpace(base.getOffsetReferenceSpace(new T({ x: 0, y: plan.spaceY, z: 0 })));
        how = 'space';
      }
    } catch (e) {
      S.log.add('session', 'floor offset space: ' + ((e && e.message) || e));
    }
    if (how === 'none') {
      scene.setFloorOffset(plan.total);
      how = 'world';
    }
  }
  S.sess = { ...(S.sess || {}), floor: { offset: plan.offset, how } };
  S.log.add(
    'session',
    'floor offset ' +
      plan.offset.toFixed(2) +
      ' m (' +
      how +
      ', scene drawn ' +
      plan.total.toFixed(2) +
      ' m from the runtime floor)',
  );
}

// what the runtime granted: the base layer's framebuffer (the scale is requested, the size is what we got)
function logFramebuffer(scene, want) {
  try {
    const bl = scene.renderer.xr.getBaseLayer && scene.renderer.xr.getBaseLayer();
    const w = bl && (bl.framebufferWidth || bl.textureWidth),
      h = bl && (bl.framebufferHeight || bl.textureHeight);
    S.sess = { ...(S.sess || {}), fb: { scale: want, w: Number(w) || 0, h: Number(h) || 0 } };
    S.log.add('session', 'framebuffer scale ' + want + ' granted ' + (w ? w + 'x' + h : 'unknown'));
  } catch (e) {
    S.log.add('session', 'framebuffer size: ' + ((e && e.message) || e));
  }
}

function newCanvas() {
  const old = document.getElementById('xr-canvas');
  if (!old) return null;
  if (old.dataset.used) {
    // a canvas whose WebGL context was lost with the last session cannot be reused
    const c = old.cloneNode(false);
    delete c.dataset.used;
    old.replaceWith(c);
    c.dataset.used = '1';
    return c;
  }
  old.dataset.used = '1';
  return old;
}

async function requestXr(sessionMode, attempt) {
  const useRoom = !!(S.roomSelected && sessionMode === 'immersive-ar');
  // the room modules load only when a room is selected
  const sessionInit = useRoom ? (await import('../rooms/probe.js')).sessionInit : (base) => base;
  const full = sessionInit(
    {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['bounded-floor', 'hand-tracking', 'layers'],
    },
    { room: useRoom, probe: false },
  );
  const light = sessionInit(
    { optionalFeatures: ['local-floor', 'hand-tracking', 'layers'] },
    { room: useRoom, probe: false },
  );
  if (attempt === 0) {
    try {
      return await navigator.xr.requestSession(sessionMode, full);
    } catch (err) {
      S.log.add(
        'session',
        'request (local-floor required) refused: ' + ((err && err.message) || err),
      );
    }
  }
  return navigator.xr.requestSession(sessionMode, light);
}

// One try at an XR session. Returns { early: true } when it ended (or failed to start) within 1.5 s; throws only when the runtime refuses
// to hand out a session at all.
async function startXrOnce(mode, hello, attempt) {
  const canvas = newCanvas();
  if (!canvas) throw new Error('no canvas');
  canvas.hidden = false;
  const scene = createScene({ canvas, xr: true });
  S.scene = scene;
  const sessionMode = mode === 'ar' ? 'immersive-ar' : 'immersive-vr';
  let xrSession = null;
  try {
    xrSession = await requestXr(sessionMode, attempt);
  } catch (err) {
    try {
      scene.dispose();
    } catch {
      /* ignore */
    }
    S.scene = null;
    canvas.hidden = true;
    throw err;
  }
  S.startedAt = Date.now();
  S.userEnded = false;
  S.endedBy = null;
  S.endHandled = false;
  S.xrSession = xrSession;
  S.sess = null;
  crashBegin();
  // Our 'end' handler must run AFTER three's own (registered synchronously at the start of renderer.xr.setSession): ours disposes the
  // renderer, and three's handler, run second, would find its session gone and throw. So it is added once setSession has begun.
  let endRes = null;
  const ended = new Promise((res) => {
    endRes = res;
  });
  const onEnd = () => {
    endRes('end');
    onXrEnd(xrSession, S.userEnded ? 'user' : 'runtime');
  };
  let onEndAdded = false;
  const addOnEnd = () => {
    if (!onEndAdded) {
      onEndAdded = true;
      xrSession.addEventListener('end', onEnd);
    }
  };
  try {
    const refType = Array.from(xrSession.enabledFeatures || []).includes('local-floor')
      ? 'local-floor'
      : 'local';
    if (refType === 'local') scene.setFloorOffset(-1.6);
    // the render scale is a Tuning slider (default 1.5, read from this device's last tuning); a retry falls back to 1.0
    const fbWant = attempt === 0 ? (mode === 'ar' ? fbScaleArPref() : fbScalePref()) : 1.0;
    try {
      scene.renderer.xr.setFramebufferScaleFactor(fbWant);
    } catch (e) {
      S.log.add('session', 'framebuffer scale: ' + ((e && e.message) || e));
    }
    try {
      scene.renderer.xr.setFoveation(0);
    } catch {
      /* not offered */
    }
    scene.renderer.xr.setReferenceSpaceType(refType);
    const setting = scene.renderer.xr.setSession(xrSession);
    addOnEnd();
    await setting;
    try {
      scene.renderer.xr.setFoveation(0);
    } catch {
      /* not offered */
    }
    captureXrInfo(xrSession, refType);
    watchVisibility(scene, xrSession);
    logFramebuffer(scene, fbWant);
    applyFloor(scene, refType);
    const blend = xrSession.environmentBlendMode || null;
    scene.setBackground(mode === 'ar' && blend !== 'opaque' ? 'passthrough' : 'void');
    if (mode === 'ar' && arLitePref()) {
      scene.setLite(true, 'ar default');
      S.log.add('perf', 'lite mode on (ar default)');
    }
    if (bareWanted()) {
      scene.setBare(true);
      S.log.add('perf', 'bare scene (?bare=1)');
    }
    S.lastExtra = { mode: hello ? 'hello' : mode, blend };
    if (hello) startHello(scene, mode, xrSession);
    else await startFleet(scene, mode, xrSession);
  } catch (err) {
    addOnEnd();
    S.log.add('error', 'start failed: ' + ((err && err.message) || err));
    try {
      await xrSession.end();
    } catch {
      /* already over */
    }
    if (!S.endHandled) onXrEnd(xrSession, 'start-failed');
    return { early: true };
  }
  const left = Math.max(0, EARLY_END_MS - (Date.now() - S.startedAt));
  const r = await Promise.race([ended, sleep(left).then(() => 'ok')]);
  return r === 'end' ? { early: true } : { early: false };
}

async function startGallery(scene) {
  const { mountGallery } = await import('../debug/gallerymount.js');
  mountGallery({ scene, S, publishBoot, canvas: document.getElementById('xr-canvas') });
}

async function startPreview(hello, gallery) {
  const canvas = newCanvas();
  if (!canvas) throw new Error('no canvas');
  S.endHandled = false;
  canvas.hidden = false;
  document.body.classList.add('xr-preview');
  const scene = createScene({ canvas, xr: false });
  // The fleet arc spans 1.4-2.4 m around the user: a desktop window sees less than a headset, so the preview stands 1.8 m behind the
  // user's spot (everything stays in frame; the headset is unaffected).
  scene.camera.position.set(0, 1.6, hello || gallery ? 0 : 1.8);
  scene.camera.rotation.set(0, 0, 0);
  // ?camera=1: the transparent canvas over a bright stand-in for the AR camera (the glass check)
  const fakeCam = new URLSearchParams(location.search).get('camera') === '1';
  document.body.classList.toggle('xr-fakecam', fakeCam);
  scene.setBackground(fakeCam ? 'passthrough' : 'void');
  S.scene = scene;
  S.startedAt = Date.now();
  if (new URLSearchParams(location.search).get('lite') === '1') scene.setLite(true, '?lite=1');
  if (bareWanted()) {
    scene.setBare(true);
    S.log.add('perf', 'bare scene (?bare=1)');
  }
  S.log.add('session', 'preview started');
  S.lastExtra = { mode: hello ? 'hello' : 'preview', blend: null };
  if (hello) startHello(scene, 'preview', null);
  else if (gallery)
    await startGallery(scene); // /x/xr/?preview=1&gallery=1 shows the widget gallery instead of the fleet
  else await startFleet(scene, 'preview', null);
}

export async function enter(mode, { hello = false, gallery = false } = {}) {
  if (S.entering) {
    setMsg('Already starting a session');
    return;
  }
  S.entering = true;
  try {
    if (S.scene || S.xrSession) await endSession('restart');
    S.mode = mode;
    S.hello = !!hello;
    S.ready = false;
    S.xrInfo = null;
    S.refreshInputs = null;
    if (!document.getElementById('xr-canvas')) throw new Error('no canvas');
    if (mode === 'preview') {
      await startPreview(hello, gallery);
      return;
    }
    if (!navigator.xr) throw new Error('WebXR unavailable');
    setMsg('');
    let r = await startXrOnce(mode, hello, 0);
    if (
      r.early &&
      shouldRetry({
        ms: S.startedAt ? Date.now() - S.startedAt : 0,
        attempt: 0,
        userEnded: S.userEnded,
      })
    ) {
      S.log.add('session', 'ended within 1.5 s: retrying once in 800 ms');
      setMsg('The session ended at once. Retrying…');
      await sleep(RETRY_WAIT_MS);
      r = await startXrOnce(mode, hello, 1);
      if (r.early) {
        S.log.add('session', 'refused twice');
        persistLog();
        renderDiag();
        setMsg(REFUSED);
      }
    } else if (r.early && !S.userEnded) {
      setMsg(REFUSED);
    }
  } finally {
    S.entering = false;
  }
}

// The diagnostics block of the start page: the last 60 log lines, this page's and the previous page's (kept in sessionStorage).
export function renderDiag() {
  if (typeof document === 'undefined') return;
  const host = document.getElementById('xr-start');
  if (!host) return;
  let box = document.getElementById('xr-diag');
  if (!box) {
    box = document.createElement('details');
    box.id = 'xr-diag';
    box.setAttribute('data-testid', 'xr-diag');
    box.open = true;
    const sum = document.createElement('summary');
    sum.textContent = 'Diagnostics';
    const pre = document.createElement('pre');
    pre.setAttribute('data-testid', 'xr-diag-log');
    box.append(sum, pre);
    host.append(box);
  }
  const pre = box.querySelector('pre');
  if (pre) pre.textContent = S.log.tail(60).join('\n') || 'No session yet.';
}
